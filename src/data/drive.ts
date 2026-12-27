/**
 * Optional sync to the user's own Google Drive (scope drive.file: only files notalab. created).
 *
 * Drive mirrors the folder tree under a "notalab." folder. Each document version is a new
 * .onote file; content is never overwritten. If two devices upload the same version, the earlier file wins and the
 * other device is told it has a conflict.
 */
import { packOnote, unpackOnote } from '../formats/onote'
import type { Asset, NoteDB } from './db'
import { assetIds, type Remote, type RemoteDoc } from './sync'

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file'
const API = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files'
const FOLDER = 'application/vnd.google-apps.folder'

export class DriveAuthError extends Error {
  constructor() { super('Google Drive access expired or was revoked. Reconnect to continue.') }
}

type Fetch = typeof fetch
interface DriveFile { id: string; name: string; createdTime: string; parents?: string[]; trashed?: boolean; appProperties?: Record<string, string> }
/** superseded versions of a document kept in the Drive trash */
const HISTORY = 5

export function driveClient(token: () => string | null, fetcher: Fetch = (...a) => fetch(...a), wait = 500) {
  async function call(url: string, init: RequestInit = {}): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      const t = token()
      if (!t) throw new DriveAuthError()
      let res: Response | null = null
      try {
        res = await fetcher(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${t}` } })
      } catch (e) {
        // a lost reply to a create could duplicate the file, so only repeat safe requests
        if (attempt >= 3 || init.method === 'POST') throw e
      }
      if (res?.ok) return res
      if (res?.status === 401) throw new DriveAuthError()
      if (res) {
        const body = await res.clone().text()
        const busy = res.status === 429 || res.status >= 500 || /rateLimitExceeded/i.test(body)
        if (res.status === 403 && /insufficient|appNotAuthorized/i.test(body)) throw new DriveAuthError()
        if (!busy || attempt >= 3) throw new Error(`Google Drive error ${res.status}: ${body.slice(0, 200)}`)
      }
      await new Promise((r) => setTimeout(r, wait * 2 ** attempt))
    }
  }
  const json = async (url: string, init?: RequestInit) => (await call(url, init)).json()

  /** trashed: false = only live files, true = only trashed, null = both */
  async function list(q: string, trashed: boolean | null = false): Promise<DriveFile[]> {
    const out: DriveFile[] = []
    let page = ''
    do {
      const params = new URLSearchParams({
        q: trashed === null ? q : `${q} and trashed=${trashed}`, pageSize: '1000', spaces: 'drive',
        fields: 'nextPageToken, files(id,name,createdTime,parents,trashed,appProperties)',
        ...(page ? { pageToken: page } : {}),
      })
      const r = await json(`${API}/files?${params}`)
      out.push(...r.files)
      page = r.nextPageToken ?? ''
    } while (page)
    return out
  }

  const patch = (id: string, body: object) =>
    call(`${API}/files/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

  const move = (id: string, from: string[] | undefined, to: string) =>
    call(`${API}/files/${id}?${new URLSearchParams({ addParents: to, removeParents: (from ?? []).join(',') })}`,
      { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{}' })
  const remove = (id: string) => call(`${API}/files/${id}`, { method: 'DELETE' })

  async function upload(metadata: object, content: Blob): Promise<DriveFile> {
    const boundary = `onote${crypto.randomUUID()}`
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
      `--${boundary}\r\nContent-Type: ${content.type}\r\n\r\n`, content, `\r\n--${boundary}--`,
    ])
    return json(`${UPLOAD}?uploadType=multipart&fields=id,name,createdTime,appProperties`, {
      method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body,
    })
  }

  return {
    call, json, list, patch, move, remove, upload,
    about: () => json(`${API}/about?fields=user(permissionId,emailAddress),storageQuota(limit,usage)`) as Promise<{
      user: { permissionId: string; emailAddress: string }; storageQuota: { limit?: string; usage?: string }
    }>,
  }
}
export type DriveClient = ReturnType<typeof driveClient>

const order = (a: DriveFile, b: DriveFile) => a.createdTime.localeCompare(b.createdTime) || a.id.localeCompare(b.id)
const versionOf = (f: DriveFile) => Number(f.appProperties?.version) || 0

/** The current file of a document: highest version, earliest upload of that version. */
const winner = (files: DriveFile[]) =>
  [...files].sort((a, b) => versionOf(b) - versionOf(a) || order(a, b))[0]

export function driveRemote(client: DriveClient, db: NoteDB): Remote {
  let folder: Promise<string> | null = null
  const root = () => (folder ??= (async () => {
    const found = (await client.list(`mimeType='${FOLDER}' and appProperties has { key='kind' and value='root' }`)).sort(order)
    if (found.length) {
      // made under the app's earlier name
      if (found[0].name === 'OpenNote') await client.patch(found[0].id, { name: 'notalab.' })
      return found[0].id
    }
    const created = await client.json(`${API}/files?fields=id`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'notalab.', mimeType: FOLDER, appProperties: { kind: 'root' } }),
    })
    return created.id as string
  })().catch((e) => { folder = null; throw e }))

  const safeId = (id: string) => id.replace(/[^\w-]/g, '')
  /** deletion markers live in the trash, so deleted documents do not clutter the folders */
  const current = (f: DriveFile) => !f.trashed || f.appProperties?.deleted === '1'
  const filesOf = async (id: string) => (await client.list(`appProperties has { key='onoteId' and value='${safeId(id)}' }`, null)).filter(current)

  // Drive folders by notalab. folder id; the earliest wins if two devices created one
  let folders: Promise<Map<string, DriveFile>> | null = null
  const folderMap = () => (folders ??= (async () => {
    const map = new Map<string, DriveFile>()
    for (const f of (await client.list(`appProperties has { key='kind' and value='folder' }`, null)).sort(order))
      if (!map.has(f.appProperties!.folderId)) map.set(f.appProperties!.folderId, f)
    return map
  })().catch((e) => { folders = null; throw e }))

  const createFolder = async (name: string, parent: string, appProperties: Record<string, string>) => {
    const made = await client.json(`${API}/files?fields=id,name,createdTime,parents,appProperties`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: FOLDER, parents: [parent], appProperties }),
    }) as DriveFile
    return { ...made, name, parents: [parent], appProperties }
  }

  /** The Drive folder for a notalab. folder, creating it and its parents as needed. */
  async function driveFolder(folderId: string | null | undefined, seen = new Set<string>()): Promise<string> {
    if (!folderId || seen.has(folderId)) return root()
    seen.add(folderId)
    const map = await folderMap()
    const local = await db.folders.get(folderId)
    const found = map.get(folderId)
    if (found) {
      // trashed by hand in Drive while still in use: bring it back
      if (found.trashed && local && !local.deleted) { await client.patch(found.id, { trashed: false }); found.trashed = false }
      return found.id
    }
    if (!local || local.deleted) return root()
    const made = await createFolder(local.name, await driveFolder(local.parentId, seen),
      { kind: 'folder', folderId, parent: local.parentId ?? '', deleted: '0' })
    map.set(folderId, made)
    return made.id
  }

  const place = async (file: DriveFile, parent: string) => {
    if (file.parents?.[0] === parent && file.parents.length === 1) return
    await client.move(file.id, file.parents, parent)
    file.parents = [parent]
  }

  return {
    async listDocs() {
      await root()
      // each run starts from what is really in Drive now
      folders = null
      const latest = new Map<string, number>()
      const all = [
        ...await client.list(`appProperties has { key='kind' and value='doc' }`),
        ...(await client.list(`appProperties has { key='kind' and value='doc' }`, true)).filter(current),
      ]
      for (const f of all) {
        const id = f.appProperties?.onoteId
        if (id) latest.set(id, Math.max(latest.get(id) ?? 0, versionOf(f)))
      }
      return [...latest].map(([id, version]) => ({ id, version }))
    },
    async getDoc(id) {
      const file = winner(await filesOf(id))
      if (!file) return null
      const bytes = new Uint8Array(await (await client.call(`${API}/files/${file.id}?alt=media`)).arrayBuffer())
      const pack = unpackOnote(bytes)
      for (const a of pack.assets) {
        if (!(await db.assets.get(a.id))) await db.assets.put({ id: a.id, blob: a.blob, name: a.name, uploadedTo: [] })
      }
      return { ...pack.doc, id, folderId: pack.folderId, deleted: file.appProperties?.deleted === '1', version: versionOf(file) }
    },
    async pushDoc(d: RemoteDoc, base: number) {
      const before = await filesOf(d.id)
      const newest = winner(before)
      // a missing file (removed in Drive) is recreated; a different version is a conflict
      if (newest && versionOf(newest) !== base) return null

      const assets: Asset[] = []
      for (const id of new Set(assetIds(d.content))) {
        const a = await db.assets.get(id)
        if (a) assets.push(a)
      }
      const bytes = await packOnote({ ...d, updatedAt: Date.now() }, assets)
      const version = base + 1
      const safe = d.title.replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 100) || 'Untitled'
      const mine = await client.upload({
        name: `${safe}.onote`, parents: [await driveFolder(d.folderId)],
        appProperties: { kind: 'doc', onoteId: d.id, version: String(version), deleted: d.deleted ? '1' : '0' },
      }, new Blob([bytes as BlobPart], { type: 'application/zip' }))

      const after = await filesOf(d.id)
      const first = after.filter((f) => versionOf(f) >= version).sort((a, b) => versionOf(b) - versionOf(a) || order(a, b))[0]
      if (first && first.id !== mine.id) {
        await client.patch(mine.id, { trashed: true })
        return null
      }
      // superseded versions go to the Drive trash, where the last few stay recoverable
      for (const f of after) if (f.id !== mine.id && versionOf(f) < version && !f.trashed) await client.patch(f.id, { trashed: true }).catch(() => {})
      if (d.deleted) await client.patch(mine.id, { trashed: true }).catch(() => {})
      const old = (await client.list(`appProperties has { key='onoteId' and value='${safeId(d.id)}' }`, true))
        .filter((f) => f.id !== mine.id && versionOf(f) < version).sort((a, b) => versionOf(b) - versionOf(a))
      for (const f of old.slice(HISTORY)) await client.remove(f.id).catch(() => {})
      return version
    },
    async listFolders() {
      return [...(await folderMap()).values()].map((f) => ({
        id: f.appProperties!.folderId, name: f.name, deleted: f.appProperties!.deleted === '1',
        parentId: f.appProperties!.parent === undefined ? undefined : f.appProperties!.parent || null,
      }))
    },
    async pushFolder(f) {
      const map = await folderMap()
      const appProperties = { kind: 'folder', folderId: f.id, parent: f.parentId ?? '', deleted: f.deleted ? '1' : '0' }
      const parent = await driveFolder(f.parentId, new Set([f.id]))
      const found = map.get(f.id)
      if (!found) {
        if (!f.deleted) map.set(f.id, await createFolder(f.name, parent, appProperties))
        return
      }
      await client.patch(found.id, { name: f.name, appProperties, ...(f.deleted ? {} : { trashed: false }) })
      Object.assign(found, { name: f.name, appProperties })
      await place(found, parent)
    },
    async tidy(docs) {
      const map = await folderMap()
      for (const [id, f] of map)
        if (f.appProperties!.deleted !== '1' && !f.trashed) await place(f, await driveFolder(f.appProperties!.parent, new Set([id])))
      const local = new Map(docs.map((d) => [d.id, d]))
      for (const file of await client.list(`appProperties has { key='kind' and value='doc' }`)) {
        const d = local.get(file.appProperties?.onoteId ?? '')
        if (d && versionOf(file) === d.version) await place(file, await driveFolder(d.folderId))
      }
      // deleted folders are removed only once nothing is left inside them
      for (let again = true; again;) {
        again = false
        for (const f of map.values()) {
          if (f.appProperties!.deleted !== '1' || f.trashed) continue
          if ((await client.list(`'${safeId(f.id)}' in parents`)).length) continue
          await client.patch(f.id, { trashed: true })
          f.trashed = again = true
        }
      }
    },
    // assets travel inside each .onote package
    async uploadAsset() {},
    async downloadAsset(id) { return (await db.assets.get(id))?.blob ?? null },
  }
}

