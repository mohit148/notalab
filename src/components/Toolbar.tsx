import { useRef, useState, type ReactNode } from 'react'
import type { Editor } from '@tiptap/react'
import { useEditorState } from '@tiptap/react'
import { selectedRect } from '@tiptap/pm/tables'
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Code, FileText, Image, Italic, Link, List,
  ListOrdered, Minus, Quote, Redo2, Sigma, SquareCode, Strikethrough, Table, Underline, Undo2,
} from 'lucide-react'
import { requestEquation } from '../editor/bridge'
import { Menu } from '../ui/Menu'
import { BLOCK } from '../ui/dnd'
import { promptText } from '../ui/notify'
import { insertFiles } from './VisualEditor'

export function insertEquation(editor: Editor, block: boolean) {
  requestEquation({
    latex: '', block,
    apply: (latex) => editor.chain().focus().insertContent({ type: block ? 'blockMath' : 'inlineMath', attrs: { latex } }).run(),
  })
}

export async function editLink(editor: Editor) {
  const current = editor.getAttributes('link').href ?? ''
  const href = await promptText('Link address (empty removes it)', current || 'https://')
  if (href === null) return
  if (!href.trim()) editor.chain().focus().extendMarkRange('link').unsetLink().run()
  else if (editor.state.selection.empty && !current)
    editor.chain().focus().insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run()
  else editor.chain().focus().extendMarkRange('link').setLink({ href }).run()
}

/** Toolbar items that can also be dragged onto the page. */
export function dropBlock(editor: Editor, kind: string, at: number): boolean {
  const insert = (node: object) => { editor.chain().focus().insertContentAt(at, node).run(); return true }
  if (kind === 'equation') {
    requestEquation({ latex: '', block: true, apply: (latex) => insert({ type: 'blockMath', attrs: { latex } }) })
    return true
  }
  if (kind === 'table') return editor.chain().focus().setTextSelection(at).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
  if (kind === 'code') return insert({ type: 'codeBlock' })
  if (kind === 'rule') return insert({ type: 'horizontalRule' })
  if (kind === 'quote') return insert({ type: 'blockquote', content: [{ type: 'paragraph' }] })
  if (kind === 'bullet' || kind === 'ordered')
    return insert({ type: `${kind}List`, content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] })
  return false
}

/** Markdown tables align by column, so alignment applies to the whole column. */
function alignColumn(editor: Editor, align: string | null) {
  const rect = selectedRect(editor.state)
  const tr = editor.state.tr
  for (let row = 0; row < rect.map.height; row++) {
    for (let col = rect.left; col < rect.right; col++) {
      const pos = rect.tableStart + rect.map.map[row * rect.map.width + col]
      const paragraph = tr.doc.nodeAt(pos + 1)
      if (paragraph) tr.setNodeMarkup(pos + 1, undefined, { ...paragraph.attrs, textAlign: align })
    }
  }
  editor.view.dispatch(tr)
  editor.view.focus()
}

