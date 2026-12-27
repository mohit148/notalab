/** Import and export of whole documents. */
import { strFromU8, strToU8, zipSync, type Zippable } from 'fflate'
import { getSchema } from '@tiptap/core'
import { parseMarkdown, toMarkdown } from '../doc/markdown'
import type { PMNode } from '../doc/types'
import { db, createDoc, type Asset, type DocRecord } from '../data/db'
import { addAsset, addPdf } from '../data/assets'
import { assetIds } from '../data/sync'
import { extensions } from '../editor/extensions'
import { assetFileNames, mapNodes, packOnote, safeUnzip, unpackOnote, withAssetPaths, walk } from './onote'
import { toLatex } from './latexExport'
import { parseLatex } from './latexImport'

export type ExportDoc = Pick<DocRecord, 'id' | 'title' | 'content' | 'page' | 'folderId' | 'starred' | 'trashedAt' | 'createdAt' | 'updatedAt' | 'schemaVersion'>
export const fileName = (title: string) => title.replace(/[^\p{L}\p{M}\p{N} ._-]/gu, '').trim().slice(0, 100) || 'document'

export function download(data: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }))
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

async function assetsOf(content: PMNode): Promise<Asset[]> {
  const out: Asset[] = []
  for (const id of new Set(assetIds(content))) {
    const a = await db.assets.get(id)
    if (!a) throw new Error('An image or attachment is not stored on this device, so the export would be incomplete.')
    out.push(a)
  }
  return out
}

export const exportOnote = async (doc: ExportDoc) =>
  packOnote({ ...doc, deleted: false }, await assetsOf(doc.content))

/** LaTeX cannot include WebP or GIF, so those become PNG. */
async function toPng(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob)
  const canvas = Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height })
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not convert an image.'))), 'image/png'))
}

/** data: images become files, so exported sources stay readable and compile. */
async function externalize(content: PMNode, assets: Asset[]): Promise<PMNode> {
  const map = new Map<string, string>()
  const found: string[] = []
  walk(content, (n) => { if (n.type === 'image' && n.attrs!.src.startsWith('data:image/')) found.push(n.attrs!.src) })
  for (const src of found) {
    try {
      const id = `inline-${map.size + 1}`
      assets.push({ id, blob: await (await fetch(src)).blob(), uploadedTo: [] })
      map.set(src, `asset:${id}`)
    } catch { /* leave it inline */ }
  }
  return mapNodes(content, (n) => (map.has(n.attrs?.src) ? { ...n, attrs: { ...n.attrs, src: map.get(n.attrs!.src) } } : n))
}

/** kind 'source': Markdown + LaTeX + assets. kind 'latex': a standalone LaTeX project. */
export async function exportZip(doc: ExportDoc, kind: 'source' | 'latex'): Promise<Uint8Array> {
  const assets = [...(await assetsOf(doc.content))]
  const content = await externalize(doc.content, assets)
  if (kind === 'latex') {
    for (let i = 0; i < assets.length; i++)
      if (/gif|webp/.test(assets[i].blob.type)) assets[i] = { ...assets[i], blob: await toPng(assets[i].blob) }
  }
  const paths = assetFileNames(assets)
  const linked = withAssetPaths(content, paths)
  const files: Zippable = { 'main.tex': strToU8(toLatex(linked, doc.title, doc.page)) }
  if (kind === 'source') files['content.md'] = strToU8(toMarkdown(linked))
  else files['README.txt'] = strToU8('Compile main.tex with pdfLaTeX, XeLaTeX or LuaLaTeX.\nImages are in assets/. On Overleaf, upload this ZIP as a new project.\n')
  for (const a of assets) files[paths.get(a.id)!] = [new Uint8Array(await a.blob.arrayBuffer()), { level: 0 }]
  return zipSync(files)
}

