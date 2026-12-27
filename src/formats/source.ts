/**
 * The Source tab: the document written as Markdown or as LaTeX. Both are views of the
 * same structured document.
 */
import type { PMNode } from '../doc/types'
import { toLatex } from './latexExport'
import { parseLatex } from './latexImport'

export type SourceFormat = 'markdown' | 'latex'

const stripCode = (text: string) =>
  text.replace(/^[ \t]*(```|~~~)[\s\S]*?(?:^[ \t]*\1|(?![\s\S]))/gm, '').replace(/`[^`\n]*`/g, '')

/** Is this a LaTeX document or fragment rather than Markdown with LaTeX math in it? */
export const isLatex = (text: string) => {
  const t = stripCode(text)
  if (/^[ \t]*\\(documentclass\b|begin\{document\})/m.test(t)) return true
  return !/^#{1,6} /m.test(t) && /^[ \t]*\\((sub)*section\*?\{|begin\{(itemize|enumerate|tabular|figure|table|quote|verbatim|lstlisting)\})/m.test(t)
}

/** Images, attachments and verbatim blocks have no faithful LaTeX form, so they are kept aside. */
const KEPT = new Set(['image', 'attachment', 'rawBlock'])

const idOf = (n: PMNode) => {
  const s = JSON.stringify(n)
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return `${n.type}-${(h >>> 0).toString(36)}`
}

export function keptBlocks(doc: PMNode, into = new Map<string, PMNode>()): Map<string, PMNode> {
  if (KEPT.has(doc.type)) into.set(idOf(doc), doc)
  else doc.content?.forEach((n) => keptBlocks(n, into))
  return into
}

export function toLatexSource(doc: PMNode): string {
  // stand-ins travel through the exporter as marker paragraphs
  const swap = (n: PMNode): PMNode[] => {
    if (KEPT.has(n.type)) return [{ type: 'paragraph', content: [{ type: 'text', text: `ONOTEKEEP:${idOf(n)}:` }] }]
    const next = n.content ? { ...n, content: n.content.flatMap(swap) } : n
    const widths = n.type === 'table' ? n.content?.[0]?.content?.map((c) => c.attrs?.colwidth?.[0] ?? 0) : null
    return widths?.some(Boolean)
      ? [{ type: 'paragraph', content: [{ type: 'text', text: `ONOTEWIDTHS:${widths.join(',')}:` }] }, next]
      : [next]
  }
  const full = toLatex(swap(doc)[0], '', { size: 'A4', margin: 20 })
  return full.slice(full.indexOf('\\begin{document}'))
    .replace(/ONOTEKEEP:([\w-]+):/g, '\\onoteblock{$1}')
    .replace(/ONOTEWIDTHS:([\d,.]+):/g, '\\onotewidths{$1}')
}

export const fromLatexSource = (text: string, keep: Map<string, PMNode>) => parseLatex(text, keep)

/** Unfinished constructs stop the draft being applied, so half-typed input never mangles the document. */
export function findLatexProblems(text: string): string[] {
  const t = text
    .replace(/\\begin\{(verbatim|lstlisting|minted)\}[\s\S]*?\\end\{\1\}/g, '')
    .replace(/\\\\/g, '')
    .replace(/\\[$%{}]/g, '')
    .replace(/%.*$/gm, '')
  const open: string[] = []
  for (const [, kind, env] of t.matchAll(/\\(begin|end)\{([^}]*)\}/g)) {
    if (kind === 'begin') open.push(env)
    else if (open[open.length - 1] === env) open.pop()
    else return [`\\end{${env}} has no matching \\begin{${env}}.`]
  }
  if (open.length) return [`\\begin{${open[open.length - 1]}} is never closed.`]
  if ((t.match(/\$/g)?.length ?? 0) % 2) return ['A $ sign has no partner.']
  if ((t.match(/\\\[/g)?.length ?? 0) !== (t.match(/\\\]/g)?.length ?? 0)) return ['\\[ and \\] do not match.']
  if ((t.match(/\{/g)?.length ?? 0) !== (t.match(/\}/g)?.length ?? 0)) return ['A { or } has no partner.']
  return []
}

/** Index of the document block at the caret in LaTeX source. */
export function latexBlockAt(text: string, offset: number, keep: Map<string, PMNode>): number {
  const end = text.indexOf('\n', offset)
  return Math.max(0, parseLatex(text.slice(0, end < 0 ? undefined : end), keep).doc.content!.length - 1)
}
