import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type DocRecord } from './data/db'
import { resolveConflict } from './data/sync'
import type { ExportDoc } from './formats/files'
import { onEquationRequest, type EquationRequest } from './editor/bridge'
import { navigate, store, useRoute } from './app/router'
import { useCloud } from './app/useCloud'
import { Sidebar, TopBar } from './components/Shell'
import { DocumentView, type Current } from './components/DocumentView'
import { ImportDialog } from './components/ImportDialog'
import { ExportDialog } from './components/ExportDialog'
import { useDocs } from './components/DocumentList'
import { ensureWelcome, newDocument, openDoc, restore } from './components/actions'
import { Feedback } from './ui/Feedback'
import { NewDocumentDialog } from './components/NewDocumentDialog'
import { toast } from './ui/notify'
import { Dashboard } from './pages/Dashboard'
import { Library } from './pages/Library'
import { PdfTools } from './pages/PdfTools'
import { Settings } from './pages/Settings'

const EquationDialog = lazy(() => import('./components/EquationDialog').then((m) => ({ default: m.EquationDialog })))
// below these widths (small screens, or a zoomed-in browser) the page gets the space first
const drawerQuery = matchMedia('(max-width: 900px)') // sidebar becomes a drawer
const singleQuery = matchMedia('(max-width: 1099px)') // editor and preview take turns
const tightQuery = matchMedia('(max-width: 1199px)') // sidebar shrinks to icons

function useMedia(query: MediaQueryList) {
  const [matches, setMatches] = useState(query.matches)
  useEffect(() => {
    const onChange = () => setMatches(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [query])
  return matches
}

export function App() {
  const { page, arg } = useRoute()
  const [theme, setTheme] = useState(store.get('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'))
  const narrow = useMedia(drawerQuery)
  const single = useMedia(singleQuery)
  const tight = useMedia(tightQuery)
  const [collapsed, setCollapsed] = useState(store.get('sidebar') === 'collapsed')
  // in the editor the sidebar starts as icons, leaving the width to the two pages
  const [editorCollapsed, setEditorCollapsed] = useState(store.get('editorSidebar') !== 'open')
  const [drawer, setDrawer] = useState(false)
  const [preview, setPreview] = useState(!singleQuery.matches && store.get('preview') !== 'off')
  const [saveState, setSaveState] = useState<'saving' | 'saved' | 'error'>('saved')
  const [equation, setEquation] = useState<EquationRequest | null>(null)
  const [importing, setImporting] = useState<{ accept?: string } | null>(null)
  const [exporting, setExporting] = useState<ExportDoc | null>(null)
  const [pdfVisited, setPdfVisited] = useState(page === 'pdf')
  const cloud = useCloud()
  const docs = useDocs()

  const id = page === 'doc' ? arg : null
  const doc = useLiveQuery(async () => (id ? ((await db.docs.get(id)) ?? null) : undefined), [id])

  useEffect(() => { onEquationRequest(setEquation); void ensureWelcome() }, [])
  useEffect(() => { document.documentElement.dataset.theme = theme; store.set('theme', theme) }, [theme])
  useEffect(() => { setPreview(!single && store.get('preview') !== 'off') }, [single])
  useEffect(() => { setDrawer(false); if (page === 'pdf') setPdfVisited(true); if (singleQuery.matches) setPreview(false) }, [page, arg])
  useEffect(() => {
    if (doc && doc.id === id && doc.deleted) navigate('')
  }, [doc, id])

  const togglePreview = () => { if (!single) store.set('preview', preview ? 'off' : 'on'); setPreview(!preview) }
  const inEditor = page === 'doc'
  const rail = !narrow && (inEditor ? editorCollapsed : collapsed || tight)
  const toggleSidebar = () => {
    if (inEditor) { store.set('editorSidebar', editorCollapsed ? 'open' : 'collapsed'); setEditorCollapsed(!editorCollapsed) }
    else { store.set('sidebar', collapsed ? 'open' : 'collapsed'); setCollapsed(!collapsed) }
  }
  const exportRecord = (d: DocRecord) => setExporting(d)
  const exportOpen = (c: Current) => { if (doc) setExporting({ ...doc, ...c }) }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return
      if (e.key === 's') {
        e.preventDefault()
        if (cloud.provider === 'none') toast('Saved on this device', 'success')
        else void cloud.run()
      }
      if (e.key === '/') {
        e.preventDefault()
        document.querySelector<HTMLButtonElement>('.segmented button:not(.active)')?.click()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cloud])

  // the sidebar already shows where documents are stored; the editor only reports work in progress
  const status = saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Could not save on this device' : ''
  const library = ['documents', 'folders', 'folder', 'recent', 'starred', 'trash'].includes(page)

  return (
    <div className={`app${rail ? ' collapsed' : ''}${drawer ? ' drawer-open' : ''}`}>
      <TopBar docs={docs ?? []} cloud={cloud} theme={theme} setTheme={setTheme} onSidebar={() => setDrawer(!drawer)} />
      <Sidebar page={page} arg={arg} cloud={cloud} collapsed={rail} onCollapse={toggleSidebar} />
      {drawer && <div className="scrim" onClick={() => setDrawer(false)} />}

      <div className="content">
        {!['doc', 'pdf', 'settings'].includes(page) && !library && <Dashboard docs={docs} onImport={(accept) => setImporting({ accept })} onExport={exportRecord} />}
        {library && <Library view={page} folderId={arg} docs={docs} onExport={exportRecord} />}
        {page === 'settings' && <Settings cloud={cloud} theme={theme} setTheme={setTheme} />}
        {/* stays mounted so the file list survives visiting other sections */}
        {(pdfVisited || page === 'pdf') && <div hidden={page !== 'pdf'} className="keep"><PdfTools /></div>}
        {page === 'doc' && doc === null && <div className="page empty"><p>This document was not found on this device.</p></div>}
        {doc && doc.id === id && !doc.deleted && (
          <div className="editor-page">
            {doc.trashedAt && <div className="banner warn">This document is in the Trash.<button onClick={() => void restore(doc.id)}>Restore</button></div>}
            {doc.conflict && (
              <div className="banner warn" role="alert">
                This document was also changed elsewhere ({doc.conflict.deleted ? 'deleted there' : `"${doc.conflict.title}"`}). Nothing has been overwritten.
                <button onClick={() => void resolveConflict(db, doc.id, 'mine').then(() => cloud.run())}>Keep this device's version</button>
                <button onClick={() => void resolveConflict(db, doc.id, 'theirs')}>Use the cloud version</button>
                <button onClick={() => void resolveConflict(db, doc.id, 'both').then(() => cloud.run())}>Keep both</button>
              </div>
            )}
            <div className={`workspace${preview ? ' with-preview' : ''}`}>
              <DocumentView key={`${doc.id}:${doc.stamp}`} doc={doc} showPreview={preview} onPreview={togglePreview}
                status={status} onExport={exportOpen} onSaved={setSaveState} onOpen={openDoc} />
            </div>
          </div>
        )}
      </div>

      {equation && <Suspense fallback={null}><EquationDialog request={equation} onClose={() => setEquation(null)} /></Suspense>}
      {importing && <ImportDialog accept={importing.accept} onClose={() => setImporting(null)} />}
      {exporting && <ExportDialog doc={exporting} onClose={() => setExporting(null)} />}
      <NewDocumentDialog />
      <Feedback />
    </div>
  )
}
