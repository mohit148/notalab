/** Pictures of PDF pages, drawn on this device with pdf.js. Nothing is uploaded. */
import { GlobalWorkerOptions, getDocument, type PDFDocumentLoadingTask, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = workerUrl

interface Open { task?: PDFDocumentLoadingTask; doc: Promise<PDFDocumentProxy>; pictures: Map<string, Promise<string>>; queue: Promise<unknown>; closed: boolean }
const open = new Map<File, Open>()

function openFile(file: File): Open {
  const known = open.get(file)
  if (known) return known
  const o = { pictures: new Map(), queue: Promise.resolve(), closed: false } as unknown as Open
  o.doc = file.arrayBuffer().then((buffer) => {
    if (o.closed) throw new Error('closed')
    o.task = getDocument({ data: new Uint8Array(buffer), wasmUrl: `${import.meta.env.BASE_URL}pdf-wasm/` })
    return o.task.promise
  })
  o.doc.catch(() => {})
  open.set(file, o)
  return o
}

/** An image URL of one page (from 0), about `width` pixels wide. Kept until the file is released. */
export function pagePicture(file: File, page: number, width: number): Promise<string> {
  const o = openFile(file)
  const key = `${page}:${width}`
  let picture = o.pictures.get(key)
  if (!picture) {
    // one page at a time for each file, so a long file does not freeze the screen
    picture = o.queue.then(async () => {
      const doc = await o.doc
      if (o.closed) throw new Error('closed')
      const p = await doc.getPage(page + 1)
      const viewport = p.getViewport({ scale: width / p.getViewport({ scale: 1 }).width })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      await p.render({ canvas, viewport }).promise
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.9))
      canvas.width = 0
      if (!blob || o.closed) throw new Error('not drawn')
      return URL.createObjectURL(blob)
    })
    o.queue = picture.catch(() => {})
    o.pictures.set(key, picture)
  }
  return picture
}

export function releaseFile(file: File) {
  const o = open.get(file)
  if (!o) return
  open.delete(file)
  o.closed = true
  o.pictures.forEach((p) => void p.then(URL.revokeObjectURL, () => {}))
  void o.task?.destroy()
}
