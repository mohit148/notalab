import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Remote, RemoteDoc } from './sync'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY
// A bad value in .env.local must not stop the app: it runs local-only and says why in the console.
function connect(): SupabaseClient | null {
  if (!url || !key) return null
  try {
    return createClient(url, key, { auth: { flowType: 'pkce' } }) // pkce: tokens arrive in ?code=, not in the #route
  } catch (e) {
    console.error('Cloud sync is off. Check VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local:', e)
    return null
  }
}
export const supabase = connect()

export const signIn = () =>
  supabase?.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } })
export const signOut = () => supabase?.auth.signOut()

const fromRow = (r: any): RemoteDoc => ({
  id: r.id, version: r.version, title: r.title, folderId: r.folder_id, content: r.content,
  page: r.page, schemaVersion: r.schema_version, deleted: r.deleted,
  starred: r.meta?.starred ?? false, trashedAt: r.meta?.trashedAt ?? null, createdAt: r.meta?.createdAt ?? 0,
})
const check = <T>({ data, error }: { data: T; error: any }): T => {
  if (error) throw error
  return data
}

export function supabaseRemote(sb: SupabaseClient, userId: string): Remote {
  return {
    async listDocs() {
      const all: { id: string; version: number }[] = []
      for (let from = 0; ; from += 1000) {
        const rows = check(await sb.from('documents').select('id, version').order('id').range(from, from + 999)) ?? []
        all.push(...rows)
        if (rows.length < 1000) return all
      }
    },
    async getDoc(id) {
      const r = check(await sb.from('documents').select('*').eq('id', id).maybeSingle())
      return r ? fromRow(r) : null
    },
    async pushDoc(d, base) {
      const row = {
        title: d.title, folder_id: d.folderId, content: d.content, page: d.page,
        schema_version: d.schemaVersion, deleted: d.deleted, version: base + 1,
        meta: { starred: d.starred, trashedAt: d.trashedAt, createdAt: d.createdAt },
      }
      if (base === 0) {
        const { error } = await sb.from('documents').insert({ ...row, id: d.id, user_id: userId })
        if (error?.code === '23505') return null
        if (error) throw error
        return 1
      }
      const rows = check(await sb.from('documents').update(row).eq('id', d.id).eq('version', base).select('version'))
      return rows?.length ? rows[0].version : null
    },
    async listFolders() {
      const rows = check(await sb.from('folders').select('*')) ?? []
      return rows.map((r: any) => ({ id: r.id, name: r.name, deleted: r.deleted, parentId: r.parent_id }))
    },
    async pushFolder({ parentId, ...f }) {
      const row = { ...f, user_id: userId }
      const { error } = await sb.from('folders').upsert({ ...row, parent_id: parentId ?? null })
      // projects without supabase/upgrade-subfolders.sql keep syncing, without nesting
      if (error && /parent_id/.test(error.message)) check(await sb.from('folders').upsert(row))
      else if (error) throw error
    },
    async uploadAsset(a) {
      const { error } = await sb.storage.from('assets').upload(`${userId}/${a.id}`, a.blob, { contentType: a.blob.type })
      if (error && !/exists|duplicate/i.test(error.message)) throw error
    },
    async downloadAsset(id) {
      return check(await sb.storage.from('assets').download(`${userId}/${id}`))
    },
  }
}
