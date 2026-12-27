import { useEditorState, type Editor } from '@tiptap/react'
import { Selection } from '@tiptap/pm/state'
import { ChevronLeft, ChevronRight, FilePlus2, Trash2 } from 'lucide-react'
import { paperSizes, paperStyles, type PageSettings } from '../data/db'
import { confirmAction } from '../ui/notify'
import { pageColors } from '../doc/colors'

const swatch = (bg: string) => ({ ['--sw' as string]: bg })
export function PageColorOptions() {
  return (
    <>
      <option value="" style={swatch('#ffffff')}>White</option>
      {Object.entries(pageColors).map(([k, v]) => <option key={k} value={k} style={swatch(v.bg)}>{v.label}</option>)}
    </>
  )
}

/** Positions of the page breaks, which are always top-level blocks. */
function breaksOf(editor: Editor) {
  const at: number[] = []
  editor.state.doc.forEach((node, offset) => { if (node.type.name === 'pageBreak') at.push(offset) })
  return at
}

function Pages({ editor }: { editor: Editor }) {
  const { count, current } = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const at = breaksOf(e)
      return { count: at.length + 1, current: at.filter((p) => p < e.state.selection.from).length }
    },
  })
  const go = (index: number) => {
    const at = breaksOf(editor)
    const { view } = editor
    const start = index ? at[index - 1] + 1 : 0
    // focus first: focusing afterwards can bring the old cursor position back
    view.focus()
    view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(start), 1)))
    const box = view.dom.closest('.scroll')!
    const gap = index ? (view.nodeDOM(at[index - 1]) as HTMLElement) : null
    const pad = parseFloat(getComputedStyle(view.dom.closest('.sheet')!).paddingTop)
    const top = gap ? box.scrollTop + gap.getBoundingClientRect().bottom - box.getBoundingClientRect().top - pad - 8 : 0
    box.scrollTo({ top, behavior: 'smooth' })
  }
  const add = () => {
    const at = breaksOf(editor)[current] ?? editor.state.doc.content.size
    editor.chain().insertContentAt(at, [{ type: 'pageBreak' }, { type: 'paragraph' }]).run()
    // wait for the new sheet to be laid out before scrolling to it
    setTimeout(() => go(current + 1), 80)
  }
  const remove = async () => {
    const at = breaksOf(editor)
    const doc = editor.state.doc
    const from = current ? at[current - 1] : 0
    const to = current ? at[current] ?? doc.content.size : at[0] + 1
    const body = doc.slice(current ? from + 1 : 0, current ? to : at[0]).content
    let filled = false
    body.descendants((n) => { if (n.isText || n.isAtom) filled = true })
    if (filled && !(await confirmAction(`Delete page ${current + 1}?`, 'Everything on this page is removed. Undo brings it back.', 'Delete page', true))) return
    editor.view.dispatch(editor.state.tr.delete(from, to))
    setTimeout(() => go(Math.max(0, current - 1)), 80)
  }
  return (
    <>
      <button className="icon-btn" title="Previous page" aria-label="Previous page" disabled={current === 0} onClick={() => go(current - 1)}><ChevronLeft size={17} /></button>
      <span className="page-count"><span className="word">Page </span>{current + 1} of {count}</span>
      <button className="icon-btn" title="Next page" aria-label="Next page" disabled={current >= count - 1} onClick={() => go(current + 1)}><ChevronRight size={17} /></button>
      <button className="add-page" title="Add a page after this one" aria-label="Add page" onClick={add}><FilePlus2 size={16} /><span>Add page</span></button>
      <button className="icon-btn" title="Delete this page" aria-label="Delete page" disabled={count === 1} onClick={() => void remove()}><Trash2 size={16} /></button>
    </>
  )
}

/** Sits under the editor: moving between pages, and what kind of paper they are. */
export function PageBar({ editor, page, onPage }: { editor?: Editor; page: PageSettings; onPage: (p: PageSettings) => void }) {
  return (
    <div className="bar page-bar">
      {editor && <Pages editor={editor} />}
      <span className="spacer" />
      <select aria-label="Paper size" title="Paper size" value={page.size} onChange={(e) => onPage({ ...page, size: e.target.value as PageSettings['size'] })}>
        {Object.keys(paperSizes).map((k) => <option key={k}>{k}</option>)}
      </select>
      <select aria-label="Paper style" title="Paper style" value={page.style ?? 'plain'} onChange={(e) => onPage({ ...page, style: e.target.value as PageSettings['style'] })}>
        {Object.entries(paperStyles).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <select aria-label="Page color" title="Page color" value={page.color ?? ''} onChange={(e) => onPage({ ...page, color: (e.target.value || undefined) as PageSettings['color'] })}>
        <PageColorOptions />
      </select>
      <select aria-label="Margins" title="Margins" value={page.margin} onChange={(e) => onPage({ ...page, margin: Number(e.target.value) })}>
        {[...new Set([12, 20, 28, page.margin])].sort((a, b) => a - b).map((m) =>
          <option key={m} value={m}>{m === 12 ? 'Narrow' : m === 20 ? 'Normal' : m === 28 ? 'Wide' : `${m} mm`}</option>)}
      </select>
    </div>
  )
}
