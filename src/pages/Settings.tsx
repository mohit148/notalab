import { Cloud, HardDrive, Monitor } from 'lucide-react'
import type { Cloud as CloudState } from '../app/useCloud'
import { syncLabel } from '../app/useCloud'
import { useEffect } from 'react'
import { prepareDrive } from '../data/drive'
import { signIn } from '../data/supabase'
import { attempt } from '../ui/notify'

export function Settings({ cloud, theme, setTheme }: { cloud: CloudState; theme: string; setTheme: (t: string) => void }) {
  useEffect(prepareDrive, [])
  return (
    <div className="page settings-page">
      <header className="page-head"><h1>Settings</h1></header>
      <section className="panel">
        <header><h2>Appearance</h2></header>
        <label className="row-label">Theme
          <select value={theme} onChange={(e) => setTheme(e.target.value)}><option value="light">Light</option><option value="dark">Dark</option></select>
        </label>
      </section>
      <section className="panel">
        <header><h2>Account</h2></header>
        {!cloud.supabaseAvailable ? <p className="muted">Sign-in is not configured for this installation. notalab. works fully without an account.</p>
          : cloud.session ? <p className="row-label">Signed in as {cloud.session.user.email}<button onClick={() => void attempt(cloud.signOut())}>Sign out</button></p>
          : <p className="row-label">Not signed in<button className="primary" onClick={() => void attempt(Promise.resolve(signIn()))}>Sign in with Google</button></p>}
      </section>
      <section className="panel">
        <header><h2>Storage</h2><span className="muted">{syncLabel(cloud)}</span></header>
        <p className="muted">Documents are always saved on this device first. Cloud storage is optional.</p>
        <div className="provider">
          <Monitor size={22} />
          <span><strong>This device only</strong><small>Nothing leaves your browser.</small></span>
          {cloud.provider === 'none' ? <em>In use</em> : <button onClick={cloud.useLocalOnly}>Use</button>}
        </div>
        <div className="provider">
          <HardDrive size={22} />
          <span>
            <strong>Google Drive</strong>
            <small>{cloud.account ? `Connected: ${cloud.account.email}` : 'Mirrors your folders and documents into a notalab. folder. Access is limited to files notalab. creates.'}</small>
            {!cloud.driveAvailable && <small>Not configured: set VITE_GOOGLE_CLIENT_ID (see README).</small>}
          </span>
          {cloud.account
            ? <span className="buttons">{cloud.state === 'reconnect' && <button className="primary" onClick={() => void attempt(cloud.connectDrive())}>Reconnect</button>}<button onClick={cloud.disconnectDrive}>Disconnect</button></span>
            : <button disabled={!cloud.driveAvailable} onClick={() => void attempt(cloud.connectDrive())}>Connect Drive</button>}
        </div>
        {cloud.supabaseAvailable && (
          <div className="provider">
            <Cloud size={22} />
            <span><strong>notalab. cloud (Supabase)</strong><small>Requires sign-in.</small></span>
            {cloud.provider === 'supabase' ? <em>In use</em> : <button disabled={!cloud.session} onClick={() => void attempt(cloud.useSupabase())}>Use</button>}
          </div>
        )}
        {cloud.provider !== 'none' && <button className="primary" disabled={cloud.state === 'syncing'} onClick={() => void cloud.run()}>Sync now</button>}
      </section>
    </div>
  )
}
