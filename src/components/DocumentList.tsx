import { Copy, Download, FileText, FolderInput, MoreHorizontal, Pencil, RotateCcw, Star, Trash2 } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type DocRecord } from '../data/db'
import { assetIds } from '../data/sync'
import { formatBytes } from '../data/assets'
import { Menu } from '../ui/Menu'
import { DOC, drag } from '../ui/dnd'
import { destroy, duplicate, moveDoc, moveToTrash, openDoc, renameDoc, restore, toggleStar } from './actions'

const when = (t: number) => {
  const d = new Date(t)
  return d.toDateString() === new Date().toDateString()
    ? `Today, ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
    : d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })
}

export function DocumentList({ docs, onExport, empty }: { docs: DocRecord[]; onExport: (d: DocRecord) => void; empty: string }) {
  const folders = useLiveQuery(() => db.folders.toArray(), []) ?? []
  const assets = useLiveQuery(async () => new Map((await db.assets.toArray()).map((a) => [a.id, a.blob.size])), [])
  const size = (d: DocRecord) =>
    new Blob([JSON.stringify(d.content)]).size + [...new Set(assetIds(d.content))].reduce((n, id) => n + (assets?.get(id) ?? 0), 0)

  if (!docs.length) return <div className="empty"><FileText size={34} /><p>{empty}</p></div>
  return (
    <table className="doc-table">
      <thead><tr><th>Name</th><th className="wide-only">Folder</th><th className="wide-only">Last modified</th><th className="wide-only">Size</th><th><span className="sr">Actions</span></th></tr></thead>
      <tbody>
        {docs.map((d) => (
          <tr key={d.id} {...(d.trashedAt ? {} : drag(DOC, d.id))}>
            <td>
              <button className="doc-name" onClick={() => openDoc(d.id)}>
                <FileText size={17} /><span>{d.title || 'Untitled'}</span>
                {d.starred && <Star size={13} className="starred" aria-label="Starred" />}
                {d.conflict && <span className="badge">Conflict</span>}
              </button>
            </td>
            <td className="wide-only">{folders.find((f) => f.id === d.folderId && !f.deleted)?.name ?? '—'}</td>
            <td className="wide-only">{when(d.updatedAt)}</td>
            <td className="wide-only">{formatBytes(size(d))}</td>
            <td>
              <Menu title={`Actions for ${d.title}`} className="icon-btn" align="right" label={<MoreHorizontal size={18} />}>
                {(close) => {
                  const item = (Icon: typeof Star, label: string, action: () => void, danger = false) => (
                    <button role="menuitem" className={danger ? 'danger-text' : ''} onClick={() => { close(); action() }}><Icon size={16} />{label}</button>
                  )
                  return d.trashedAt ? (
                    <>
                      {item(RotateCcw, 'Restore', () => void restore(d.id))}
                      {item(Trash2, 'Delete permanently', () => void destroy(d.id, d.title), true)}
                    </>
                  ) : (
                    <>
                      {item(FileText, 'Open', () => openDoc(d.id))}
                      {item(Pencil, 'Rename', () => void renameDoc(d.id, d.title))}
                      {item(Star, d.starred ? 'Remove star' : 'Star', () => void toggleStar(d.id))}
                      {item(Copy, 'Duplicate', () => void duplicate(d.id))}
                      {item(FolderInput, 'Move to folder', () => void moveDoc(d.id))}
                      {item(Download, 'Export', () => onExport(d))}
                      {item(Trash2, 'Move to Trash', () => void moveToTrash(d.id), true)}
                    </>
                  )
                }}
              </Menu>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** All documents that have not been permanently deleted, newest first. */
export const useDocs = () => useLiveQuery(() => db.docs.orderBy('updatedAt').reverse().filter((d) => !d.deleted).toArray(), [])
