import type { Asset, DocData, DocRecord, Folder, NoteDB } from './db'

export type RemoteDoc = DocData & { id: string; version: number }
export interface Progress { phase: 'download' | 'upload'; done: number; total: number; id?: string }
export type RemoteFolder = { id: string; name: string; deleted: boolean; parentId?: string | null }

export interface Remote {
  listDocs(): Promise<{ id: string; version: number }[]>
  getDoc(id: string): Promise<RemoteDoc | null>
  /** Writes only if the server is still at baseVersion (0 = must not exist). Returns the new version, or null. */
  pushDoc(doc: RemoteDoc, baseVersion: number): Promise<number | null>
  listFolders(): Promise<RemoteFolder[]>
  pushFolder(f: RemoteFolder): Promise<void>
  uploadAsset(a: Asset): Promise<void>
  downloadAsset(id: string): Promise<Blob | null>
  /** Put anything that is in the wrong place where the folder tree says it belongs. */
  tidy?(docs: { id: string; folderId: string | null; version: number }[]): Promise<void>
}

/** The synchronized fields, with defaults for copies written by older versions. */
export const data = (d: DocData): DocData => ({
  title: d.title, folderId: d.folderId, content: d.content, page: d.page,
  schemaVersion: d.schemaVersion, deleted: d.deleted, starred: d.starred ?? false,
  trashedAt: d.trashedAt ?? null, createdAt: d.createdAt ?? 0,
})

/** Key order is ignored: Postgres jsonb does not preserve it. */
const canonical = (v: any): string =>
  v && typeof v === 'object'
    ? Array.isArray(v) ? `[${v.map(canonical)}]` : `{${Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canonical(v[k]))}}`
    : JSON.stringify(v)
/** e.g. an upload succeeded but the reply was lost: not a real conflict */
const same = (a: DocData, b: DocData) => canonical(data(a)) === canonical(data(b))

export const assetIds = (n: any, out: string[] = []): string[] => {
  if ((n?.type === 'image' || n?.type === 'attachment') && n.attrs?.src?.startsWith('asset:')) out.push(n.attrs.src.slice(6))
  n?.content?.forEach((c: any) => assetIds(c, out))
  return out
}

/**
 * Never overwrites unsynchronized work: if both sides changed, the server copy is
 * stored next to the local one and the user chooses.
 */
