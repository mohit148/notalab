import type { ReactNode } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import { selectedRect } from '@tiptap/pm/tables'
import { AlignCenter, AlignLeft, AlignRight, PaintBucket, Trash2 } from 'lucide-react'
import { cleanFill, fills, type Fill } from '../doc/colors'
import { Menu } from '../ui/Menu'
import { promptText } from '../ui/notify'

type Scope = 'cells' | 'row' | 'column'

/** Colours the selected cells, or the whole rows or columns they are in. */
export function fillCells(editor: Editor, scope: Scope, fill: Fill | null) {
  const rect = selectedRect(editor.state)
  const { map, tableStart } = rect
  const tr = editor.state.tr
  const seen = new Set<number>()
  for (let row = scope === 'column' ? 0 : rect.top; row < (scope === 'column' ? map.height : rect.bottom); row++) {
    for (let col = scope === 'row' ? 0 : rect.left; col < (scope === 'row' ? map.width : rect.right); col++) {
      const pos = tableStart + map.map[row * map.width + col]
      const cell = tr.doc.nodeAt(pos)
      if (cell && !seen.has(pos)) { seen.add(pos); tr.setNodeMarkup(pos, undefined, { ...cell.attrs, fill }) }
    }
  }
  editor.view.dispatch(tr)
  editor.view.focus()
}

function Swatches({ label, value, onPick }: { label: string; value?: Fill | null; onPick: (f: Fill | null) => void }) {
  return (
    <div className="swatches">
      <button type="button" role="menuitem" className={`none${value === null ? ' on' : ''}`} title="No color" aria-label={`${label}: no color`} onClick={() => onPick(null)} />
      {(Object.keys(fills) as Fill[]).map((f) => (
        <button type="button" role="menuitem" key={f} data-fill={f} className={value === f ? 'on' : ''} title={fills[f].label}
          aria-label={`${label}: ${fills[f].label}`} onClick={() => onPick(f)} />
      ))}
    </div>
  )
}

/** Tools for the table, code block or image the cursor is in. */
export function ContextBar({ editor }: { editor: Editor }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      table: e.isActive('table'),
      code: e.isActive('codeBlock') ? { fill: cleanFill(e.getAttributes('codeBlock').fill) } : null,
      image: e.isActive('image') ? e.getAttributes('image') : null,
    }),
  })
  if (!s.table && !s.code && !s.image) return null
  const run = () => editor.chain().focus()
  const btn = (label: ReactNode, title: string, action: () => void, active = false) => (
    <button type="button" className={`tool${active ? ' active' : ''}`} title={title} aria-label={title}
      onMouseDown={(e) => e.preventDefault()} onClick={action}>{label}</button>
  )
  const setImage = (attrs: Record<string, unknown>) => editor.chain().updateAttributes('image', attrs).run()
  const askImage = async (key: 'caption' | 'alt' | 'width', title: string) => {
    const v = await promptText(title, String(s.image?.[key] ?? ''))
    if (v === null) return
    setImage({ [key]: key === 'width' ? (Number(v) > 0 ? Math.round(Number(v)) : null) : v || null })
  }
  const paint = <><PaintBucket size={15} />{s.table ? 'Color' : 'Block color'}</>

  return (
    <div className="context-anchor">
      <div className="context-bar" role="toolbar" aria-label={s.table ? 'Table' : s.code ? 'Code block' : 'Image'}>
        {s.table && (
          <>
            <span className="label">Row</span>
            {btn('+', 'Add row below', () => run().addRowAfter().run())}
            {btn('−', 'Delete row', () => run().deleteRow().run())}
            <span className="sep" />
            <span className="label">Column</span>
            {btn('+', 'Add column right', () => run().addColumnAfter().run())}
            {btn('−', 'Delete column', () => run().deleteColumn().run())}
            <span className="sep" />
            <Menu title="Table colors" className="tool" label={paint}>
              {(close) => (
                <div className="swatch-menu">
                  {([['cells', 'Selected cells'], ['row', 'Whole row'], ['column', 'Whole column']] as const).map(([scope, label]) => (
                    <div key={scope}><p>{label}</p><Swatches label={label} onPick={(f) => { close(); fillCells(editor, scope, f) }} /></div>
                  ))}
                </div>
              )}
            </Menu>
            {btn(<Trash2 size={15} />, 'Delete table', () => run().deleteTable().run())}
          </>
        )}
        {s.code && !s.table && (
          <Menu title="Code block color" className="tool" label={paint}>
            {(close) => (
              <div className="swatch-menu">
                <div><p>Code block</p><Swatches label="Code block" value={s.code!.fill} onPick={(f) => { close(); run().updateAttributes('codeBlock', { fill: f }).run() }} /></div>
              </div>
            )}
          </Menu>
        )}
        {s.image && (
          <>
            {([['left', AlignLeft], ['center', AlignCenter], ['right', AlignRight]] as const).map(([a, Icon]) =>
              <span key={a}>{btn(<Icon size={16} />, `Image ${a}`, () => setImage({ align: a }), s.image!.align === a)}</span>)}
            {btn('Caption', 'Edit caption', () => void askImage('caption', 'Caption'))}
            {btn('Alt text', 'Edit alternative text', () => void askImage('alt', 'Describe the image'))}
            {btn('Width', 'Set width', () => void askImage('width', 'Width in pixels (empty = original)'))}
          </>
        )}
      </div>
    </div>
  )
}
