import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { folderTree } from '../app/folders'
import { createDoc, db, defaultPage, paperSizes, paperStyles, type PageSettings } from '../data/db'
import { Modal } from '../ui/Modal'
import { PageColorOptions } from './PageBar'
import { attempt } from '../ui/notify'
import { NEW_DOCUMENT, openDoc } from './actions'

function Form({ folderId, onClose }: { folderId: string | null; onClose: () => void }) {
  const [title, setTitle] = useState('')
  const [folder, setFolder] = useState(folderId ?? '')
  const [size, setSize] = useState<PageSettings['size']>(defaultPage.size)
  const [style, setStyle] = useState<NonNullable<PageSettings['style']>>('plain')
  const [color, setColor] = useState<PageSettings['color']>()
  const [busy, setBusy] = useState(false)
  const folders = folderTree(useLiveQuery(() => db.folders.toArray(), []) ?? [])
  return (
    <Modal title="New document" onClose={onClose}>
      {(close) => (
        <form className="new-doc" onSubmit={(e) => {
          e.preventDefault()
          if (busy) return
          setBusy(true)
          void attempt(createDoc({ title: title.trim() || 'Untitled', folderId: folder || null, page: { ...defaultPage, size, style, ...(color && { color }) } })
            .then((id) => close(() => openDoc(id))))
        }}>
          <label>Name<input autoFocus value={title} maxLength={500} placeholder="Untitled" onChange={(e) => setTitle(e.target.value)} /></label>
          <label>Folder
            <select value={folder} onChange={(e) => setFolder(e.target.value)}>
              <option value="">No folder</option>
              {folders.map(({ folder: f, depth }) => <option key={f.id} value={f.id}>{'\u00a0\u00a0\u00a0'.repeat(depth)}{f.name}</option>)}
            </select>
          </label>
          <div className="pair">
            <label>Paper size<select value={size} onChange={(e) => setSize(e.target.value as PageSettings['size'])}>{Object.keys(paperSizes).map((k) => <option key={k}>{k}</option>)}</select></label>
            <label>Paper style<select value={style} onChange={(e) => setStyle(e.target.value as NonNullable<PageSettings['style']>)}>{Object.entries(paperStyles).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          </div>
          <label>Page color<select aria-label="Page color" value={color ?? ''} onChange={(e) => setColor((e.target.value || undefined) as PageSettings['color'])}><PageColorOptions /></select></label>
          <menu>
            <button type="button" onClick={() => close()}>Cancel</button>
            <button className="primary" disabled={busy}>Create</button>
          </menu>
        </form>
      )}
    </Modal>
  )
}

export function NewDocumentDialog() {
  const [open, setOpen] = useState<{ folderId: string | null } | null>(null)
  useEffect(() => {
    const show = (e: Event) => setOpen({ folderId: (e as CustomEvent<string | null>).detail })
    window.addEventListener(NEW_DOCUMENT, show)
    return () => window.removeEventListener(NEW_DOCUMENT, show)
  }, [])
  return open && <Form folderId={open.folderId} onClose={() => setOpen(null)} />
}
