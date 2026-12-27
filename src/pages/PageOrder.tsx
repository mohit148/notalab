/** The pages of the merged file, shown as pictures that can be dragged into any order. */
import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Maximize2, RotateCcw, X } from 'lucide-react'
import { pagePicture } from '../pdf/thumbs'

export interface PageItem { file: string; page: number }
export const letter = (i: number): string => (i < 26 ? '' : letter(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26))
const SIZES = { S: 140, M: 190, L: 280 } as const

/** Drawn only once it is near the screen. */
function Picture({ file, page, width, alt }: { file: File; page: number; width: number; alt: string }) {
  const box = useRef<HTMLSpanElement>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    const watch = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      watch.disconnect()
      pagePicture(file, page, width).then((u) => live && setUrl(u), () => live && setFailed(true))
    }, { rootMargin: '300px' })
    watch.observe(box.current!)
    return () => { live = false; watch.disconnect() }
  }, [file, page, width])
  return (
    <span className="picture" ref={box}>
      {url ? <img src={url} alt={alt} draggable={false} /> : <small>{failed ? 'No preview' : 'Loading…'}</small>}
    </span>
  )
}

export function PageOrder({ files, pages, onChange, onReset }: {
  files: { id: string; file: File }[]; pages: PageItem[]; onChange: (p: PageItem[]) => void; onReset: () => void
}) {
  const [drag, setDrag] = useState<string | null>(null)
  const [size, setSize] = useState<keyof typeof SIZES>('M')
  const [viewing, setViewing] = useState<number | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const key = (p: PageItem) => `${p.file}:${p.page}`
  const move = (from: number, to: number) => {
    if (from < 0 || to < 0 || to >= pages.length || from === to) return
    const next = [...pages]
    next.splice(to, 0, ...next.splice(from, 1))
    onChange(next)
  }
  const info = (p: PageItem) => {
    const f = files.findIndex((x) => x.id === p.file)
    return { f, file: files[f]?.file, name: `page ${p.page + 1} of ${files[f]?.file.name}` }
  }
  const shown = viewing === null ? null : pages[viewing]
  useEffect(() => { if (shown && !dialog.current!.open) dialog.current!.showModal() }, [shown])
  const step = (by: number) => setViewing((v) => v === null ? v : Math.min(pages.length - 1, Math.max(0, v + by)))

  return (
    <section className="panel page-order">
      <header>
        <h2>Pages ({pages.length})</h2>
        <span className="order-tools">
          <span className="segmented" role="group" aria-label="Preview size">
            {(Object.keys(SIZES) as (keyof typeof SIZES)[]).map((s) =>
              <button key={s} className={size === s ? 'active' : ''} aria-pressed={size === s} onClick={() => setSize(s)}>{s}</button>)}
          </span>
          <button className="link" onClick={onReset}><RotateCcw size={14} />Reset</button>
        </span>
      </header>
      <p className="muted">Drag pages into the order you want. Click a page to read it.</p>
      <ol className="page-tiles" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${SIZES[size]}px), 1fr))` }}>
        {pages.map((p, i) => {
          const { f, file, name } = info(p)
          if (!file) return null
          return (
            <li key={key(p)} className={`page-tile${drag === key(p) ? ' dragging' : ''}`} draggable tabIndex={0}
              aria-label={`Position ${i + 1}: ${name}`}
              onDragStart={(e) => { setDrag(key(p)); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', key(p)) }}
              onDragOver={(e) => {
                if (!drag) return
                e.preventDefault()
                if (drag !== key(p)) move(pages.findIndex((x) => key(x) === drag), i)
              }}
              onDrop={(e) => { if (drag) { e.preventDefault(); e.stopPropagation() } }}
              onDragEnd={() => setDrag(null)}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return
                if (e.key === 'Enter') return setViewing(i)
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
                e.preventDefault()
                move(i, i + (e.key === 'ArrowLeft' ? -1 : 1))
              }}>
              <button type="button" className="sheet-button" title={`Read ${name}`} aria-label={`Read ${name}`} onClick={() => setViewing(i)}>
                <Picture file={file} page={p.page} width={560} alt={name} />
                <span className="zoom" aria-hidden><Maximize2 size={14} /></span>
              </button>
              <div className="tile-info">
                <b>{i + 1}</b>
                <span title={file.name}><span className="tag">{letter(f)}</span> page {p.page + 1}</span>
              </div>
              <div className="acts">
                <button className="icon-btn" title="Move earlier" aria-label={`Move ${name} earlier`} disabled={!i} onClick={() => move(i, i - 1)}><ChevronLeft size={16} /></button>
                <button className="icon-btn" title="Leave out" aria-label={`Leave out ${name}`} onClick={() => onChange(pages.filter((_, n) => n !== i))}><X size={15} /></button>
                <button className="icon-btn" title="Move later" aria-label={`Move ${name} later`} disabled={i === pages.length - 1} onClick={() => move(i, i + 1)}><ChevronRight size={16} /></button>
              </div>
            </li>
          )
        })}
      </ol>
      {shown && info(shown).file && (
        <dialog ref={dialog} className="page-view" aria-label="Page preview" onClose={() => setViewing(null)}
          onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close() }}
          onKeyDown={(e) => { if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1) }}>
          <header>
            <strong>{viewing! + 1} of {pages.length}</strong>
            <span className="muted">{info(shown).name}</span>
            <button className="icon-btn" title="Close" aria-label="Close" onClick={() => dialog.current!.close()}><X size={18} /></button>
          </header>
          <div className="view-body">
            <button className="icon-btn" title="Previous page" aria-label="Previous page" disabled={!viewing} onClick={() => step(-1)}><ChevronLeft size={22} /></button>
            <Picture key={key(shown)} file={info(shown).file!} page={shown.page} width={1400} alt={info(shown).name} />
            <button className="icon-btn" title="Next page" aria-label="Next page" disabled={viewing === pages.length - 1} onClick={() => step(1)}><ChevronRight size={22} /></button>
          </div>
        </dialog>
      )}
    </section>
  )
}
