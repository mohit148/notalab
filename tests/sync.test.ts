import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { NoteDB, defaultPage, type DocRecord } from '../src/data/db'
import { resolveConflict, sync, type Remote, type RemoteDoc } from '../src/data/sync'

class Server implements Remote {
  docs = new Map<string, RemoteDoc>()
  offline = false
  loseReply = false
  onPush = async () => {}
  private up() { if (this.offline) throw new Error('offline') }
  async listDocs() { this.up(); return [...this.docs.values()].map(({ id, version }) => ({ id, version })) }
  async getDoc(id: string) { this.up(); const d = this.docs.get(id); return d ? structuredClone(d) : null }
  async pushDoc(d: RemoteDoc, base: number) {
    this.up()
    await this.onPush()
    if ((this.docs.get(d.id)?.version ?? 0) !== base) return null
    this.docs.set(d.id, structuredClone({ ...d, version: base + 1 }))
    if (this.loseReply) { this.loseReply = false; throw new Error('connection reset') }
    return base + 1
  }
  async listFolders() { return [] }
  async pushFolder() {}
  async uploadAsset() {}
  async downloadAsset() { return null }
}

let n = 0
let a: NoteDB, b: NoteDB, server: Server
const make = (over: Partial<DocRecord> = {}): DocRecord => ({
  id: 'd1', ownerId: null, title: 'first', folderId: null, content: { type: 'doc', content: [] }, page: defaultPage,
  schemaVersion: 1, deleted: false, starred: false, trashedAt: null, createdAt: 1, version: 0, rev: 1, dirty: 1, updatedAt: 0, draft: null, stamp: 0, conflict: null, ...over,
})
const edit = async (db: NoteDB, patch: Partial<DocRecord>) => {
  const d = (await db.docs.get('d1'))!
  await db.docs.put({ ...d, ...patch, rev: d.rev + 1, dirty: 1 })
}
const get = async (db: NoteDB) => (await db.docs.get('d1'))!
const run = (db: NoteDB) => sync(db, server, 'u1')

/** two devices sharing one synchronized document */
beforeEach(async () => {
  a = new NoteDB(`a${++n}`); b = new NoteDB(`b${n}`); server = new Server()
  await a.docs.add(make())
  await run(a); await run(b)
})

describe('sync', () => {
  it('copies documents between devices', async () => {
    expect((await get(b)).title).toBe('first')
    expect((await get(a)).dirty).toBe(0)
  })
  it('never overwrites when both sides changed', async () => {
    await edit(a, { title: 'from A' }); await edit(b, { title: 'from B' })
    await run(a)
    expect((await run(b)).conflicts).toBe(1)
    expect((await get(b)).title).toBe('from B')
    expect((await get(b)).conflict!.title).toBe('from A')
    await run(b)
    expect(server.docs.get('d1')!.title).toBe('from A')
  })
  for (const choice of ['mine', 'theirs', 'both'] as const) {
    it(`resolves with ${choice}`, async () => {
      await edit(a, { title: 'from A' }); await edit(b, { title: 'from B' })
      await run(a); await run(b)
      await resolveConflict(b, 'd1', choice)
      await run(b)
      const titles = [...server.docs.values()].map((d) => d.title).sort()
      expect(titles).toEqual({ mine: ['from B'], theirs: ['from A'], both: ['from A', 'from B (local copy)'] }[choice])
    })
  }
  it('flags delete against edit', async () => {
    await edit(a, { deleted: true }); await edit(b, { title: 'still editing' })
    await run(a); await run(b)
    expect((await get(b)).conflict!.deleted).toBe(true)
    expect((await get(b)).title).toBe('still editing')
  })
  it('keeps changes when the network fails', async () => {
    await edit(a, { title: 'offline edit' })
    server.offline = true
    await expect(run(a)).rejects.toThrow('offline')
    expect(await get(a)).toMatchObject({ title: 'offline edit', dirty: 1 })
  })
  it('keeps edits typed during an upload pending', async () => {
    await edit(a, { title: 'one' })
    server.onPush = async () => { server.onPush = async () => {}; await edit(a, { title: 'two' }) }
    await run(a)
    expect(await get(a)).toMatchObject({ title: 'two', dirty: 1 })
    await run(a)
    expect(server.docs.get('d1')!.title).toBe('two')
  })
  it('reports a conflict when the server moves during a push', async () => {
    await edit(a, { title: 'from A' })
    server.onPush = async () => { server.docs.set('d1', { ...server.docs.get('d1')!, title: 'raced', version: 9 }) }
    expect((await run(a)).conflicts).toBe(1)
    expect((await get(a)).conflict!.title).toBe('raced')
  })
  it('does not invent a conflict after a lost reply', async () => {
    await edit(a, { title: 'once' })
    server.loseReply = true
    expect((await run(a)).failed).toBe(1)
    expect(await run(a)).toEqual({ conflicts: 0, failed: 0 })
    expect((await get(a)).dirty).toBe(0)
  })
  it('does not upload another account’s documents', async () => {
    await a.docs.add(make({ id: 'other', ownerId: 'u2' }))
    await run(a)
    expect(server.docs.has('other')).toBe(false)
  })
})
