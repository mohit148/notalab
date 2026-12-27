import { useCallback, useEffect, useRef, useState } from 'react'
import { blockAt, findProblems, parseMarkdown, toMarkdown } from '../doc/markdown'
import type { PMNode } from '../doc/types'
import { db, createDoc, type DocRecord, type PageSettings } from '../data/db'
import { Download, PanelRightClose, PanelRightOpen, Star } from 'lucide-react'
import { toggleStar } from './actions'
import { VisualEditor } from './VisualEditor'
import { Preview } from './Preview'
import { PageBar } from './PageBar'
import { findLatexProblems, fromLatexSource, isLatex, keptBlocks, latexBlockAt, toLatexSource, type SourceFormat } from '../formats/source'
import { validateContent } from '../formats/files'

export interface Current { title: string; content: PMNode; page: PageSettings }


/** Owns the in-memory copy of one open document and saves it to IndexedDB. */
export function DocumentView({ doc: latest, showPreview, onPreview, status, onExport, onSaved, onOpen }: {
  doc: DocRecord; showPreview: boolean; onPreview: () => void; status: string; onExport: (c: Current) => void
  onSaved: (state: 'saving' | 'saved' | 'error') => void; onOpen: (id: string) => void
}) {
  // the record as first opened; later database updates must not reset timers or state
  const [doc] = useState(latest)
  const [title, setTitle] = useState(doc.title)
  const [content, setContent] = useState(doc.content)
  const [page, setPage] = useState(doc.page)
  const [mode, setMode] = useState<'visual' | 'source'>(doc.draft === null ? 'visual' : 'source')
  const [source, setSource] = useState(() => doc.draft ?? '')
  const [format, setFormat] = useState<SourceFormat>(() => (doc.draft !== null && isLatex(doc.draft) ? 'latex' : 'markdown'))
  const [problems, setProblems] = useState<string[]>(() => (doc.draft === null ? [] : isLatex(doc.draft) ? findLatexProblems(doc.draft) : findProblems(doc.draft)))
  const [notes, setNotes] = useState<string[]>([])
  const kept = useRef(keptBlocks(doc.content))
  const [cursor, setCursor] = useState<number | null>(null)
  const pending = useRef<Partial<DocRecord>>({})
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const parseTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const rev = useRef(doc.rev)
  const savedContent = useRef(doc.content)
  const target = useRef(doc.id)
  const queue = useRef(Promise.resolve())

  const flush = useCallback(() => {
    clearTimeout(timer.current)
    queue.current = queue.current.then(async () => {
      const patch = pending.current
      if (!Object.keys(patch).length) return
      pending.current = {}
      try {
        await db.transaction('rw', db.docs, async () => {
          const stored = await db.docs.get(target.current)
          if (!stored) return
          const changedElsewhere = stored.stamp !== doc.stamp ||
            (stored.rev !== rev.current && JSON.stringify(stored.content) !== JSON.stringify(savedContent.current))
          if (changedElsewhere && patch.content) {
            // another tab or a sync replaced this document: keep our edits as a copy
            const id = await createDoc({ ...stored, ...patch, id: crypto.randomUUID(), title: `${stored.title} (recovered edits)`, version: 0, conflict: null })
            target.current = id
            rev.current = 1
            onOpen(id)
          } else {
            await db.docs.put({ ...stored, ...patch, rev: stored.rev + 1, dirty: 1, updatedAt: Date.now() })
            rev.current = stored.rev + 1
          }
        })
        if (patch.content) savedContent.current = patch.content
        onSaved('saved')
      } catch (e) {
        console.error(e)
        pending.current = { ...patch, ...pending.current }
        onSaved('error')
      }
    })
  }, [doc, onOpen, onSaved])

  const save = useCallback((patch: Partial<DocRecord>) => {
    Object.assign(pending.current, patch)
    onSaved('saving')
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, 300)
  }, [flush, onSaved])

  const changePage = (p: PageSettings) => { setPage(p); save({ page: p }) }
  const change = useCallback((c: PMNode) => { setContent(c); save({ content: c }) }, [save])

  const titleNow = useRef(title)
  titleNow.current = title
  /** Turns source text into the document. Returns null while the text is unfinished. */
  const applyDraft = useCallback((text: string, as: SourceFormat): PMNode | null => {
    clearTimeout(parseTimer.current)
    const found = as === 'latex' ? findLatexProblems(text) : findProblems(text)
    setProblems(found)
    if (found.length) return null
    let parsed: PMNode
    let named: string | null = null
    try {
      if (as === 'latex') {
        const result = fromLatexSource(text, kept.current)
        parsed = validateContent(result.doc)
        setNotes(result.warnings)
        if (result.title && titleNow.current === 'Untitled') named = result.title.slice(0, 500)
      } else {
        parsed = parseMarkdown(text)
        setNotes([])
      }
    } catch (e) {
      setProblems([e instanceof Error ? e.message : 'This source could not be read.'])
      return null
    }
    keptBlocks(parsed, kept.current)
    setContent(parsed)
    if (named) setTitle(named)
    save({ content: parsed, draft: null, ...(named && { title: named }) })
    return parsed
  }, [save])

  const write = (c: PMNode, as: SourceFormat) => {
    keptBlocks(c, kept.current)
    setSource(as === 'latex' ? toLatexSource(c) : toMarkdown(c))
    setProblems([])
    setNotes([])
    dirtyDraft.current = false
  }

  // a draft is only parsed after the user types, so just looking at the source changes nothing
  const dirtyDraft = useRef(doc.draft !== null)
  const type = (text: string) => {
    dirtyDraft.current = true
    setSource(text)
    save({ draft: text })
    const as = format === 'markdown' && isLatex(text) ? 'latex' : format
    setFormat(as)
    clearTimeout(parseTimer.current)
    parseTimer.current = setTimeout(() => applyDraft(text, as), 500)
  }
  const switchMode = (next: 'visual' | 'source') => {
    if (next === mode) return
    if (next === 'source') write(content, format)
    else if (dirtyDraft.current && !applyDraft(source, format)) return
    setCursor(null)
    setMode(next)
  }
  const switchFormat = (next: SourceFormat) => {
    if (next === format) return
    const current = dirtyDraft.current ? applyDraft(source, format) : content
    if (!current) return
    setFormat(next)
    write(current, next)
    setCursor(null)
  }
  const caret = (el: HTMLTextAreaElement) =>
    setCursor(format === 'latex' ? latexBlockAt(el.value, el.selectionStart, kept.current) : blockAt(el.value, el.selectionStart))

  useEffect(() => {
    const leave = () => flush()
    window.addEventListener('pagehide', leave)
    document.addEventListener('visibilitychange', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      document.removeEventListener('visibilitychange', leave)
      clearTimeout(parseTimer.current)
      flush()
    }
  }, [flush])

  // always at the far right of the window: on the preview's bar, or the editor's when there is no preview
  const actions = (
    <>
      <button className="icon-btn desktop-only" title={showPreview ? 'Hide preview' : 'Show preview'} aria-label="Toggle preview" onClick={onPreview}>
        {showPreview ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}
      </button>
      <button className="primary export" onClick={() => onExport({ title, content, page })}><Download size={15} />Export</button>
    </>
  )

  return (
    <>
      <div className="tabs mobile-tabs" role="tablist">
        <button role="tab" aria-selected={!showPreview} className={!showPreview ? 'active' : ''} onClick={() => showPreview && onPreview()}>Edit</button>
        <button role="tab" aria-selected={showPreview} className={showPreview ? 'active' : ''} onClick={() => !showPreview && onPreview()}>Preview</button>
      </div>
      <main className="editor">
        <div className="bar">
          <input className="title" value={title} maxLength={500} aria-label="Document title"
            onChange={(e) => { setTitle(e.target.value); save({ title: e.target.value }) }} />
          <button className="icon-btn" title={latest.starred ? 'Remove star' : 'Star document'} aria-label="Star document" aria-pressed={latest.starred}
            onClick={() => void toggleStar(latest.id)}><Star size={17} className={latest.starred ? 'starred' : ''} /></button>
          <span className="status" role="status">{status}</span>
          <div className="segmented" role="group" aria-label="Editing mode">
            <button className={mode === 'visual' ? 'active' : ''} onClick={() => switchMode('visual')}>Visual</button>
            <button className={mode === 'source' ? 'active' : ''} title="Ctrl+/" data-source-toggle onClick={() => switchMode('source')}>Source</button>
          </div>
          {!showPreview && actions}
        </div>
        {problems.length > 0 && (
          <div className="banner warn" role="alert">
            {problems.join(' ')} Your text is saved, but the document is not updated until this is fixed.
            <button onClick={() => { setProblems([]); dirtyDraft.current = false; save({ draft: null }); setMode('visual') }}>Discard source changes</button>
          </div>
        )}
        {mode === 'source' && notes.length > 0 && <div className="banner warn" role="status">{notes.join(' ')}</div>}
        {mode === 'visual'
          ? <VisualEditor content={content} page={page} onPage={changePage} onChange={change} onCursor={setCursor} />
          : (
            <>
              <div className="bar sub">
                <div className="segmented" role="group" aria-label="Source format">
                  <button className={format === 'markdown' ? 'active' : ''} onClick={() => switchFormat('markdown')}>Markdown</button>
                  <button className={format === 'latex' ? 'active' : ''} onClick={() => switchFormat('latex')}>LaTeX</button>
                </div>
              </div>
              <textarea className="source" value={source} spellCheck={false} aria-label={format === 'latex' ? 'LaTeX source' : 'Markdown source'}
                onChange={(e) => type(e.target.value)} onSelect={(e) => caret(e.currentTarget)} />
              <PageBar page={page} onPage={changePage} />
            </>
          )}
      </main>
      {showPreview && <Preview title={title} content={content} page={page} cursor={cursor} actions={actions} />}
    </>
  )
}
