import Dexie, { type Table } from 'dexie'
import { SCHEMA_VERSION, emptyDoc, type PMNode } from '../doc/types'
import { pageColors, type PageColor } from '../doc/colors'

export const paperSizes = { A4: [210, 297], Letter: [215.9, 279.4], A5: [148, 210], Legal: [215.9, 355.6] } as const // mm
export const paperStyles = { plain: 'Plain', lined: 'Lined', grid: 'Grid', dots: 'Dotted' } as const
export interface PageSettings { size: keyof typeof paperSizes; margin: number; style?: keyof typeof paperStyles; color?: PageColor }

/** Page settings from a file or another device may hold anything. */
export const cleanPage = (p: Partial<PageSettings> | undefined): PageSettings => ({
  size: p?.size && Object.hasOwn(paperSizes, p.size) ? p.size : 'A4',
  margin: Math.min(50, Math.max(5, Number(p?.margin) || 20)),
  style: p?.style && Object.hasOwn(paperStyles, p.style) ? p.style : 'plain',
  ...(p?.color && Object.hasOwn(pageColors, p.color) ? { color: p.color } : {}),
})
export const defaultPage: PageSettings = { size: 'A4', margin: 20 }

/** The part of a document that is synchronized. */
export interface DocData {
  title: string
  folderId: string | null
  content: PMNode
  page: PageSettings
  schemaVersion: number
  /** permanently deleted (tombstone for sync) */
  deleted: boolean
  starred: boolean
  /** in the Trash since; null = not trashed */
  trashedAt: number | null
  createdAt: number
}
export interface DocRecord extends DocData {
  id: string
  ownerId: string | null
  /** server version this copy is based on; 0 = never uploaded */
  version: number
  /** local edit counter, bumped by every change */
  rev: number
  dirty: 0 | 1
  updatedAt: number
  /** source text that could not be applied yet */
  draft: string | null
  /** bumped when content is replaced from outside the editor */
  stamp: number
  conflict: (DocData & { version: number }) | null
}
export interface Folder { id: string; ownerId: string | null; name: string; deleted: boolean; dirty: 0 | 1; parentId?: string | null }
export interface Asset {
  id: string
  blob: Blob
  name?: string
  /** sync targets that already have this file */
  uploadedTo: string[]
}

export class NoteDB extends Dexie {
  docs!: Table<DocRecord, string>
  folders!: Table<Folder, string>
  assets!: Table<Asset, string>
  constructor(name = 'opennote') {
    super(name)
    this.version(1).stores({ docs: 'id, folderId, updatedAt, dirty', folders: 'id, dirty', assets: 'id, uploaded' })
    // v2 only adds fields; nothing from v1 is removed or rewritten
    this.version(2).stores({ assets: 'id' }).upgrade(async (tx) => {
      await tx.table('docs').toCollection().modify((d) => {
        d.starred ??= false
        d.trashedAt ??= null
        d.createdAt ??= d.updatedAt
        if (d.conflict) Object.assign(d.conflict, { starred: false, trashedAt: null, createdAt: d.createdAt })
      })
      const owner = (await tx.table('docs').filter((d) => d.ownerId).first())?.ownerId
      await tx.table('assets').toCollection().modify((a) => {
        a.uploadedTo = a.uploaded && owner ? [owner] : []
        delete a.uploaded
      })
    })
  }
}
export const db = new NoteDB()

export async function createDoc(init: Partial<DocRecord> = {}): Promise<string> {
  const doc: DocRecord = {
    id: crypto.randomUUID(), ownerId: null, title: 'Untitled', folderId: null, content: emptyDoc(),
    page: defaultPage, schemaVersion: SCHEMA_VERSION, deleted: false, starred: false, trashedAt: null,
    createdAt: Date.now(), version: 0, rev: 1, dirty: 1,
    updatedAt: Date.now(), draft: null, stamp: 0, conflict: null, ...init,
  }
  await db.docs.add(doc)
  return doc.id
}

export async function updateDoc(id: string, patch: Partial<DocRecord>) {
  await db.transaction('rw', db.docs, async () => {
    const d = await db.docs.get(id)
    if (d) await db.docs.put({ ...d, ...patch, rev: d.rev + 1, dirty: 1, updatedAt: Date.now() })
  })
}

export const trashDoc = (id: string) => updateDoc(id, { trashedAt: Date.now() })
export const restoreDoc = (id: string) => updateDoc(id, { trashedAt: null })

export async function duplicateDoc(id: string): Promise<string | null> {
  const d = await db.docs.get(id)
  if (!d) return null
  return createDoc({ title: `${d.title} (copy)`, folderId: d.folderId, content: d.content, page: d.page, draft: d.draft })
}

/** Permanent deletion keeps a tombstone so it can be synchronized. */
export async function deleteDoc(id: string) {
  const d = await db.docs.get(id)
  if (!d) return
  if (d.version === 0) await db.docs.delete(id)
  else await updateDoc(id, { deleted: true })
}

/** Documents and subfolders move up to the deleted folder's parent. */
export async function deleteFolder(id: string) {
  await db.transaction('rw', db.docs, db.folders, async () => {
    const up = (await db.folders.get(id))?.parentId ?? null
    for (const d of await db.docs.where('folderId').equals(id).toArray()) await updateDoc(d.id, { folderId: up })
    await db.folders.filter((f) => f.parentId === id).modify({ parentId: up, dirty: 1 })
    await db.folders.update(id, { deleted: true, dirty: 1 })
  })
}

export async function createFolder(name: string, parentId: string | null = null): Promise<string> {
  const id = crypto.randomUUID()
  await db.folders.add({ id, ownerId: null, name: name.slice(0, 200), parentId, deleted: false, dirty: 1 })
  return id
}

/** Returns false when the move would put a folder inside itself. */
export async function moveFolder(id: string, parentId: string | null): Promise<boolean> {
  return db.transaction('rw', db.folders, async () => {
    const seen = new Set<string>()
    for (let at = parentId; at && !seen.has(at); at = (await db.folders.get(at))?.parentId ?? null) {
      if (at === id) return false
      seen.add(at)
    }
    await db.folders.update(id, { parentId, dirty: 1 })
    return true
  })
}

/** Used when changing cloud storage: queue everything for upload to the new place. */
export async function adoptAll(database: NoteDB = db) {
  await database.transaction('rw', database.docs, database.folders, database.assets, async () => {
    await database.docs.toCollection().modify((d) => {
      if (!d.conflict && !d.deleted) Object.assign(d, { ownerId: null, version: 0, dirty: 1 })
    })
    await database.folders.toCollection().modify({ ownerId: null, dirty: 1 })
    await database.assets.toCollection().modify({ uploadedTo: [] })
  })
}
