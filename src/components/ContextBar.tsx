import type { ReactNode } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import { TextSelection } from '@tiptap/pm/state'
import { CellSelection, selectedRect } from '@tiptap/pm/tables'
import { AlignCenter, AlignLeft, AlignRight, Baseline, Highlighter, PaintBucket, Trash2 } from 'lucide-react'
import { cleanFill, cleanHex, fills, highlightColors, textColors, type Fill } from '../doc/colors'
import { Menu } from '../ui/Menu'
import { promptText } from '../ui/notify'

/** Selects the whole row or column the cursor is in, so it can be seen before it is coloured. */
export function selectLine(editor: Editor, line: 'row' | 'column') {
  const { map, table, tableStart, top, left } = selectedRect(editor.state)
  const $cell = editor.state.doc.resolve(tableStart + map.positionAt(top, left, table))
  const selection = line === 'row' ? CellSelection.rowSelection($cell) : CellSelection.colSelection($cell)
  editor.view.dispatch(editor.state.tr.setSelection(selection))
  editor.view.focus()
}

/** Colours the selected cells, or the one the cursor is in. */
export function fillCells(editor: Editor, fill: Fill | null) {
  const { map, table, tableStart, top, bottom, left, right } = selectedRect(editor.state)
  const tr = editor.state.tr
  for (const pos of map.cellsInRect({ top, bottom, left, right })) {
    const cell = table.nodeAt(pos)!
    tr.setNodeMarkup(tableStart + pos, undefined, { ...cell.attrs, fill })
  }
  editor.view.dispatch(tr)
  editor.view.focus()
}

interface Choice { value: string; label: string; color?: string; fill?: Fill }

function Swatches({ label, choices, value, onPick }: { label: string; choices: Choice[]; value?: string | null; onPick: (v: string | null) => void }) {
  return (
    <div className="swatches">
      <button type="button" role="menuitem" className={`none${value === null ? ' on' : ''}`} title="No color" aria-label={`${label}: no color`} onClick={() => onPick(null)} />
      {choices.map((c) => (
        <button type="button" role="menuitem" key={c.value} data-fill={c.fill} style={c.color ? { background: c.color } : undefined}
          className={value === c.value ? 'on' : ''} title={c.label} aria-label={`${label}: ${c.label}`} onClick={() => onPick(c.value)} />
      ))}
    </div>
  )
}

const fillChoices: Choice[] = (Object.keys(fills) as Fill[]).map((f) => ({ value: f, label: fills[f].label, fill: f }))
const toChoices = (list: readonly (readonly [string, string])[]): Choice[] => list.map(([label, color]) => ({ value: color, label, color }))

/** Tools for the selected text, or the table, code block or image the cursor is in. */
export function ContextBar({ editor }: { editor: Editor }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const { selection } = e.state
      const code = e.isActive('codeBlock')
      return {
        text: !selection.empty && !code && (selection instanceof TextSelection || selection instanceof CellSelection),
        ink: cleanHex(e.getAttributes('textColor').color),
        mark: cleanHex(e.getAttributes('highlight').color),
        table: e.isActive('table') ? { fill: cleanFill(e.getAttributes('tableCell').fill ?? e.getAttributes('tableHeader').fill) } : null,
        code: code ? { fill: cleanFill(e.getAttributes('codeBlock').fill) } : null,
        image: e.isActive('image') ? e.getAttributes('image') : null,
      }
    },
  })
  if (!s.text && !s.table && !s.code && !s.image) return null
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

  const textMenu = (mark: 'textColor' | 'highlight', title: string, icon: ReactNode, current: string | null, list: Choice[]) => (
    <Menu title={title} className="tool" label={<>{icon}{current && <i className="ink" style={{ background: current }} />}</>}>
      {(close) => (
        <div className="swatch-menu">
          <div>
            <p>{title}</p>
            <Swatches label={title} choices={list} value={current} onPick={(v) => {
              close()
              if (v) run().setMark(mark, { color: v }).run()
              else run().unsetMark(mark).run()
            }} />
          </div>
          <label className="picker">
            <input type="color" value={current ?? (mark === 'highlight' ? '#fff1b3' : '#2563eb')}
              // no focus() here: it would close the system colour picker
              onChange={(e) => editor.chain().setMark(mark, { color: e.target.value }).run()} />
            Custom color
          </label>
        </div>
      )}
    </Menu>
  )

  return (
    <div className="context-anchor">
      <div className="context-bar" role="toolbar" aria-label="Selection tools">
        {s.text && (
          <>
            {textMenu('textColor', 'Text color', <Baseline size={16} />, s.ink, toChoices(textColors))}
            {textMenu('highlight', 'Background color', <Highlighter size={16} />, s.mark, toChoices(highlightColors))}
            {(s.table || s.image) && <span className="sep" />}
          </>
        )}
        {s.table && (
          <>
            <span className="label">Select</span>
            {btn('Row', 'Select row', () => selectLine(editor, 'row'))}
            {btn('Column', 'Select column', () => selectLine(editor, 'column'))}
            <Menu title="Cell color" className="tool" label={<><PaintBucket size={15} />Fill</>}>
              {(close) => (
                <div className="swatch-menu">
                  <div><p>Fill selected cells</p><Swatches label="Cells" choices={fillChoices} value={s.table!.fill} onPick={(f) => { close(); fillCells(editor, f as Fill | null) }} /></div>
                </div>
              )}
            </Menu>
            <span className="sep" />
            <span className="label">Row</span>
            {btn('+', 'Add row below', () => run().addRowAfter().run())}
            {btn('−', 'Delete row', () => run().deleteRow().run())}
            <span className="label">Column</span>
            {btn('+', 'Add column right', () => run().addColumnAfter().run())}
            {btn('−', 'Delete column', () => run().deleteColumn().run())}
            {btn(<Trash2 size={15} />, 'Delete table', () => run().deleteTable().run())}
          </>
        )}
        {s.code && !s.table && (
          <Menu title="Code block color" className="tool" label={<><PaintBucket size={15} />Block color</>}>
            {(close) => (
              <div className="swatch-menu">
                <div><p>Code block</p><Swatches label="Code block" choices={fillChoices} value={s.code!.fill} onPick={(f) => { close(); run().updateAttributes('codeBlock', { fill: f }).run() }} /></div>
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
