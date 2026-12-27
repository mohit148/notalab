/** PDF merging, entirely in the browser with pdf-lib. */
import { PDFDocument, StandardFonts, degrees, rgb, type PDFPage } from 'pdf-lib'

export interface MergeSettings {
  size: 'original' | 'A4' | 'Letter'
  orientation: 'auto' | 'portrait' | 'landscape'
  numbers: boolean
}
const SIZES = { A4: [595.28, 841.89], Letter: [612, 792] } as const

export async function countPages(bytes: ArrayBuffer | Uint8Array, name: string): Promise<number> {
  try {
    const doc = await PDFDocument.load(bytes)
    const n = doc.getPageCount()
    if (!n) throw new Error('empty')
    return n
  } catch (e) {
    throw new Error(/encrypt/i.test((e as Error).message)
      ? `"${name}" is password protected. Remove the password first.`
      : `"${name}" is damaged or is not a PDF.`)
  }
}

/** One page of the result: which input file, and which of its pages (both from 0). */
export interface PageRef { file: number; page: number }

const rotationOf = (p: PDFPage) => ((p.getRotation().angle % 360) + 360) % 360

/** Place a number at the bottom centre of the page as it is displayed, whatever its rotation. */
function numberPosition(page: PDFPage, textWidth: number) {
  const box = page.getCropBox()
  const r = rotationOf(page)
  const along = (length: number) => (length - textWidth) / 2
  if (r === 90) return { x: box.x + box.width - 20, y: box.y + along(box.height), rotate: degrees(90) }
  if (r === 180) return { x: box.x + box.width - along(box.width), y: box.y + box.height - 20, rotate: degrees(180) }
  if (r === 270) return { x: box.x + 20, y: box.y + box.height - along(box.height), rotate: degrees(270) }
  return { x: box.x + along(box.width), y: box.y + 20, rotate: degrees(0) }
}

export async function mergePdfs(
  files: { name: string; bytes: ArrayBuffer | Uint8Array }[],
  settings: MergeSettings,
  onProgress: (done: number) => void = () => {},
  order?: PageRef[],
): Promise<Uint8Array> {
  if (!files.length) throw new Error('Add at least one PDF.')
  if (order && !order.length) throw new Error('Keep at least one page.')
  const out = await PDFDocument.create()
  // made per file, in one go (so fonts and images are not copied once per page), then added in the chosen order
  const made: Map<number, () => void>[] = []
  for (const [index, file] of files.entries()) {
    await countPages(file.bytes, file.name)
    const source = await PDFDocument.load(file.bytes)
    const wanted = order ? order.filter((r) => r.file === index).map((r) => r.page) : source.getPageIndices()
    const add = new Map<number, () => void>()
    if (settings.size === 'original') {
      // copied pages keep their links, annotations and rotation
      const copies = await out.copyPages(source, wanted)
      wanted.forEach((n, i) => add.set(n, () => out.addPage(copies[i])))
    } else {
      const pages = wanted.map((n) => source.getPage(n))
      const full = pages.filter((p) => p.node.Contents())
      const embedded = await out.embedPages(full, full.map((p) => { const b = p.getCropBox(); return { left: b.x, bottom: b.y, right: b.x + b.width, top: b.y + b.height } }))
      wanted.forEach((n, i) => add.set(n, () => {
        const page = pages[i]
        const box = page.getCropBox()
        const r = rotationOf(page)
        const turned = r % 180 !== 0
        const w = turned ? box.height : box.width
        const h = turned ? box.width : box.height
        const landscape = settings.orientation === 'auto' ? w > h : settings.orientation === 'landscape'
        const [short, long] = SIZES[settings.size as keyof typeof SIZES]
        const [pw, ph] = landscape ? [long, short] : [short, long]
        const target = out.addPage([pw, ph])
        const content = embedded[full.indexOf(page)]
        if (!content) return // blank page
        const scale = Math.min(pw / w, ph / h)
        const [dw, dh] = [w * scale, h * scale]
        const [x, y] = [(pw - dw) / 2, (ph - dh) / 2]
        // /Rotate turns clockwise; drawing rotation is counter-clockwise around (x, y)
        const at = r === 90 ? { x, y: y + dh } : r === 180 ? { x: x + dw, y: y + dh } : r === 270 ? { x: x + dw, y } : { x, y }
        target.drawPage(content, { ...at, xScale: scale, yScale: scale, rotate: degrees(-r) })
      }))
    }
    made.push(add)
    onProgress(index + 1)
  }
  if (order) order.forEach((r) => made[r.file].get(r.page)!())
  else made.forEach((add) => add.forEach((run) => run()))
  if (settings.numbers) {
    const font = await out.embedFont(StandardFonts.Helvetica)
    out.getPages().forEach((page, i) => {
      const label = String(i + 1)
      page.drawText(label, { ...numberPosition(page, font.widthOfTextAtSize(label, 10)), size: 10, font, color: rgb(0.2, 0.2, 0.2) })
    })
  }
  return out.save()
}
