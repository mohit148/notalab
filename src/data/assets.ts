import { db } from './db'

const cache = new Map<string, string>()

/** Images are stored as blobs in IndexedDB and referenced as asset:<id>. */
export async function addAsset(file: Blob): Promise<string> {
  if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) throw new Error('Only PNG, JPEG, GIF and WebP images are supported.')
  if (file.size > 5 * 1024 * 1024) throw new Error('Images must be 5 MB or smaller.')
  const id = crypto.randomUUID()
  await db.assets.put({ id, blob: file, name: (file as File).name, uploadedTo: [] })
  return `asset:${id}`
}

/** PDFs are kept as attachments; they are not converted into editable text. */
export async function addPdf(file: File): Promise<{ type: 'attachment'; attrs: { src: string; name: string; size: number } }> {
  if (file.size > 25 * 1024 * 1024) throw new Error('PDF attachments must be 25 MB or smaller.')
  const head = new TextDecoder().decode(await file.slice(0, 1024).arrayBuffer())
  if (!head.includes('%PDF-')) throw new Error(`"${file.name}" is not a valid PDF.`)
  const id = crypto.randomUUID()
  await db.assets.put({ id, blob: new Blob([file], { type: 'application/pdf' }), name: file.name, uploadedTo: [] })
  return { type: 'attachment', attrs: { src: `asset:${id}`, name: file.name, size: file.size } }
}

export async function openAttachment(src: string) {
  const a = await db.assets.get(src.slice(6))
  if (!a) throw new Error('This file is not stored on this device yet. Synchronize and try again.')
  const url = URL.createObjectURL(a.blob)
  const link = Object.assign(document.createElement('a'), { href: url, download: a.name ?? 'attachment.pdf' })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export const formatBytes = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(1)} GB`

export const blobToDataUrl = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(r.result as string)
    r.onerror = () => rej(r.error)
    r.readAsDataURL(b)
  })

/** Data URLs (not object URLs) so the same string works inside the print frame. */
export async function resolveSrc(src: string): Promise<string> {
  if (src.startsWith('asset:')) {
    const hit = cache.get(src)
    if (hit) return hit
    const a = await db.assets.get(src.slice(6))
    if (!a) return ''
    const url = await blobToDataUrl(a.blob)
    cache.set(src, url)
    return url
  }
  return /^(https?:|data:image\/)/i.test(src) ? src : ''
}
