import { useCallback, useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Session } from '@supabase/supabase-js'
import { db, adoptAll } from '../data/db'
import { sync, type Progress } from '../data/sync'
import { supabase, supabaseRemote, signOut } from '../data/supabase'
import { DriveAuthError, authorizeDrive, driveClient, driveClientId, driveRemote, driveToken, revokeDrive } from '../data/drive'
import { confirmAction, toast } from '../ui/notify'
import { store } from './router'

export type Provider = 'none' | 'drive' | 'supabase'
export type SyncState = 'idle' | 'syncing' | 'ok' | 'failed' | 'reconnect'
export interface DriveAccount { id: string; email: string; used?: number; limit?: number }

const client = driveClient(driveToken)
const readAccount = (): DriveAccount | null => { try { return JSON.parse(store.get('driveAccount') ?? 'null') } catch { return null } }

export function useCloud() {
  const [session, setSession] = useState<Session | null>(null)
  const [choice, setChoice] = useState(store.get('provider') as Provider | null)
  const [account, setAccount] = useState(readAccount)
  const [state, setState] = useState<SyncState>('idle')
  const [progress, setProgress] = useState<Progress | null>(null)
  const [online, setOnline] = useState(navigator.onLine)
  const retries = useRef(0)
  const running = useRef(false)
  const again = useRef(false)
  const changes = useLiveQuery(async () =>
    (await db.docs.where('dirty').equals(1).filter((d) => !d.conflict).toArray()).map((d) => `${d.id}:${d.rev}`).join(), []) ?? ''
  const folderChanges = useLiveQuery(() => db.folders.where('dirty').equals(1).count(), []) ?? 0
  const pending = (changes ? changes.split(',').length : 0) + folderChanges

  // people who signed in before providers existed keep syncing to Supabase
  const provider: Provider = choice ?? (session ? 'supabase' : 'none')
  const userId = session?.user.id

  useEffect(() => {
    if (!supabase) return
    void supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  /** quiet: a background check for changes made elsewhere, which should not flash the status */
  const run = useCallback(async (quiet = false): Promise<void> => {
    if (!navigator.onLine || provider === 'none') return
    // a change that arrives during a sync gets its own run right after
    if (running.current) { if (!quiet) again.current = true; return }
    if (provider === 'drive' && (!account || !driveToken())) return setState('reconnect')
    if (provider === 'supabase' && !(supabase && userId)) return
    running.current = true
    if (!quiet) setState('syncing')
    const work = async () => {
      const remote = provider === 'drive' ? driveRemote(client, db) : supabaseRemote(supabase!, userId!)
      const target = provider === 'drive' ? `drive:${account!.id}` : userId!
      return sync(db, remote, target, setProgress)
    }
    try {
      // one tab at a time, so two tabs never upload the same change twice
      const r = navigator.locks ? await navigator.locks.request('opennote-sync', work) : await work()
      setState(r.failed ? 'failed' : 'ok')
      retries.current = r.failed ? retries.current + 1 : 0
    } catch (e) {
      console.error(e)
      retries.current++
      setState(e instanceof DriveAuthError ? 'reconnect' : 'failed')
    } finally {
      running.current = false
      setProgress(null)
    }
    if (again.current) { again.current = false; await run() }
  }, [provider, account, userId])

  // on open and when the connection returns
  useEffect(() => {
    const on = () => { setOnline(true); retries.current = 0; void run() }
    const off = () => setOnline(false)
    void run()
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [run])
  // after edits settle, not on every keystroke
  useEffect(() => {
    if (!pending || provider === 'none') return
    // Drive mirrors changes almost at once, after a short pause in typing
    const t = setTimeout(() => void run(), provider === 'drive' ? 3_000 : 15_000)
    return () => clearTimeout(t)
  }, [changes, folderChanges, pending, provider, run])
  // pick up changes from other devices while the app is in view
  useEffect(() => {
    if (provider !== 'drive') return
    const check = () => { if (document.visibilityState === 'visible' && driveToken()) void run(true) }
    const t = setInterval(check, 20_000)
    document.addEventListener('visibilitychange', check)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', check) }
  }, [provider, run])
  // retry failures with growing delays
  useEffect(() => {
    if (state !== 'failed' || retries.current > 5) return
    const t = setTimeout(() => void run(), 15_000 * 2 ** retries.current)
    return () => clearTimeout(t)
  }, [state, run])

  const choose = (p: Provider) => { store.set('provider', p); setChoice(p); setState('idle') }

  /** Documents already tied to another storage are only copied with consent. */
  const moveTo = async (target: string, name: string) => {
    const elsewhere = await db.docs.filter((d) => !!d.ownerId && d.ownerId !== target && !d.deleted).count()
    if (elsewhere && await confirmAction('Copy existing documents?',
      `${elsewhere} document(s) on this device are linked to other cloud storage. Copy them to ${name} too? The originals are not changed.`, 'Copy them')) await adoptAll()
  }

  const connectDrive = async () => {
    await authorizeDrive()
    const about = await client.about()
    const next: DriveAccount = {
      id: about.user.permissionId, email: about.user.emailAddress,
      used: Number(about.storageQuota.usage) || 0, limit: Number(about.storageQuota.limit) || undefined,
    }
    await moveTo(`drive:${next.id}`, 'Google Drive')
    store.set('driveAccount', JSON.stringify(next))
    setAccount(next)
    choose('drive')
    toast('Google Drive connected', 'success')
  }
  const disconnectDrive = () => {
    revokeDrive()
    store.set('driveAccount', 'null')
    setAccount(null)
    choose('none')
  }
  const useSupabase = async () => {
    if (userId) await moveTo(userId, 'notalab. cloud')
    choose('supabase')
  }

  return {
    provider, session, account, state, progress, pending, online, run, connectDrive, disconnectDrive, useSupabase,
    useLocalOnly: () => choose('none'), driveAvailable: !!driveClientId, supabaseAvailable: !!supabase,
    signOut: async () => { await signOut(); if (provider === 'supabase') choose('none') },
  }
}
export type Cloud = ReturnType<typeof useCloud>

export function syncLabel(c: Cloud): string {
  if (c.provider === 'none') return 'Saved locally'
  if (!c.online) return c.pending ? 'Offline · changes pending' : 'Offline'
  if (c.state === 'reconnect') return 'Reconnect Drive to sync'
  if (c.state === 'syncing') return c.progress ? `${c.progress.phase === 'upload' ? 'Uploading' : 'Checking'} ${c.progress.done}/${c.progress.total}` : 'Syncing…'
  if (c.state === 'failed') return 'Sync failed · saved locally'
  return c.pending ? 'Pending sync' : 'Synced'
}
