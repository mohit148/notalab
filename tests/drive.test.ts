import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { NoteDB, defaultPage, type DocRecord } from '../src/data/db'
import { DriveAuthError, driveClient, driveRemote } from '../src/data/drive'
import { sync } from '../src/data/sync'
import { parseMarkdown } from '../src/doc/markdown'

/** Just enough of the Drive v3 REST API. */
function fakeDrive() {
  const files: any[] = []
  let clock = 0
  const matches = (f: any, q: string) => {
    const mime = q.match(/mimeType='([^']+)'/)?.[1]
    const prop = q.match(/key='(\w+)' and value='([^']*)'/)
    const parent = q.match(/'(\w+)' in parents/)?.[1]
    const trashed = q.match(/trashed=(true|false)/)?.[1]
    return (!trashed || !!f.trashed === (trashed === 'true')) && (!mime || f.mimeType === mime) &&
      (!prop || f.appProperties?.[prop[1]] === prop[2]) && (!parent || f.parents?.includes(parent))
  }
  const add = (meta: any, content?: Blob) => {
    const f = { ...meta, id: `f${++clock}`, createdTime: new Date(clock * 1000).toISOString(), content }
    files.push(f)
    return f
  }
  const fetcher = (async (url: string, init: RequestInit = {}) => {
    const u = new URL(url)
    const id = u.pathname.match(/files\/(\w+)$/)?.[1]
    if (server.status) return new Response('nope', { status: server.status })
    if (u.pathname.startsWith('/upload/')) {
      const bytes = new Uint8Array(await (init.body as Blob).arrayBuffer())
      const boundary = (init.headers as any)['Content-Type'].split('boundary=')[1]
      const latin = Array.from(bytes, (b) => String.fromCharCode(b)).join('')
      const parts = latin.split(`--${boundary}`).slice(1, 3).map((p) => p.slice(p.indexOf('\r\n\r\n') + 4, -2))
      const toBytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
      await server.beforeUpload()
      return Response.json(add(JSON.parse(new TextDecoder().decode(toBytes(parts[0]))), new Blob([toBytes(parts[1])])))
    }
    if (init.method === 'PATCH') {
      const file = files.find((f) => f.id === id)
      Object.assign(file, JSON.parse(init.body as string))
      const to = u.searchParams.get('addParents')
      if (to) file.parents = [to]
      return Response.json({})
    }
    if (init.method === 'DELETE') { files.splice(files.findIndex((f) => f.id === id), 1); return new Response(null, { status: 204 }) }
    if (init.method === 'POST') return Response.json(add(JSON.parse(init.body as string)))
    if (id && u.searchParams.get('alt') === 'media') return new Response(files.find((f) => f.id === id).content)
    return Response.json({ files: files.filter((f) => matches(f, u.searchParams.get('q')!)) })
  }) as typeof fetch
  const server = { files, fetcher, status: 0, beforeUpload: async () => {} }
  return server
}

let n = 0
const setup = async () => {
  const drive = fakeDrive()
  const device = () => {
    const db = new NoteDB(`drive${++n}`)
    const remote = driveRemote(driveClient(() => 'token', drive.fetcher, 1), db)
    return { db, remote, run: () => sync(db, remote, 'drive:me') }
  }
  const a = device(), b = device()
  await a.db.assets.add({ id: 'pic', blob: new Blob(['png-bytes'], { type: 'image/png' }), uploadedTo: [] })
  const doc: DocRecord = {
    id: crypto.randomUUID(), ownerId: null, title: 'first', folderId: null, content: parseMarkdown('hello\n\n![x](asset:pic)'),
    page: defaultPage, schemaVersion: 1, deleted: false, starred: false, trashedAt: null, createdAt: 1,
    version: 0, rev: 1, dirty: 1, updatedAt: 0, draft: null, stamp: 0, conflict: null,
  }
  await a.db.docs.add(doc)
  const edit = async (d: typeof a, title: string) => {
    const x = (await d.db.docs.get(doc.id))!
    await d.db.docs.put({ ...x, title, rev: x.rev + 1, dirty: 1 })
  }
  const live = () => drive.files.filter((f) => f.appProperties?.kind === 'doc' && !f.trashed)
  return { drive, a, b, doc, edit, live, get: (d: typeof a) => d.db.docs.get(doc.id) as Promise<DocRecord> }
}

