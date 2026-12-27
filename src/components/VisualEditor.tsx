import { useEffect, useRef, useState } from 'react'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import { NodeSelection } from '@tiptap/pm/state'
import { CopyPlus, GripVertical, Pencil, Trash2 } from 'lucide-react'
import { extensions } from '../editor/extensions'
import { addAsset, addPdf } from '../data/assets'
import type { PMNode } from '../doc/types'
import type { PageSettings } from '../data/db'
import { Paper } from './Paper'
import { PageBar } from './PageBar'
import { ContextBar } from './ContextBar'
import { BLOCK } from '../ui/dnd'
import { toast } from '../ui/notify'
import { Toolbar, dropBlock, editLink, insertEquation } from './Toolbar'

export async function insertFiles(editor: Editor, files: File[], at?: number) {
  for (const file of files) {
    try {
      const node = file.type === 'application/pdf'
        ? await addPdf(file)
        : { type: 'image', attrs: { src: await addAsset(file), alt: file.name } }
      if (at === undefined) editor.chain().focus().insertContent(node).run()
      else editor.chain().focus().insertContentAt(at, node).run()
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
}
const usable = (list: FileList | undefined | null) => [...(list ?? [])].filter((f) => f.type.startsWith('image/') || f.type === 'application/pdf')

export function VisualEditor({ content, page, onPage, onChange, onCursor }: {
  content: PMNode; page: PageSettings; onPage: (p: PageSettings) => void; onChange: (c: PMNode) => void; onCursor: (block: number) => void
}) {
  const ref = useRef<Editor | null>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const [block, setBlock] = useState<{ pos: number; top: number } | null>(null)

  const editor = useEditor({
    extensions,
    content,
    onSelectionUpdate: ({ editor }) => onCursor(editor.state.selection.$from.index(0)),
    onUpdate: ({ editor }) => { setBlock(null); onChange(editor.getJSON() as PMNode) },
    editorProps: {
      attributes: { class: 'prose', 'aria-label': 'Document', spellcheck: 'true' },
      handleKeyDown: (_v, e) => {
        const mod = e.ctrlKey || e.metaKey
        if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); void editLink(ref.current!); return true }
        if (mod && e.shiftKey && e.key.toLowerCase() === 'e') { e.preventDefault(); insertEquation(ref.current!, true); return true }
        return false
      },
      handlePaste: (_v, e) => {
        const files = usable(e.clipboardData?.files)
        if (files.length) void insertFiles(ref.current!, files)
        return files.length > 0
      },
      handleDrop: (view, e) => {
        const at = view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos
        const files = usable(e.dataTransfer?.files)
        if (files.length) { e.preventDefault(); void insertFiles(ref.current!, files, at); return true }
        const kind = e.dataTransfer?.getData(BLOCK)
        if (!kind || at === undefined) return false
        e.preventDefault()
        // between top-level blocks, never inside a paragraph or cell
        const $at = view.state.doc.resolve(at)
        return dropBlock(ref.current!, kind, $at.depth ? $at.after(1) : at)
      },
    },
  })
  useEffect(() => { ref.current = editor }, [editor])

  /** Controls appear beside the top-level block under the pointer (or the tapped one). */
  const track = (y: number, target: EventTarget) => {
    if ((target as HTMLElement).closest('.block-tools')) return
    const root = editor.view.dom
    const base = wrap.current!.getBoundingClientRect()
    let pos = 0
    for (let i = 0; i < editor.state.doc.childCount; i++) {
      const el = root.children[i] as HTMLElement | undefined
      const r = el?.getBoundingClientRect()
      if (r && y >= r.top - 4 && y <= r.bottom + 4) return setBlock({ pos, top: (r.top - base.top) / (Number(wrap.current!.style.zoom) || 1) })
      pos += editor.state.doc.child(i).nodeSize
    }
  }
  const node = block && block.pos < editor.state.doc.content.size ? editor.state.doc.nodeAt(block.pos) : null

  return (
    <>
      <Toolbar editor={editor} />
      <ContextBar editor={editor} />
      <div className="scroll">
        <Paper page={page} ref={wrap} onMouseMove={(e) => track(e.clientY, e.target)} onClick={(e) => track(e.clientY, e.target)} onMouseLeave={() => setBlock(null)}>
          {block && node && node.type.name !== 'pageBreak' && (
            <>
              <div className="block-tools" style={{ top: block.top }}>
              <button className="grip-btn" draggable title="Drag to move block" aria-label="Drag to move block"
                onClick={() => editor.chain().focus().setNodeSelection(block.pos).run()}
                onDragStart={(e) => {
                  const view = editor.view
                  const selection = NodeSelection.create(view.state.doc, block.pos)
                  view.dispatch(view.state.tr.setSelection(selection))
                  view.dragging = { slice: selection.content(), move: true }
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', ' ')
                  const el = view.nodeDOM(block.pos)
                  if (el instanceof HTMLElement) e.dataTransfer.setDragImage(el, 0, 0)
                }}
                onDragEnd={() => { editor.view.dragging = null; setBlock(null) }}><GripVertical size={15} /></button>
                {node.type.name === 'blockMath' && (
                  <button title="Edit equation" aria-label="Edit equation" onClick={() => (editor.view.nodeDOM(block.pos) as HTMLElement).click()}><Pencil size={14} /></button>
                )}
                <button title="Duplicate block" aria-label="Duplicate block"
                  onClick={() => { editor.view.dispatch(editor.state.tr.insert(block.pos + node.nodeSize, node)); setBlock(null) }}><CopyPlus size={14} /></button>
                <button title="Delete block" aria-label="Delete block"
                  onClick={() => { editor.view.dispatch(editor.state.tr.delete(block.pos, block.pos + node.nodeSize)); setBlock(null) }}><Trash2 size={14} /></button>
              </div>
            </>
          )}
          <EditorContent editor={editor} />
        </Paper>
      </div>
      <PageBar editor={editor} page={page} onPage={onPage} />
    </>
  )
}
