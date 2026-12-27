import { useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { CellSelection, selectedRect } from '@tiptap/pm/tables'

type At = [row: number, col: number]

/** Selects the block of table cells between two grid positions, live in the document. */
function selectCells(editor: Editor, from: At, to: At) {
  const { map, tableStart } = selectedRect(editor.state)
  const $cell = ([r, c]: At) => editor.state.doc.resolve(tableStart + map.map[r * map.width + c])
  editor.view.dispatch(editor.state.tr.setSelection(new CellSelection($cell(from), $cell(to))))
}

/** A small copy of the table: the selection follows the pointer, like the insert-table grid. */
export function CellPicker({ editor, done }: { editor: Editor; done: () => void }) {
  const [{ width, height }] = useState(() => selectedRect(editor.state).map)
  const [range, setRange] = useState<[At, At] | null>(null)
  const anchor = useRef<At | null>(null)
  const dragged = useRef(false)
  const pick = (from: At, to: At) => { setRange([from, to]); selectCells(editor, from, to) }
  const finish = () => { done(); editor.view.focus() }
  // bring the table into view, so the selection can be watched as it changes
  useEffect(() => {
    const table = editor.view.nodeDOM(selectedRect(editor.state).tableStart - 1)
    if (table instanceof HTMLElement) table.scrollIntoView({ block: 'nearest' })
  }, [editor])
  const inside = (r: number, c: number) => !!range &&
    r >= Math.min(range[0][0], range[1][0]) && r <= Math.max(range[0][0], range[1][0]) &&
    c >= Math.min(range[0][1], range[1][1]) && c <= Math.max(range[0][1], range[1][1])

  return (
    <div className="cell-picker table-picker">
      <div className="grid" style={{ gridTemplateColumns: `repeat(${width}, 24px)` }}
        // found by position, because a finger drag does not send enter events to other cells
        onPointerMove={(e) => {
          const hit = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-r]')
          if (!hit || !e.currentTarget.contains(hit)) return
          const at: At = [Number(hit.dataset.r), Number(hit.dataset.c)]
          const down = e.buttons === 1 ? anchor.current : null
          if (down && (down[0] !== at[0] || down[1] !== at[1])) dragged.current = true
          pick(down && dragged.current ? down : [0, 0], at)
        }}
        onPointerUp={() => { if (dragged.current) finish() }}>
        {Array.from({ length: width * height }, (_, i) => {
          const r = Math.floor(i / width)
          const c = i % width
          return <button type="button" key={i} data-r={r} data-c={c} className={inside(r, c) ? 'on' : ''}
            aria-label={`Select to row ${r + 1}, column ${c + 1}`}
            onPointerDown={() => { anchor.current = [r, c]; dragged.current = false }}
            onFocus={() => { if (!anchor.current) pick([0, 0], [r, c]) }}
            onClick={() => { if (!dragged.current) { pick([0, 0], [r, c]); finish() } }} />
        })}
      </div>
      <p>{range ? `${Math.abs(range[0][0] - range[1][0]) + 1} rows × ${Math.abs(range[0][1] - range[1][1]) + 1} columns` : 'Move over the grid, or drag a block'}</p>
    </div>
  )
}
