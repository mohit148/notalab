import { useRef, useState } from 'react'
import { FileUp, LoaderCircle } from 'lucide-react'
import { Modal } from '../ui/Modal'
import { ACCEPT, importFiles, openDoc } from './actions'

type Result = Awaited<ReturnType<typeof importFiles>>

export function ImportDialog({ onClose, accept = ACCEPT }: { onClose: () => void; accept?: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const [results, setResults] = useState<Result>([])

  const run = async (files: File[], close: (then?: () => void) => void) => {
    if (!files.length || busy) return
    setBusy(true)
    const r = await importFiles(files)
    setBusy(false)
    setResults(r)
    // go straight to the document when there is nothing to report
    if (r.length === 1 && r[0].id && !r[0].warnings.length) close(() => openDoc(r[0].id!))
  }

  return (
    <Modal title="Import documents" onClose={onClose}>
      {(close) => (
        <>
          <div className={`dropzone${over ? ' over' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); void run([...e.dataTransfer.files], close) }}>
            {busy ? <LoaderCircle className="spin" size={30} /> : <FileUp size={30} />}
            <strong>{busy ? 'Importing…' : 'Drop files here'}</strong>
            <button onClick={() => input.current!.click()} disabled={busy}>Browse files</button>
            <small>.nnote · .md · .tex · .pdf · .zip (Markdown or LaTeX project)</small>
            <input ref={input} type="file" multiple hidden accept={accept}
              onChange={(e) => { void run([...(e.target.files ?? [])], close); e.target.value = '' }} />
          </div>
          <p className="muted">PDFs are attached as reference files. They are not converted into editable text.</p>
          <ul className="results">
            {results.map((r, i) => (
              <li key={i} className={r.error ? 'error' : ''}>
                <div>
                  <strong>{r.name}</strong>
                  <span>{r.error ?? (r.warnings.length ? `Imported with ${r.warnings.length} note(s):` : 'Imported')}</span>
                  {r.warnings.map((w) => <small key={w}>{w}</small>)}
                </div>
                {r.id && <button onClick={() => close(() => openDoc(r.id!))}>Open</button>}
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  )
}