/* ----------------------------- sign-in ----------------------------- */

export const driveClientId: string = import.meta.env?.VITE_GOOGLE_CLIENT_ID ?? ''
let accessToken: { value: string; expires: number } | null = null
export const driveToken = () => (accessToken && accessToken.expires > Date.now() ? accessToken.value : null)

let gis: Promise<void> | null = null
const loadGis = () => (gis ??= new Promise<void>((resolve, reject) => {
  if ((window as any).google?.accounts?.oauth2) return resolve()
  const s = document.createElement('script')
  s.src = 'https://accounts.google.com/gsi/client'
  s.onload = () => resolve()
  s.onerror = () => { s.remove(); gis = null; reject(new Error('Could not reach Google. Check your connection.')) }
  document.head.append(s)
}))

/** Call when a Connect button appears: browsers block a pop-up that has to wait for a download after the click. */
export function prepareDrive() {
  if (driveClientId && navigator.onLine) loadGis().catch(() => {})
}

function signInError(type: string | undefined): Error {
  if (type === 'popup_failed_to_open')
    return new Error('Your browser blocked the Google sign-in pop-up. Allow pop-ups for this site, then press Connect again.')
  if (type === 'popup_closed')
    return new Error(`The Google window closed before access was granted. If Google showed an error there, add ${location.origin} under Authorized JavaScript origins, and your email under Test users, in Google Cloud.`)
  return new Error('Google sign-in did not finish. Check your connection and try again.')
}

/** Asks Google for Drive access only. The token stays in memory and lasts about an hour. */
export async function authorizeDrive(): Promise<void> {
  if (!driveClientId) throw new Error('Google Drive is not configured (VITE_GOOGLE_CLIENT_ID).')
  await loadGis()
  await new Promise<void>((resolve, reject) => {
    const client = (window as any).google.accounts.oauth2.initTokenClient({
      client_id: driveClientId,
      scope: DRIVE_SCOPE,
      callback: (r: any) => {
        if (r.error || !String(r.scope).includes(DRIVE_SCOPE)) return reject(new Error('Drive access was not granted.'))
        accessToken = { value: r.access_token, expires: Date.now() + (Number(r.expires_in) - 60) * 1000 }
        resolve()
      },
      error_callback: (e: any) => reject(signInError(e?.type)),
    })
    client.requestAccessToken({ prompt: '' })
  })
}

export function revokeDrive() {
  if (accessToken) (window as any).google?.accounts.oauth2.revoke(accessToken.value, () => {})
  accessToken = null
}