export function Toolbar({ editor }: { editor: Editor }) {
  const [grid, setGrid] = useState({ r: 3, c: 3 })
  const file = useRef<HTMLInputElement>(null)
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'),
      strike: e.isActive('strike'), code: e.isActive('code'), link: e.isActive('link'),
      bullet: e.isActive('bulletList'), ordered: e.isActive('orderedList'), quote: e.isActive('blockquote'),
      level: e.isActive('heading') ? Number(e.getAttributes('heading').level) : 0,
      table: e.isActive('table'), image: e.isActive('image') ? e.getAttributes('image') : null,
      undo: e.can().undo(), redo: e.can().redo(),
    }),
  })
  const run = () => editor.chain().focus()
  const btn = (label: ReactNode, title: string, action: () => void, active = false, disabled = false, block?: string) => (
    <button type="button" title={title} aria-label={title} aria-pressed={active} disabled={disabled} className={`tool${active ? ' active' : ''}`}
      // a draggable button must not cancel mousedown, or the drag never starts
      onMouseDown={block ? undefined : (e) => e.preventDefault()} draggable={!!block}
      onDragStart={block ? (e) => e.dataTransfer.setData(BLOCK, block) : undefined} onClick={action}>{label}</button>
  )
  const setImage = (attrs: Record<string, unknown>) => editor.chain().updateAttributes('image', attrs).run()
  const askImage = async (key: 'caption' | 'alt' | 'width', title: string) => {
    const v = await promptText(title, String(s.image?.[key] ?? ''))
    if (v === null) return
    setImage({ [key]: key === 'width' ? (Number(v) > 0 ? Math.round(Number(v)) : null) : v || null })
  }
  const tableMenu = (close: () => void) => {
    const insert = (rows: number, cols: number) => { close(); run().insertTable({ rows, cols, withHeaderRow: true }).run() }
    return (
      <div className="table-picker">
        <div className="grid">
          {Array.from({ length: 64 }, (_, i) => {
            const r = Math.floor(i / 8) + 1
            const c = (i % 8) + 1
            return <button type="button" key={i} aria-label={`${r} rows by ${c} columns`} className={r <= grid.r && c <= grid.c ? 'on' : ''}
              onMouseEnter={() => setGrid({ r, c })} onFocus={() => setGrid({ r, c })} onClick={() => insert(r, c)} />
          })}
        </div>
        <p>{grid.r} rows × {grid.c} columns</p>
        <form onSubmit={(e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          insert(Number(f.get('r')), Number(f.get('c')))
        }}>
          <input name="r" type="number" min={1} max={100} defaultValue={3} aria-label="Rows" /> ×
          <input name="c" type="number" min={1} max={20} defaultValue={3} aria-label="Columns" />
          <button type="submit">Insert</button>
        </form>
      </div>
    )
  }

  return (
    <div className="toolbar" role="toolbar" aria-label="Formatting">
      {btn(<Undo2 size={16} />, 'Undo (Ctrl+Z)', () => run().undo().run(), false, !s.undo)}
      {btn(<Redo2 size={16} />, 'Redo (Ctrl+Shift+Z)', () => run().redo().run(), false, !s.redo)}
      <span className="sep" />
      <input ref={file} type="file" accept="image/png,image/jpeg,image/gif,image/webp,application/pdf" hidden multiple
        onChange={(e) => { void insertFiles(editor, [...(e.target.files ?? [])]); e.target.value = '' }} />
      <select aria-label="Text style" value={s.level}
        onChange={(e) => {
          const level = Number(e.target.value) as 0 | 1 | 2 | 3 | 4
          if (level) run().setHeading({ level }).run()
          else run().setParagraph().run()
        }}>
        <option value={0}>Text</option>
        {[1, 2, 3, 4].map((l) => <option key={l} value={l}>H{l}</option>)}
      </select>
      <span className="sep" />
      {btn(<Bold size={16} />, 'Bold (Ctrl+B)', () => run().toggleBold().run(), s.bold)}
      {btn(<Italic size={16} />, 'Italic (Ctrl+I)', () => run().toggleItalic().run(), s.italic)}
      {btn(<Underline size={16} />, 'Underline (Ctrl+U)', () => run().toggleUnderline().run(), s.underline)}
      {btn(<Strikethrough size={16} />, 'Strikethrough', () => run().toggleStrike().run(), s.strike)}
      {btn(<Link size={16} />, 'Link (Ctrl+K)', () => void editLink(editor), s.link)}
      {btn(<Code size={16} />, 'Inline code', () => run().toggleCode().run(), s.code)}
      <span className="sep" />
      {btn(<Sigma size={16} />, 'Block equation (Ctrl+Shift+E)', () => insertEquation(editor, true), false, false, 'equation')}
      <span draggable onDragStart={(e) => e.dataTransfer.setData(BLOCK, 'table')}><Menu title="Insert table" className="tool" label={<Table size={16} />}>{tableMenu}</Menu></span>
      {btn(<Image size={16} />, 'Insert image or PDF', () => file.current!.click())}
      {btn(<SquareCode size={16} />, 'Code block', () => run().toggleCodeBlock().run(), false, false, 'code')}
      {btn(<Minus size={16} />, 'Divider', () => run().setHorizontalRule().run(), false, false, 'rule')}
      <span className="sep" />
      {btn(<List size={16} />, 'Bulleted list', () => run().toggleBulletList().run(), s.bullet, false, 'bullet')}
      {btn(<ListOrdered size={16} />, 'Numbered list', () => run().toggleOrderedList().run(), s.ordered, false, 'ordered')}
      {btn(<Quote size={16} />, 'Blockquote', () => run().toggleBlockquote().run(), s.quote, false, 'quote')}
      <Menu title="Text alignment" className="tool" label={<AlignLeft size={16} />}>
        {(close) => ([['left', AlignLeft], ['center', AlignCenter], ['right', AlignRight], ['justify', AlignJustify]] as const)
          .filter(([a]) => !s.table || a !== 'justify')
          .map(([a, Icon]) => (
            <button type="button" role="menuitem" key={a} onClick={() => {
              close()
              if (s.table) alignColumn(editor, a === 'left' ? null : a)
              else run().setTextAlign(a).run()
            }}><Icon size={16} />{s.table ? `Align column ${a}` : `Align ${a}`}</button>
          ))}
      </Menu>
      {s.table && (
        <span className="context">
          {btn('+ Row', 'Add row below', () => run().addRowAfter().run())}
          {btn('− Row', 'Delete row', () => run().deleteRow().run())}
          {btn('+ Column', 'Add column right', () => run().addColumnAfter().run())}
          {btn('− Column', 'Delete column', () => run().deleteColumn().run())}
          {btn(<><FileText size={14} />Delete table</>, 'Delete table', () => run().deleteTable().run())}
        </span>
      )}
      {s.image && (
        <span className="context">
          {([['left', AlignLeft], ['center', AlignCenter], ['right', AlignRight]] as const).map(([a, Icon]) =>
            <span key={a}>{btn(<Icon size={16} />, `Image ${a}`, () => setImage({ align: a }), s.image!.align === a)}</span>)}
          {btn('Caption', 'Edit caption', () => void askImage('caption', 'Caption'))}
          {btn('Alt text', 'Edit alternative text', () => void askImage('alt', 'Describe the image'))}
          {btn('Width', 'Set width', () => void askImage('width', 'Width in pixels (empty = original)'))}
        </span>
      )}
    </div>
  )
}
