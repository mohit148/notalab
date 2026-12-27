/** The pages of the merged file as numbered tiles that can be dragged into any order. */
import { useState } from 'react'
import { ChevronLeft, ChevronRight, RotateCcw, X } from 'lucide-react'

export interface PageItem { file: string; page: number }
export const letter = (i: number): string => (i < 26 ? '' : letter(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26))

export function PageOrder({ files, pages, onChange, onReset }: {
  files: { id: string; file: File }[]; pages: PageItem[]; onChange: (p: PageItem[]) => void; onReset: () => void
}) {
  const [drag, setDrag] = useState<string | null>(null)
  const key = (p: PageItem) => `${p.file}:${p.page}`
  const move = (from: number, to: number) => {
    if (from < 0 || to < 0 || to >= pages.length || from === to) return
    const next = [...pages]
    next.splice(to, 0, ...next.splice(from, 1))
    onChange(next)
  }
  return (
    <section className="panel page-order">
      <header>
        <h2>Page order ({pages.length})</h2>
        <button className="link" onClick={onReset}><RotateCcw size={14} />Reset</button>
      </header>
      <p className="muted">Drag a box, or use its arrows. The big number is the page number in its own file; the letter shows which file.</p>
      <ol className="page-tiles">
        {pages.map((p, i) => {
          const f = files.findIndex((x) => x.id === p.file)
          const name = `page ${p.page + 1} of ${files[f]?.file.name}`
          return (
            <li key={key(p)} className={`page-tile${drag === key(p) ? ' dragging' : ''}`} draggable tabIndex={0}
              title={name} aria-label={`Position ${i + 1}: ${name}`}
              onDragStart={(e) => { setDrag(key(p)); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', key(p)) }}
              onDragOver={(e) => {
                if (!drag) return
                e.preventDefault()
                if (drag !== key(p)) move(pages.findIndex((x) => key(x) === drag), i)
              }}
              onDrop={(e) => { if (drag) { e.preventDefault(); e.stopPropagation() } }}
              onDragEnd={() => setDrag(null)}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
                e.preventDefault()
                move(i, i + (e.key === 'ArrowLeft' ? -1 : 1))
              }}>
              <span className="tag">{letter(f)}</span>
              <b>{p.page + 1}</b>
              <small>position {i + 1}</small>
              <span className="acts">
                <button className="icon-btn" title="Move earlier" aria-label={`Move ${name} earlier`} disabled={!i} onClick={() => move(i, i - 1)}><ChevronLeft size={15} /></button>
                <button className="icon-btn" title="Leave out" aria-label={`Leave out ${name}`} onClick={() => onChange(pages.filter((_, n) => n !== i))}><X size={14} /></button>
                <button className="icon-btn" title="Move later" aria-label={`Move ${name} later`} disabled={i === pages.length - 1} onClick={() => move(i, i + 1)}><ChevronRight size={15} /></button>
              </span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
