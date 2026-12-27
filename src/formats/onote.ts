/**
 * The notalab. package (a ZIP, saved as .nnote). See docs/onote-format.md.
 *   manifest.json  document.json  content.md  equations.tex  assets/*
 */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { toMarkdown } from '../doc/markdown'
import { SCHEMA_VERSION, type PMNode } from '../doc/types'
import { cleanPage, type Asset, type DocData, type PageSettings } from '../data/db'

export const FORMAT_VERSION = 1
const MAX_UNPACKED = 200 * 1024 * 1024

export const EXTENSIONS: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'application/pdf': 'pdf',
}

/** Unzip with limits, so a hostile archive cannot exhaust memory. */
export function safeUnzip(bytes: Uint8Array): Record<string, Uint8Array> {
  let total = 0
  let count = 0
  try {
    return unzipSync(bytes, {
      filter: (f) => {
        total += f.originalSize
        if (++count > 2000 || total > MAX_UNPACKED) throw new Error('too-large')
        return true
      },
    })
  } catch (e) {
    throw new Error((e as Error).message === 'too-large' ? 'This archive is too large to open.' : 'This file is damaged or is not a valid archive.')
  }
}

export function walk(n: PMNode, fn: (n: PMNode) => void) {
  fn(n)
  n.content?.forEach((c) => walk(c, fn))
}
export const mapNodes = (n: PMNode, fn: (n: PMNode) => PMNode): PMNode => {
  const out = fn(n)
  return out.content ? { ...out, content: out.content.map((c) => mapNodes(c, fn)) } : out
}

export function assetFileNames(assets: Asset[]): Map<string, string> {
  return new Map(assets.map((a, i) => [a.id, `assets/file-${i + 1}.${EXTENSIONS[a.blob.type] ?? 'bin'}`]))
}
export const withAssetPaths = (content: PMNode, paths: Map<string, string>) =>
  mapNodes(content, (n) => {
    const src: string | undefined = n.attrs?.src
    const path = src?.startsWith('asset:') ? paths.get(src.slice(6)) : undefined
    return path ? { ...n, attrs: { ...n.attrs, src: path } } : n
  })

export const equationsTex = (content: PMNode) => {
  const out: string[] = []
  walk(content, (n) => {
    if (n.type === 'blockMath' || n.type === 'inlineMath')
      out.push(`% ${out.length + 1} (${n.type === 'blockMath' ? 'block' : 'inline'})\n${n.attrs!.latex}`)
  })
  return out.join('\n\n') + '\n'
}

export type OnoteDoc = DocData & { id: string; updatedAt: number }

export async function packOnote(doc: OnoteDoc, assets: Asset[]): Promise<Uint8Array> {
  const paths = assetFileNames(assets)
  const list = assets.map((a) => ({ id: a.id, path: paths.get(a.id)!, type: a.blob.type, name: a.name ?? null, size: a.blob.size }))
  const iso = (t: number) => new Date(t || Date.now()).toISOString()
  const manifest = {
    format: 'OpenNote', formatVersion: FORMAT_VERSION,
    document: { id: doc.id, title: doc.title, createdAt: iso(doc.createdAt), updatedAt: iso(doc.updatedAt) },
    assets: list,
  }
  const body = {
    schemaVersion: doc.schemaVersion, title: doc.title, page: doc.page, starred: doc.starred,
    trashedAt: doc.trashedAt, folderId: doc.folderId, content: doc.content,
  }
  const files: Zippable = {
    'manifest.json': strToU8(JSON.stringify(manifest, null, 2)),
    'document.json': strToU8(JSON.stringify(body, null, 2)),
    'content.md': strToU8(toMarkdown(withAssetPaths(doc.content, paths))),
    'equations.tex': strToU8(equationsTex(doc.content)),
  }
  for (const a of assets) files[paths.get(a.id)!] = [new Uint8Array(await a.blob.arrayBuffer()), { level: 0 }]
  return zipSync(files)
}

export interface Unpacked {
  id: string
  folderId: string | null
  doc: DocData
  assets: { id: string; blob: Blob; name?: string }[]
}

export function unpackOnote(bytes: Uint8Array): Unpacked {
  const files = safeUnzip(bytes)
  const read = (name: string) => {
    if (!files[name]) throw new Error(`Not a valid notalab. file: ${name} is missing.`)
    try { return JSON.parse(strFromU8(files[name])) } catch { throw new Error(`Damaged notalab. file: ${name} cannot be read.`) }
  }
  const manifest = read('manifest.json')
  if (manifest.format !== 'OpenNote') throw new Error('Not a notalab. file.')
  if (!(manifest.formatVersion >= 1 && manifest.formatVersion <= FORMAT_VERSION))
    throw new Error(`This file uses format version ${manifest.formatVersion}. Update notalab. to open it.`)
  const body = read('document.json')
  if (body.schemaVersion > SCHEMA_VERSION) throw new Error('This document was made by a newer notalab. Update to open it.')
  if (body.content?.type !== 'doc') throw new Error('Damaged notalab. file: no document content.')

  const assets = (Array.isArray(manifest.assets) ? manifest.assets : []).map((a: any) => {
    if (typeof a.id !== 'string' || !/^[\w-]{1,100}$/.test(a.id) || !Object.hasOwn(EXTENSIONS, a.type) || !files[a.path])
      throw new Error('Damaged notalab. file: an attachment is missing or invalid.')
    return { id: a.id, blob: new Blob([files[a.path] as BlobPart], { type: a.type }), name: typeof a.name === 'string' ? a.name : undefined }
  })
  const page = body.page as PageSettings | undefined
  return {
    id: String(manifest.document?.id ?? ''),
    folderId: typeof body.folderId === 'string' ? body.folderId : null,
    assets,
    doc: {
      title: String(body.title ?? 'Untitled').slice(0, 500),
      content: body.content,
      folderId: null,
      page: cleanPage(page),
      schemaVersion: SCHEMA_VERSION,
      deleted: false,
      starred: body.starred === true,
      trashedAt: typeof body.trashedAt === 'number' ? body.trashedAt : null,
      createdAt: Date.parse(manifest.document?.createdAt) || Date.now(),
    },
  }
}
