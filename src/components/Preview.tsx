import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, Minus, Plus } from 'lucide-react'
import type { PMNode } from '../doc/types'
import { paperSizes, type PageSettings } from '../data/db'
import { Paper } from './Paper'
import { toHtml } from '../editor/render'
import { pagedHtml, writeFrame } from '../editor/print'

type Mode = 'live' | 'pages'

export function Preview({ title, content, page, cursor, actions }: {
  title: string; content: PMNode; page: PageSettings; cursor: number | null; actions?: ReactNode
}) {
  const [mode, setMode] = useState<Mode>('live')
  const [html, setHtml] = useState('')
  const [pages, setPages] = useState('')
  const [count, setCount] = useState(0)
  const [current, setCurrent] = useState(1)
  const [zoom, setZoom] = useState(1)
  const [full, setFull] = useState(false)
  const [room, setRoom] = useState(0)
  const sheet = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const slot = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLIFrameElement | null>(null)

  useEffect(() => {
    let stale = false
    const t = setTimeout(async () => {
      const h = await toHtml(content)
      if (!stale) setHtml(h)
    }, 150)
    return () => { stale = true; clearTimeout(t) }
  }, [content])

  useEffect(() => {
    if (mode !== 'pages') return
    const t = setTimeout(() => { setCount(0); setPages(pagedHtml(title, html, page)) }, 500)
    return () => clearTimeout(t)
  }, [mode, html, title, page])

  // a fresh frame each time, so nothing is left over from the previous pagination
  useEffect(() => {
    if (mode !== 'pages' || !pages) return
    const frame = document.createElement('iframe')
    frame.className = 'pages'
    frame.title = 'Page preview'
    writeFrame(frame, pages)
    frameRef.current = frame
    slot.current!.replaceChildren(frame)
  }, [mode, pages])

  const sheets = () => [...(frameRef.current?.contentDocument?.querySelectorAll<HTMLElement>('.pagedjs_page') ?? [])]
  // the sheet is laid out once at the width of the pane (at most paper width); zoom only scales it
  useEffect(() => {
    const box = scroller.current
    if (!box) return
    const measure = () => { const s = getComputedStyle(box); setRoom(box.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)) }
    const watch = new ResizeObserver(measure)
    watch.observe(box)
    measure()
    return () => watch.disconnect()
  }, [mode])
  const width = room > 0 ? Math.min(room, (paperSizes[page.size][0] * 96) / 25.4) : undefined

  const applyZoom = (z: number) => {
    const d = frameRef.current?.contentDocument
    const first = sheets()[0]
    if (!d || !first) return
    const fit = Math.min(1, (frameRef.current!.clientWidth - 24) / first.offsetWidth)
    ;(frameRef.current!.contentWindow as Window & { userZoom?: number }).userZoom = z
    d.body.style.zoom = String(fit * z)
  }
  useEffect(() => { if (mode === 'pages' && count) applyZoom(zoom) }, [zoom, count, full, mode])

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type !== 'paged' || e.source !== frameRef.current?.contentWindow) return
      setCount(e.data.pages)
      setCurrent(1)
      const w = frameRef.current!.contentWindow!
      w.addEventListener('scroll', () => {
        const i = sheets().findIndex((p) => p.getBoundingClientRect().bottom > w.innerHeight / 3)
        if (i >= 0) setCurrent(i + 1)
      })
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFull(false) }
    window.addEventListener('message', onMessage)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('message', onMessage); window.removeEventListener('keydown', onKey) }
  }, [])

  // mark the block being edited and keep it in view
  useEffect(() => {
    const box = scroller.current
    const el = cursor === null ? null : (sheet.current?.children[cursor] as HTMLElement | undefined)
    if (!box || !el) return
    el.classList.add('at-cursor')
    const r = el.getBoundingClientRect()
    const view = box.getBoundingClientRect()
    if (r.top < view.top + 8 || r.bottom > view.bottom - 8)
      box.scrollTo({ top: box.scrollTop + r.top - view.top - view.height / 3, behavior: 'smooth' })
    return () => el.classList.remove('at-cursor')
  }, [cursor, html, mode])

  const go = (n: number) => {
    const target = sheets()[n - 1]
    if (target) { target.scrollIntoView({ block: 'start' }); setCurrent(n) }
  }
  const tab = (m: Mode, label: string) => (
    <button role="tab" aria-selected={mode === m} className={mode === m ? 'active' : ''} onClick={() => { setMode(m); if (m === 'pages') setCount(0) }}>{label}</button>
  )

  return (
    <section className={`preview${full ? ' full' : ''}`} aria-label="Preview">
      <header className="bar">
        <div className="tabs" role="tablist">{tab('live', 'Preview')}{tab('pages', 'PDF pages')}</div>
        <span className="spacer" />
        {mode === 'pages' && (
          <>
            <button className="icon-btn" title="Previous page" aria-label="Previous page" disabled={current <= 1} onClick={() => go(current - 1)}><ChevronLeft size={16} /></button>
            <span className="page-count">{count ? `${current} / ${count}` : '…'}</span>
            <button className="icon-btn" title="Next page" aria-label="Next page" disabled={current >= count} onClick={() => go(current + 1)}><ChevronRight size={16} /></button>
          </>
        )}
        <button className="icon-btn" title={full ? 'Exit fullscreen' : 'Fullscreen preview'} aria-label={full ? 'Exit fullscreen' : 'Fullscreen preview'}
          onClick={() => setFull(!full)}>{full ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
        {!full && actions}
      </header>
      <div className="bar sub">
        <span className="spacer" />
        <button className="icon-btn" title="Zoom out" aria-label="Zoom out" disabled={zoom <= 0.5} onClick={() => setZoom(Math.round((zoom - 0.1) * 10) / 10)}><Minus size={15} /></button>
        <button className="zoom" title="Reset to fit" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
        <button className="icon-btn" title="Zoom in" aria-label="Zoom in" disabled={zoom >= 2} onClick={() => setZoom(Math.round((zoom + 0.1) * 10) / 10)}><Plus size={15} /></button>
      </div>
      {mode === 'live' && <div className="scroll" ref={scroller}><Paper ref={sheet} page={page} zoom={zoom} fixed={width} className="prose" dangerouslySetInnerHTML={{ __html: html }} /></div>}
      {mode === 'pages' && <div className="pages-slot" ref={slot} />}
    </section>
  )
}