/** Content from files is untrusted: it must fit the editor's schema and use safe links. */
export function validateContent(content: PMNode): PMNode {
  const clean = mapNodes(content, (n) =>
    n.marks ? { ...n, marks: n.marks.filter((m) => m.type !== 'link' || /^(https?:|mailto:|#|[^:]*$)/i.test(m.attrs?.href ?? '')) } : n)
  try {
    getSchema(extensions).nodeFromJSON(clean).check()
  } catch {
    throw new Error('The document inside this file is damaged or not supported.')
  }
  return clean
}

export interface Imported { id: string; warnings: string[] }
export const ACCEPT = '.nnote,.onote,.md,.markdown,.txt,.tex,.pdf,.zip'
const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf' }

/** Turn relative paths inside an imported project into stored assets. */
async function adoptFiles(content: PMNode, files: Record<string, Uint8Array>, warnings: string[]): Promise<PMNode> {
  const map = new Map<string, string>()
  const wanted: string[] = []
  walk(content, (n) => {
    if ((n.type === 'image' || n.type === 'attachment') && !/^(https?:|data:|asset:)/.test(n.attrs!.src)) wanted.push(n.attrs!.src)
  })
  for (const src of new Set(wanted)) {
    const path = src.replace(/^\.\//, '')
    const hit = [path, `${path}.png`, `${path}.jpg`, `${path}.pdf`].find((p) => files[p])
    const type = hit && IMAGE_TYPES[hit.split('.').pop()!.toLowerCase()]
    try {
      if (!hit || !type) throw new Error('missing')
      const file = new File([files[hit] as BlobPart], hit.split('/').pop()!, { type })
      map.set(src, type === 'application/pdf' ? (await addPdf(file)).attrs.src : await addAsset(file))
    } catch {
      warnings.push(`"${src}" was not found or is not a supported image; the reference was kept.`)
    }
  }
  return mapNodes(content, (n) => (map.has(n.attrs?.src) ? { ...n, attrs: { ...n.attrs, src: map.get(n.attrs!.src) } } : n))
}

/** Markdown has no attachment node of its own, so exported LaTeX/Markdown keep the name and path. */
export async function importFile(file: File, folderId: string | null = null): Promise<Imported> {
  if (file.size > 100 * 1024 * 1024) throw new Error(`"${file.name}" is larger than 100 MB.`)
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  const title = file.name.replace(/\.[^.]+$/, '') || 'Untitled'
  const warnings: string[] = []

  if (ext === 'pdf') {
    const node = await addPdf(file)
    const id = await createDoc({ title, folderId, content: { type: 'doc', content: [node, { type: 'paragraph' }] } })
    return { id, warnings: ['The PDF is attached as a reference. Its text is not converted into an editable document.'] }
  }

  // .onote is what earlier versions exported
  if (ext === 'nnote' || ext === 'onote') {
    const pack = unpackOnote(new Uint8Array(await file.arrayBuffer()))
    const rename = new Map<string, string>()
    for (const a of pack.assets) {
      const existing = await db.assets.get(a.id)
      const target = existing ? crypto.randomUUID() : a.id
      if (existing) rename.set(`asset:${a.id}`, `asset:${target}`)
      await db.assets.put({ id: target, blob: a.blob, name: a.name, uploadedTo: [] })
    }
    const content = validateContent(mapNodes(pack.doc.content, (n) =>
      rename.has(n.attrs?.src) ? { ...n, attrs: { ...n.attrs, src: rename.get(n.attrs!.src) } } : n))
    // importing never replaces a document that already exists here
    const taken = !/^[0-9a-f-]{36}$/i.test(pack.id) || (await db.docs.get(pack.id))
    const id = await createDoc({ ...pack.doc, content, folderId, trashedAt: null, ...(taken ? {} : { id: pack.id }) })
    return { id, warnings }
  }

  let files: Record<string, Uint8Array> = {}
  let kind = ext
  let text = ''
  if (ext === 'zip') {
    files = safeUnzip(new Uint8Array(await file.arrayBuffer()))
    const names = Object.keys(files)
    const main = ['content.md', 'main.tex'].find((n) => files[n]) ?? names.find((n) => /^[^/]+\.(md|tex)$/i.test(n))
    if (!main) throw new Error('This ZIP has no Markdown or LaTeX file at its top level.')
    kind = main.split('.').pop()!.toLowerCase()
    text = strFromU8(files[main])
  } else if (['md', 'markdown', 'txt', 'tex'].includes(ext)) {
    text = await file.text()
  } else {
    throw new Error(`"${file.name}" is not a supported file type.`)
  }
  if (text.includes('\u0000')) throw new Error(`"${file.name}" is not a text file.`)

  let content: PMNode
  let docTitle = title
  if (kind === 'tex') {
    const r = parseLatex(text)
    content = r.doc
    docTitle = r.title?.trim() || title
    warnings.push(...r.warnings)
  } else {
    content = parseMarkdown(text)
  }
  content = validateContent(await adoptFiles(content, files, warnings))
  return { id: await createDoc({ title: docTitle.slice(0, 500), folderId, content }), warnings }
}