export async function sync(
  db: NoteDB, remote: Remote, userId: string, onProgress: (p: Progress) => void = () => {},
): Promise<{ conflicts: number; failed: number }> {
  let failed = 0
  const mine = (x: { ownerId: string | null }) => x.ownerId === null || x.ownerId === userId

  // folders first, documents refer to them
  for (const f of (await db.folders.toArray()).filter((f) => mine(f) && f.dirty)) {
    await remote.pushFolder({ id: f.id, name: f.name, deleted: f.deleted, parentId: f.parentId ?? null })
    await db.folders.update(f.id, { dirty: 0, ownerId: userId })
  }
  for (const f of await remote.listFolders()) {
    const local = await db.folders.get(f.id)
    // a server that does not know about nesting leaves this device's arrangement alone
    if (!local?.dirty) await db.folders.put({ ...f, parentId: f.parentId === undefined ? local?.parentId ?? null : f.parentId, ownerId: userId, dirty: 0 } as Folder)
  }

  const server = new Map((await remote.listDocs()).map((d) => [d.id, d.version]))

  // pull
  let done = 0
  for (const [id, version] of server) {
    onProgress({ phase: 'download', done: ++done, total: server.size })
    try {
      const local = await db.docs.get(id)
      if (local && (!mine(local) || local.version >= version)) continue
      onProgress({ phase: 'download', done, total: server.size, id })
      const r = await remote.getDoc(id)
      if (!r || (!local && r.deleted)) continue
      for (const a of assetIds(r.content)) {
        if (await db.assets.get(a)) continue
        const blob = await remote.downloadAsset(a)
        if (blob) await db.assets.put({ id: a, blob, uploadedTo: [userId] })
      }
      // re-read inside the transaction: the user may have typed while we were downloading
      await db.transaction('rw', db.docs, async () => {
        const now = await db.docs.get(id)
        if (now?.dirty && same(now, r)) {
          await db.docs.put({ ...now, ownerId: userId, version: r.version, dirty: 0, conflict: null })
        } else if (now?.dirty) {
          if (now.deleted && r.deleted) await db.docs.delete(id)
          else await db.docs.put({ ...now, conflict: { ...data(r), version: r.version } })
        } else {
          await db.docs.put({
            ...data(r), id, ownerId: userId, version: r.version, rev: now?.rev ?? 0, dirty: 0,
            updatedAt: Date.now(), draft: null, stamp: (now?.stamp ?? 0) + 1, conflict: null,
          })
        }
      })
    } catch (e) {
      console.error('pull failed', id, e)
      failed++
    }
  }

  // push
  const outgoing = (await db.docs.where('dirty').equals(1).toArray()).filter((d) => mine(d) && !d.conflict)
  done = 0
  for (const d of outgoing) {
    onProgress({ phase: 'upload', done: ++done, total: outgoing.length, id: d.id })
    try {
      for (const a of assetIds(d.content)) {
        const asset = await db.assets.get(a)
        if (asset && !asset.uploadedTo.includes(userId)) {
          await remote.uploadAsset(asset)
          await db.assets.update(a, { uploadedTo: [...asset.uploadedTo, userId] })
        }
      }
      const version = await remote.pushDoc({ ...data(d), id: d.id, version: d.version }, d.version)
      // network calls stay outside the transaction, or IndexedDB would commit it early
      const theirs = version === null ? await remote.getDoc(d.id) : null
      await db.transaction('rw', db.docs, async () => {
        const now = await db.docs.get(d.id)
        if (!now) return
        // edits made during the upload stay pending
        const dirty = now.rev === d.rev ? 0 : 1
        if (version !== null) await db.docs.put({ ...now, ownerId: userId, version, dirty })
        else if (theirs && same(d, theirs)) await db.docs.put({ ...now, ownerId: userId, version: theirs.version, dirty })
        else if (theirs) await db.docs.put({ ...now, conflict: { ...data(theirs), version: theirs.version } })
        else failed++
      })
    } catch (e) {
      console.error('push failed', d.id, e)
      failed++
    }
  }

  if (remote.tidy) {
    try {
      await remote.tidy((await db.docs.toArray()).filter((d) => mine(d) && !d.dirty && !d.deleted && !d.conflict && d.version > 0)
        .map((d) => ({ id: d.id, folderId: d.folderId, version: d.version })))
    } catch (e) {
      console.error('arranging folders failed', e)
      failed++
    }
  }

  const conflicts = (await db.docs.toArray()).filter((d) => d.conflict && mine(d)).length
  return { conflicts, failed }
}

export async function resolveConflict(db: NoteDB, id: string, choice: 'mine' | 'theirs' | 'both') {
  await db.transaction('rw', db.docs, async () => {
    const d = await db.docs.get(id)
    if (!d?.conflict) return
    const theirs = d.conflict
    if (choice === 'mine') {
      // keep local content, now based on the server version, and upload it next sync
      await db.docs.put({ ...d, version: theirs.version, dirty: 1, rev: d.rev + 1, conflict: null })
      return
    }
    if (choice === 'both') {
      const copy: DocRecord = {
        ...d, id: crypto.randomUUID(), title: `${d.title} (local copy)`, version: 0, dirty: 1,
        deleted: false, conflict: null, updatedAt: Date.now(),
      }
      await db.docs.add(copy)
    }
    await db.docs.put({
      ...d, ...data(theirs), version: theirs.version, dirty: 0, draft: null, conflict: null,
      stamp: d.stamp + 1, updatedAt: Date.now(),
    })
  })
}
