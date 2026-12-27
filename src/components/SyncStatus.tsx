/** The cloud button in the top bar: what is, and is not yet, in Google Drive. */
import { Cloud, CloudAlert, CloudCheck, CloudOff, CloudUpload, ExternalLink, RefreshCw } from 'lucide-react'
import type { DocRecord } from '../data/db'
import { syncLabel, type Cloud as CloudState } from '../app/useCloud'
import { navigate } from '../app/router'
import { Menu } from '../ui/Menu'
import { attempt } from '../ui/notify'
import { openDoc } from './actions'
import { prepareDrive } from '../data/drive'

export function SyncStatus({ docs, cloud }: { docs: DocRecord[]; cloud: CloudState }) {
  const drive = cloud.provider === 'drive'
  const conflicts = docs.filter((d) => d.conflict).length
  const [Icon, tone] = cloud.provider === 'none' || !cloud.online ? [CloudOff, '']
    : cloud.state === 'failed' || cloud.state === 'reconnect' || conflicts ? [CloudAlert, ' bad']
    : cloud.state === 'syncing' ? [RefreshCw, '']
    : cloud.pending ? [CloudUpload, '']
    : cloud.state === 'ok' ? [CloudCheck, ' good'] : [Cloud, '']
  const recent = docs.filter((d) => !d.trashedAt && !d.deleted).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 30)
  const statusOf = (d: DocRecord): [string, string] => {
    if (d.conflict) return ['Conflict', 'bad']
    if (cloud.progress?.id === d.id) return [cloud.progress.phase === 'upload' ? 'Uploading…' : 'Downloading…', 'busy']
    if (cloud.provider === 'none' || d.version === 0 && !d.dirty) return ['On this device', '']
    if (d.dirty) return ['Waiting', '']
    return [drive ? 'In Drive' : 'Synced', '']
  }
  const label = `Cloud sync: ${syncLabel(cloud)}`

  return (
    <Menu title={label} align="right" className={`icon-btn sync-button${tone}`} label={<Icon size={18} className={Icon === RefreshCw ? 'spin' : ''} />}>
      {(close) => (
        // loads Google's sign-in code while the menu is open, ready for the click
        <div className="sync-menu" ref={(el) => { if (el && cloud.driveAvailable) prepareDrive() }}>
          <div className="head" role="status">
            <strong>{drive ? 'Google Drive' : cloud.provider === 'supabase' ? 'notalab. cloud' : 'Not connected'}</strong>
            <small>{drive && cloud.account ? `${cloud.account.email} · ${syncLabel(cloud)}` : syncLabel(cloud)}</small>
          </div>
          {cloud.provider !== 'none' && (
            <ul className="sync-docs">
              {recent.map((d) => {
                const [text, kind] = statusOf(d)
                return <li key={d.id} className={kind}><button className="link" onClick={() => { close(); openDoc(d.id) }}><span>{d.title || 'Untitled'}</span></button><small>{text}</small></li>
              })}
            </ul>
          )}
          {drive && cloud.state !== 'reconnect' && (
            <>
              <button role="menuitem" disabled={!cloud.online || cloud.state === 'syncing'} onClick={() => void cloud.run()}><RefreshCw size={16} />Sync now</button>
              <a className="button" role="menuitem" href="https://drive.google.com/drive/my-drive" target="_blank" rel="noopener noreferrer"><ExternalLink size={16} />Open Google Drive</a>
            </>
          )}
          {cloud.driveAvailable && (!drive || cloud.state === 'reconnect') && (
            <button role="menuitem" className="primary" onClick={() => { close(); void attempt(cloud.connectDrive().then(() => cloud.run())) }}>
              <Cloud size={16} />{drive ? 'Reconnect Google Drive' : 'Connect Google Drive'}
            </button>
          )}
          {!cloud.driveAvailable && !drive && <p className="muted">Google Drive is not set up for this site.</p>}
          <button role="menuitem" onClick={() => { close(); navigate('settings') }}>Sync settings</button>
        </div>
      )}
    </Menu>
  )
}
