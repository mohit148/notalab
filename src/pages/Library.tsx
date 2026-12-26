import { Folder, FolderPlus, Pencil, Plus, Trash2 } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, deleteDoc, deleteFolder, type DocRecord } from '../data/db'
import { navigate } from '../app/router'
import { confirmAction, promptText } from '../ui/notify'
import { DocumentList } from '../components/DocumentList'
import { chooseFolderParent, dropDoc, dropFiles, dropFolder, newDocument, newFolder } from '../components/actions'
import { folderTree } from '../app/folders'
import { DOC, FOLDER, drag, drop } from '../ui/dnd'

/** Documents, folders, recent, starred and trash share one list. */
export function Library({ view, folderId, docs, onExport }: {
  view: string; folderId: string | null; docs: DocRecord[] | undefined; onExport: (d: DocRecord) => void
}) {
  const rows = folderTree(useLiveQuery(() => db.folders.toArray(), []) ?? [])
  const folders = rows.map((r) => r.folder)
  const folder = folders.find((f) => f.id === folderId)
  const all = docs ?? []
  const active = all.filter((d) => !d.trashedAt)
  const openedRecently = active.slice(0, 20)
  const shown = view === 'trash' ? all.filter((d) => d.trashedAt)
    : view === 'starred' ? active.filter((d) => d.starred)
    : view === 'recent' ? openedRecently
    : view === 'folder' ? active.filter((d) => d.folderId === folderId)
    : active
  const title = view === 'folder' ? folder?.name ?? 'Folder'
    : ({ documents: 'Documents', folders: 'Folders', recent: 'Recent', starred: 'Starred', trash: 'Trash' } as Record<string, string>)[view]

  const emptyTrash = async () => {
    if (await confirmAction('Empty Trash?', `${shown.length} document(s) will be permanently deleted.`, 'Delete all', true))
      for (const d of shown) await deleteDoc(d.id)
  }
  // at the top level: folders with no visible parent
  const children = view === 'folder' ? folders.filter((f) => f.parentId === folderId) : rows.filter((r) => !r.depth).map((r) => r.folder)
  const cards = (
    <div className="folder-grid">
      {children.map((f) => (
        <button key={f.id} className="card" onClick={() => navigate(`folder/${f.id}`)} {...drag(FOLDER, f.id)}
          {...drop({ [DOC]: (id) => dropDoc(id, f.id), [FOLDER]: (id) => dropFolder(id, f.id) }, (files) => dropFiles(files, f.id))}>
          <Folder /><strong>{f.name}</strong>
          <span>{active.filter((d) => d.folderId === f.id).length} document(s), {folders.filter((c) => c.parentId === f.id).length} folder(s)</span>
        </button>
      ))}
    </div>
  )
  const parent = folders.find((f) => f.id === folder?.parentId)
  const takesFiles = view === 'documents' || view === 'folder'
  return (
    <div className="page" {...drop({}, takesFiles ? (files) => dropFiles(files, folderId) : undefined)}>
      <header className="page-head">
        {view === 'folder' && (
          <button className="link" onClick={() => navigate(parent ? `folder/${parent.id}` : 'folders')}
            {...drop({ [DOC]: (id) => dropDoc(id, parent?.id ?? null), [FOLDER]: (id) => dropFolder(id, parent?.id ?? null) })}>
            {parent?.name ?? 'Folders'} /
          </button>
        )}
        <h1>{title}</h1>
        {view === 'folders' && <button className="primary" onClick={() => void newFolder()}><FolderPlus size={16} />New folder</button>}
        {(view === 'documents' || view === 'folder') && <button className="primary" onClick={() => void newDocument(folderId)}><Plus size={16} />New document</button>}
        {view === 'folder' && folder && <button onClick={() => void newFolder(folder.id)}><FolderPlus size={16} />New subfolder</button>}
        {view === 'trash' && shown.length > 0 && <button className="danger" onClick={() => void emptyTrash()}>Empty Trash</button>}
        {view === 'folder' && folder && (
          <>
            <button onClick={async () => {
              const name = (await promptText('Rename folder', folder.name))?.trim()
              if (name) await db.folders.update(folder.id, { name: name.slice(0, 200), dirty: 1 })
            }}><Pencil size={15} />Rename</button>
            <button onClick={() => void chooseFolderParent(folder.id)}>Move</button>
            <button onClick={async () => {
              if (await confirmAction('Delete folder?', 'Documents and subfolders inside move up one level.', 'Delete folder', true)) {
                await deleteFolder(folder.id)
                navigate('folders')
              }
            }}><Trash2 size={15} />Delete folder</button>
          </>
        )}
      </header>
      {view === 'folders' ? (
        folders.length ? cards : <div className="empty"><Folder size={34} /><p>No folders yet.</p></div>
      ) : (
        <>
        {view === 'folder' && children.length > 0 && cards}
        <section className="panel">
          <DocumentList docs={shown} onExport={onExport}
            empty={view === 'trash' ? 'Trash is empty.' : view === 'starred' ? 'Star a document to find it here.' : 'No documents here yet. Drop files here to import.'} />
        </section>
        </>
      )}
    </div>
  )
}
