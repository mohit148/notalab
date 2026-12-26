import { useSyncExternalStore } from 'react'

/** Hash routes keep deep links working on any static host and offline. */
export const navigate = (path: string) => { location.hash = `/${path}` }
const subscribe = (f: () => void) => { window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f) }
export function useRoute(): { page: string; arg: string | null } {
  const hash = useSyncExternalStore(subscribe, () => location.hash)
  const [page = '', arg = null] = hash.replace(/^#\/?/, '').split('/')
  return { page, arg }
}
export const store = {
  get: (k: string) => { try { return localStorage.getItem(k) } catch { return null } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* private mode */ } },
}
