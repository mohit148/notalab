import { useEffect, useRef, useState } from 'react'
import { PageOrder, letter, type PageItem } from './PageOrder'
import { ArrowDown, ArrowUp, CircleCheck, CloudUpload, Combine, Download, FolderOpen, GripVertical, LoaderCircle, Plus, X } from 'lucide-react'
import { formatBytes } from '../data/assets'
import { releaseFile } from '../pdf/thumbs'
import { download, fileName } from '../formats/files'
import type { MergeSettings } from '../pdf/merge'

interface Item { id: string; file: File; pages: number }
const MAX = 100 * 1024 * 1024

export function PdfTools() {
  const [files, setFiles] = useState<Item[]>([])
  const [errors, setErrors] = useState<string[]>([])
  const [reading, setReading] = useState<{ done: number; total: number } | null>(null)
  const [settings, setSettings] = useState<MergeSettings>({ size: 'original', orientation: 'auto', numbers: false })
  const [name, setName] = useState('merged')
  const [merging, setMerging] = useState<number | null>(null)
  const [result, setResult] = useState<{ bytes: Uint8Array; url: string; pages: number } | null>(null)
  const [over, setOver] = useState(false)
  const [drag, setDrag] = useState<string | null>(null)
  const [pages, setPages] = useState<PageItem[]>([])
  const input = useRef<HTMLInputElement>(null)
  const allPages = (list: Item[]) => list.flatMap((f) => Array.from({ length: f.pages }, (_, page) => ({ file: f.id, page })))

  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url) }, [result])
  // page pictures are dropped with their file, and when leaving this screen
  const open = useRef<File[]>([])
  useEffect(() => {
    const now = files.map((f) => f.file)
    open.current.filter((f) => !now.includes(f)).forEach(releaseFile)
    open.current = now
  }, [files])
  useEffect(() => () => open.current.forEach(releaseFile), [])
  const outcome = useRef<HTMLElement>(null)
  useEffect(() => { outcome.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [result])
  // pages follow their files; an order chosen inside a file is kept when files move
  const change = (next: Item[]) => {
    const at = new Map(next.map((f, i) => [f.id, i]))
    setPages((p) => p.filter((x) => at.has(x.file)).sort((a, b) => at.get(a.file)! - at.get(b.file)!))
    setFiles(next)
    setResult(null)
  }
  const reorder = (next: PageItem[]) => { setPages(next); setResult(null) }
  const set = (patch: Partial<MergeSettings>) => { setSettings({ ...settings, ...patch }); setResult(null) }

  const add = async (list: File[]) => {
    const { countPages } = await import('../pdf/merge')
    const problems: string[] = []
    const added: Item[] = []
    for (const [i, file] of list.entries()) {
      setReading({ done: i, total: list.length })
      try {
        if (file.size > MAX) throw new Error(`"${file.name}" is larger than 100 MB.`)
        added.push({ id: crypto.randomUUID(), file, pages: await countPages(await file.arrayBuffer(), file.name) })
      } catch (e) {
        problems.push((e as Error).message)
      }
    }
    setReading(null)
    setErrors(problems)
    if (added.length) { setFiles((f) => [...f, ...added]); setPages((p) => [...p, ...allPages(added)]); setResult(null) }
  }

  const move = (from: number, to: number) => {
    if (to < 0 || to >= files.length || from === to) return
    const next = [...files]
    next.splice(to, 0, ...next.splice(from, 1))
    change(next)
  }

  const merge = async () => {
    setErrors([])
    setMerging(0)
    try {
      const { mergePdfs, countPages } = await import('../pdf/merge')
      const inputs = await Promise.all(files.map(async (f) => ({ name: f.file.name, bytes: await f.file.arrayBuffer() })))
      const order = pages.map((p) => ({ file: files.findIndex((f) => f.id === p.file), page: p.page }))
      const bytes = await mergePdfs(inputs, settings, setMerging, order)
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
      setResult({ bytes, url, pages: await countPages(bytes, 'result') })
    } catch (e) {
      setErrors([(e as Error).message]) // the file list is kept
    } finally {
      setMerging(null)
    }
  }
  const save = () => download(result!.bytes as BlobPart, `${fileName(name.replace(/\.pdf$/i, ''))}.pdf`, 'application/pdf')

  return (
    <div className={`page pdf-page${over ? ' over' : ''}`}
      // files can be dropped anywhere on this screen
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) void add([...e.dataTransfer.files]) }}>
      <header className="page-head">
        <div><h1>Merge PDFs</h1><p className="muted">Combine files into one. Everything happens on this device; nothing is uploaded.</p></div>
      </header>
      <input ref={input} type="file" accept="application/pdf,.pdf" multiple hidden
            onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = '' }} />
      {errors.map((e) => <p key={e} className="alert" role="alert">{e}</p>)}
      {!files.length ? (
        <section className={`dropzone big${over ? ' over' : ''}`}>
          <CloudUpload size={44} />
          <strong>Drag and drop PDF files here</strong>
          <button onClick={() => input.current!.click()}><FolderOpen size={16} />Browse Files</button>
          <small>PDF only · up to 100 MB per file</small>
          {reading && <><progress value={reading.done} max={reading.total} /><small>Reading file {reading.done + 1} of {reading.total}</small></>}
        </section>

) : (
        <div className="pdf-work">
          <div className="pdf-main">
      {result && (
        <section ref={outcome} className="panel result" aria-live="polite">
          <header>
            <h2><CircleCheck size={20} className="ok" />Merged {result.pages} pages · {formatBytes(result.bytes.length)}</h2>
            <span>
              <a className="button" href={result.url} target="_blank" rel="noreferrer">Open preview in new tab</a>
              <button className="primary" onClick={save}><Download size={16} />Download PDF</button>
            </span>
          </header>
          <iframe title="Merged PDF preview" src={result.url} />
        </section>
      )}
            <PageOrder files={files} pages={pages} onChange={reorder} onReset={() => reorder(allPages(files))} />
          </div>
          <aside className="pdf-side">
        <section className="panel">
          <header><h2>Files to Merge ({files.length})</h2><button className="link" onClick={() => change([])}>Clear all</button></header>
          <ol className="file-list">
            {files.map((f, i) => (
              <li key={f.id} draggable className={drag === f.id ? 'dragging' : ''}
                onDragStart={(e) => { setDrag(f.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', f.id) }}
                onDragOver={(e) => {
                  if (!drag) return
                  e.preventDefault()
                  if (drag !== f.id) move(files.findIndex((x) => x.id === drag), i)
                }}
                onDrop={(e) => { if (drag) { e.preventDefault(); e.stopPropagation() } }}
                onDragEnd={() => setDrag(null)}>
                <GripVertical size={17} className="grip" aria-hidden />
                <span className="pdf-icon">PDF</span>
                <span className="tag">{letter(i)}</span>
                <span className="file-info"><strong>{f.file.name}</strong><small>{f.pages} page{f.pages > 1 ? 's' : ''} · {formatBytes(f.file.size)}</small></span>
                <button className="icon-btn" title="Move up" aria-label={`Move ${f.file.name} up`} disabled={!i} onClick={() => move(i, i - 1)}><ArrowUp size={15} /></button>
                <button className="icon-btn" title="Move down" aria-label={`Move ${f.file.name} down`} disabled={i === files.length - 1} onClick={() => move(i, i + 1)}><ArrowDown size={15} /></button>
                <button className="icon-btn" title="Remove" aria-label={`Remove ${f.file.name}`} onClick={() => change(files.filter((x) => x.id !== f.id))}><X size={16} /></button>
              </li>
            ))}
          </ol>
          <button className="add-files" disabled={!!reading} onClick={() => input.current!.click()}>
            <Plus size={16} />{reading ? `Reading file ${reading.done + 1} of ${reading.total}` : 'Add PDFs'}
          </button>
        </section>

        <section className="panel settings">
          <header><h2>Merge Settings</h2></header>
          <label>Output file name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label>Page size
            <select value={settings.size} onChange={(e) => set({ size: e.target.value as MergeSettings['size'] })}>
              <option value="original">Keep original</option><option value="A4">A4 (210 × 297 mm)</option><option value="Letter">Letter (8.5 × 11 in)</option>
            </select>
          </label>
          {settings.size !== 'original' && (
            <>
              <label>Orientation
                <select value={settings.orientation} onChange={(e) => set({ orientation: e.target.value as MergeSettings['orientation'] })}>
                  <option value="auto">Match each page</option><option value="portrait">Portrait</option><option value="landscape">Landscape</option>
                </select>
              </label>
              <small className="muted">Resizing drops clickable links and form fields.</small>
            </>
          )}
          <label className="check"><input type="checkbox" checked={settings.numbers} onChange={(e) => set({ numbers: e.target.checked })} />Add page numbers</label>
          <button className="primary large" disabled={!pages.length || merging !== null || !!reading} onClick={() => void merge()}>
            {merging === null ? <><Combine size={18} />Merge PDFs</> : <><LoaderCircle className="spin" size={18} />Merging {Math.min(merging + 1, files.length)} of {files.length}…</>}
          </button>
          {merging !== null && <progress value={merging} max={files.length} />}
        </section>
          </aside>
        </div>
      )}
    </div>
  )
}
