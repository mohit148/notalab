import type { DragEvent } from 'react'

export const DOC = 'application/x-doc'
export const FOLDER = 'application/x-folder'
export const BLOCK = 'application/x-opennote'

export const drag = (type: string, id: string) => ({
  draggable: true,
  onDragStart: (e: DragEvent) => { e.stopPropagation(); e.dataTransfer.setData(type, id); e.dataTransfer.effectAllowed = 'all' },
})

/** Props for something that accepts dragged documents, folders or files; highlights while hovered. */
export function drop(handlers: Record<string, (id: string) => unknown>, files?: (list: File[]) => unknown) {
  const accepts = (e: DragEvent) => e.dataTransfer.types.some((t) => t in handlers || (t === 'Files' && files))
  const mark = (e: DragEvent, on: boolean) => (e.currentTarget as HTMLElement).classList.toggle('drop-over', on)
  return {
    onDragOver: (e: DragEvent) => { if (accepts(e)) { e.preventDefault(); e.stopPropagation(); mark(e, true) } },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) mark(e, false) },
    onDrop: (e: DragEvent) => {
      if (!accepts(e)) return
      e.preventDefault()
      e.stopPropagation()
      mark(e, false)
      if (files && e.dataTransfer.files.length) return void files([...e.dataTransfer.files])
      for (const [type, run] of Object.entries(handlers)) {
        const id = e.dataTransfer.getData(type)
        if (id) return void run(id)
      }
    },
  }
}