describe('Google Drive sync', () => {
  it('stores .onote packages in a notalab. folder and restores them with assets', async () => {
    const { drive, a, b, get, live } = await setup()
    expect(await a.run()).toEqual({ conflicts: 0, failed: 0 })
    expect(drive.files.find((f) => f.mimeType?.includes('folder')).name).toBe('notalab.')
    expect(live().map((f) => f.name)).toEqual(['first.onote'])
    await b.run()
    expect((await get(b)).content).toEqual((await get(a)).content)
    expect(await (await b.db.assets.get('pic'))!.blob.text()).toBe('png-bytes')
  })
  it('keeps both versions when two devices edit', async () => {
    const { a, b, edit, get } = await setup()
    await a.run(); await b.run()
    await edit(a, 'from A'); await edit(b, 'from B')
    await a.run()
    expect((await b.run()).conflicts).toBe(1)
    expect((await get(b)).title).toBe('from B')
    expect((await get(b)).conflict!.title).toBe('from A')
  })
  it('detects two uploads of the same version racing', async () => {
    const { drive, a, b, doc, edit, live } = await setup()
    await a.run(); await b.run()
    await edit(a, 'from A'); await edit(b, 'from B')
    const da = (await a.db.docs.get(doc.id))!
    drive.beforeUpload = async () => {
      drive.beforeUpload = async () => {}
      await a.remote.pushDoc(da, da.version) // A lands between B's check and B's upload
    }
    const db_ = (await b.db.docs.get(doc.id))!
    expect(await b.remote.pushDoc(db_, db_.version)).toBeNull()
    expect(live().map((f) => f.name)).toEqual(['from A.onote'])
  })
  it('re-uploads a file removed in Drive when the document changes', async () => {
    const { a, edit, live } = await setup()
    await a.run()
    live()[0].trashed = true
    await edit(a, 'second')
    expect(await a.run()).toEqual({ conflicts: 0, failed: 0 })
    expect(live().map((f) => f.name)).toEqual(['second.onote'])
  })
  it('reports expired access and keeps the change pending', async () => {
    const { drive, a, get } = await setup()
    drive.status = 401
    await expect(a.run()).rejects.toThrow(DriveAuthError)
    expect((await get(a)).dirty).toBe(1)
  })
  it('mirrors folders and subfolders, and follows moves and deletions', async () => {
    const { drive, a, b, doc, get, live } = await setup()
    await a.db.folders.bulkAdd([
      { id: 'sub', ownerId: null, name: 'Waves', parentId: 'top', deleted: false, dirty: 1 },
      { id: 'top', ownerId: null, name: 'Physics', parentId: null, deleted: false, dirty: 1 },
    ])
    await (a.db.docs as any).update(doc.id, { folderId: 'sub' })
    expect(await a.run()).toEqual({ conflicts: 0, failed: 0 })
    const byName = (n: string) => drive.files.find((f) => f.name === n && !f.trashed)
    const path = (f: any): string => (f.parents?.length ? `${path(drive.files.find((x) => x.id === f.parents[0]))}/` : '') + f.name
    expect(path(live()[0])).toBe('notalab./Physics/Waves/first.onote')
    await b.run()
    expect((await get(b)).folderId).toBe('sub')

    await a.db.folders.update('sub', { parentId: null, dirty: 1 })
    await a.run()
    expect(path(live()[0])).toBe('notalab./Waves/first.onote')

    await deleteIn(a.db, 'sub')
    await a.run()
    expect(path(live()[0])).toBe('notalab./first.onote')
    expect(byName('Waves')).toBeUndefined()
  })
  it('renames the folder made under the earlier name', async () => {
    const { drive, a, edit } = await setup()
    await a.run()
    const root = drive.files.find((f) => f.name === 'notalab.')
    root.name = 'OpenNote'
    await edit(a, 'again')
    // the app makes a fresh remote for every sync run
    await sync(a.db, driveRemote(driveClient(() => 'token', drive.fetcher, 1), a.db), 'drive:me')
    expect(root.name).toBe('notalab.')
  })
  it('moves files an older version left in the top folder', async () => {
    const { drive, a, doc, live } = await setup()
    await a.db.folders.add({ id: 'top', ownerId: null, name: 'Physics', parentId: null, deleted: false, dirty: 1 })
    await (a.db.docs as any).update(doc.id, { folderId: 'top' })
    await a.run()
    const rootId = drive.files.find((f) => f.name === 'notalab.').id
    live()[0].parents = [rootId]
    await a.run()
    expect(live()[0].parents).toEqual([drive.files.find((f) => f.name === 'Physics').id])
  })
  it('passes permanent deletion to other devices and limits old versions', async () => {
    const { drive, a, b, doc, edit, get, live } = await setup()
    await a.run(); await b.run()
    for (let i = 0; i < 9; i++) { await edit(a, `v${i}`); await a.run() }
    expect(drive.files.filter((f) => f.appProperties?.kind === 'doc' && f.trashed)).toHaveLength(5)
    await (a.db.docs as any).update(doc.id, { deleted: true, dirty: 1 })
    await a.run()
    expect(live()).toHaveLength(0)
    await b.run()
    expect((await get(b)).deleted).toBe(true)
  })
})

/** The app's own folder deletion works on the app database, so repeat it on a test one. */
async function deleteIn(db: NoteDB, id: string) {
  const up = (await db.folders.get(id))!.parentId ?? null
  for (const d of await db.docs.where('folderId').equals(id).toArray())
    await db.docs.put({ ...d, folderId: up, rev: d.rev + 1, dirty: 1 })
  await db.folders.update(id, { deleted: true, dirty: 1 })
}
