/**
 * Markdown <-> ProseMirror JSON. The ProseMirror document is the source of truth;
 * Markdown is only an import/export and source-editing format.
 *
 * Extensions for things Markdown cannot express (remark-directive):
 *   :u[underlined]  :color[red text]{c="#d92d20"}  :mark[highlighted]{c="#fff1b3"}
 *   :::align{to=center} ... :::
 *   :::table{widths="120,0,200" fills="blue,,;,red,"} ... :::
 *   ```python tint=blue
 *   ::attachment{src="..." name="..." size="..."}
 *   ::pagebreak
 *   ::image{src="..." alt="..." width="320" align="center" caption="..."}
 */
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkStringify from 'remark-stringify'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkDirective from 'remark-directive'
import type { PMMark, PMNode } from './types'
import { cleanFill, cleanHex } from './colors'

const processor = unified()
  .use(remarkParse)
  .use(remarkGfm, { singleTilde: false })
  .use(remarkMath)
  .use(remarkDirective)
  .use(remarkStringify, { bullet: '-', emphasis: '*', strong: '*', fences: true, rule: '-' })

/* ------------------------------ parse ------------------------------ */

const SKIP = /(^[ \t]*(```|~~~)[\s\S]*?(?:^[ \t]*\2[^\n]*$|(?![\s\S]))|(`+)[^`][\s\S]*?\3)/.source
// a string, because its backreferences count the groups of SKIP too
const DISPLAY = String.raw`^([ \t]*)(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|(\\begin\{(equation|align|gather|multline)(\*?)\}[\s\S]+?\\end\{\8\9\}))[ \t]*$`
const PAREN = /(?<!\\)\\\((.+?)\\\)/.source
const MATH = new RegExp(`${SKIP}|${DISPLAY}|${PAREN}`, 'gm')

/**
 * Accept the other common ways of writing LaTeX math: `$$x$$` on one line, `\[x\]`,
 * `\(x\)` and bare equation environments. Code is left alone.
 */
export function normalizeMath(src: string): string {
  return src.replace(MATH, (all, code, _f, _t, indent, dollars, bracket, env, _n, _s, paren) => {
    if (code) return all
    if (paren !== undefined) return `$${paren.trim()}$`
    // "$$a$$ and $$b$$" on one line is two inline formulas, not one block
    if (dollars?.includes('$$')) return all
    const body: string = (dollars ?? bracket ?? env).replace(/\\label\{[^}]*\}/g, '')
    const lines = body.split('\n').map((l) => l.trim()).filter(Boolean)
    return [`${indent}$$`, ...lines.map((l) => indent + l), `${indent}$$`].join('\n')
  })
}


interface Ctx { src: string; defs: Map<string, any> }

const slice = (n: any, ctx: Ctx): string => {
  const { start, end } = n.position
  // strip the container prefix (list indent, blockquote marker) from continuation lines
  const indent = start.column - 1
  return ctx.src.slice(start.offset, end.offset).split('\n')
    .map((l, i) => (i && indent ? l.replace(new RegExp(`^[ \\t>]{0,${indent}}`), '') : l))
    .join('\n')
}

export function parseMarkdown(src: string): PMNode {
  src = normalizeMath(src.replace(/\r\n?/g, '\n'))
  const tree: any = processor.parse(src)
  const ctx: Ctx = { src, defs: new Map() }
  const collect = (n: any) => {
    if (n.type === 'definition') ctx.defs.set(n.identifier, n)
    n.children?.forEach(collect)
  }
  collect(tree)
  const content = blocks(tree.children, ctx)
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] }
}

/** Index of the document block that holds a position in the Markdown source. */
export function blockAt(src: string, offset: number): number {
  const before = normalizeMath(src.slice(0, offset).replace(/\r\n?/g, '\n')).length
  const text = normalizeMath(src.replace(/\r\n?/g, '\n'))
  const nodes: any[] = (processor.parse(text) as any).children
  const node = [...nodes].reverse().find((n) => n.position.start.offset <= before)
  return node ? Math.max(0, parseMarkdown(text.slice(0, node.position.end.offset)).content!.length - 1) : 0
}

const blocks = (nodes: any[], ctx: Ctx, align: string | null = null): PMNode[] =>
  nodes.flatMap((n) => block(n, ctx, align))

const raw = (n: any, ctx: Ctx): PMNode => {
  const text = slice(n, ctx)
  return { type: 'rawBlock', content: text ? [{ type: 'text', text }] : [] }
}

const image = (a: Record<string, any>): PMNode => ({
  type: 'image',
  attrs: {
    src: a.src ?? '', alt: a.alt || null, title: a.title || null,
    width: a.width ? Number(a.width) || null : null,
    align: a.align || null, caption: a.caption || null,
  },
})

/** A paragraph may contain images, which are block nodes in the editor. */
function textBlock(type: string, attrs: Record<string, any>, children: any[], ctx: Ctx): PMNode[] {
  const out: PMNode[] = []
  let run: PMNode[] = []
  const flush = () => {
    const meaningful = run.some((r) => r.type !== 'text' || r.text!.trim())
    if (meaningful) out.push({ type, attrs, content: run })
    run = []
  }
  for (const item of inline(children, [], ctx)) {
    if (item.type === 'image') { flush(); out.push(item) } else run.push(item)
  }
  flush()
  return out
}

function block(n: any, ctx: Ctx, align: string | null): PMNode[] {
  switch (n.type) {
    case 'paragraph': return textBlock('paragraph', { textAlign: align }, n.children, ctx)
    case 'heading': {
      const r = textBlock('heading', { level: n.depth, textAlign: align }, n.children, ctx)
      return r.length ? r : [{ type: 'heading', attrs: { level: n.depth, textAlign: align } }]
    }
    case 'blockquote': {
      const c = blocks(n.children, ctx)
      return [{ type: 'blockquote', content: c.length ? c : [{ type: 'paragraph' }] }]
    }
    case 'list': return [{
      type: n.ordered ? 'orderedList' : 'bulletList',
      ...(n.ordered ? { attrs: { start: n.start ?? 1 } } : {}),
      content: n.children.map((li: any) => {
        const c = blocks(li.children, ctx)
        if (c[0]?.type !== 'paragraph') c.unshift({ type: 'paragraph' })
        return { type: 'listItem', attrs: { checked: li.checked ?? null }, content: c }
      }),
    }]
    case 'code': {
      const tint = cleanFill(n.meta?.match(/\btint=(\w+)/)?.[1])
      // "text" only stands in for "no language" so that the tint has something to follow
      const language = tint && n.lang === 'text' ? null : n.lang || null
      return [{
        type: 'codeBlock', attrs: { language, ...(tint && { fill: tint }) },
        content: n.value ? [{ type: 'text', text: n.value }] : [],
      }]
    }
    case 'math': return [{ type: 'blockMath', attrs: { latex: n.value } }]
    case 'thematicBreak': return [{ type: 'horizontalRule' }]
    case 'table': return [table(n, ctx)]
    case 'definition': return []
    case 'leafDirective':
      if (n.name === 'pagebreak') return [{ type: 'pageBreak' }]
      if (n.name === 'attachment') {
        const a = n.attributes ?? {}
        return [{ type: 'attachment', attrs: { src: a.src ?? '', name: a.name || 'attachment', size: Number(a.size) || 0 } }]
      }
      return n.name === 'image' ? [image(n.attributes ?? {})] : [raw(n, ctx)]
    case 'containerDirective': {
      if (n.name === 'align') return blocks(n.children, ctx, n.attributes?.to ?? null)
      if (n.name === 'table' && n.children.length === 1 && n.children[0].type === 'table') {
        const widths = String(n.attributes?.widths ?? '').split(',').map(Number)
        const t = table(n.children[0], ctx)
        const tints = String(n.attributes?.fills ?? '').split(';').map((r) => r.split(','))
        t.content!.forEach((row, r) => row.content!.forEach((cell, i) => {
          if (widths[i] > 0) cell.attrs = { ...cell.attrs, colwidth: [widths[i]] }
          const tint = cleanFill(tints[r]?.[i])
          if (tint) cell.attrs = { ...cell.attrs, fill: tint }
        }))
        return [t]
      }
      return [raw(n, ctx)]
    }
    default: return [raw(n, ctx)] // html, footnotes, ...: kept verbatim
  }
}

function table(n: any, ctx: Ctx): PMNode {
  const cols = Math.max(...n.children.map((r: any) => r.children.length))
  return {
    type: 'table',
    content: n.children.map((row: any, r: number) => ({
      type: 'tableRow',
      content: Array.from({ length: cols }, (_, i) => {
        const cell = row.children[i]
        const content = (cell ? inline(cell.children, [], ctx) : []).map((x) =>
          // block images cannot live in a cell; keep the Markdown text
          x.type === 'image' ? { type: 'text', text: `![${x.attrs!.alt ?? ''}](${x.attrs!.src})` } : x)
        return {
          type: r === 0 ? 'tableHeader' : 'tableCell',
          content: [{ type: 'paragraph', attrs: { textAlign: n.align?.[i] ?? null }, content }],
        }
      }),
    })),
  }
}

const text = (value: string, marks: PMMark[]): PMNode[] =>
  value ? [{ type: 'text', text: value, ...(marks.length ? { marks } : {}) }] : []

const addMark = (marks: PMMark[], m: PMMark) =>
  marks.some((x) => x.type === m.type) ? marks : [...marks, m]

/** ProseMirror merges adjacent text with identical marks, so do the same here. */
function merge(items: PMNode[]): PMNode[] {
  const out: PMNode[] = []
  for (const x of items) {
    const prev = out[out.length - 1]
    if (prev?.type === 'text' && x.type === 'text' && JSON.stringify(prev.marks) === JSON.stringify(x.marks))
      out[out.length - 1] = { ...prev, text: prev.text! + x.text }
    else out.push(x)
  }
  return out
}

function inline(nodes: any[], marks: PMMark[], ctx: Ctx): PMNode[] {
  return merge(nodes.flatMap((n: any): PMNode[] => {
    switch (n.type) {
      case 'text': return text(n.value.replace(/\n/g, ' '), marks)
      case 'strong': return inline(n.children, addMark(marks, { type: 'bold' }), ctx)
      case 'emphasis': return inline(n.children, addMark(marks, { type: 'italic' }), ctx)
      case 'delete': return inline(n.children, addMark(marks, { type: 'strike' }), ctx)
      case 'inlineCode': return text(n.value, addMark(marks, { type: 'code' }))
      case 'inlineMath': {
        const colors = marks.filter((m) => m.type === 'textColor' || m.type === 'highlight')
        return [{ type: 'inlineMath', attrs: { latex: n.value }, ...(colors.length && { marks: colors }) }]
      }
      case 'break': return [{ type: 'hardBreak' }]
      case 'link':
        return inline(n.children, addMark(marks, { type: 'link', attrs: { href: n.url, title: n.title ?? null } }), ctx)
      case 'linkReference': {
        const d = ctx.defs.get(n.identifier)
        return d ? inline([{ type: 'link', url: d.url, title: d.title, children: n.children }], marks, ctx) : text(slice(n, ctx), marks)
      }
      case 'image': return [image({ src: n.url, alt: n.alt, title: n.title })]
      case 'imageReference': {
        const d = ctx.defs.get(n.identifier)
        return d ? [image({ src: d.url, alt: n.alt, title: d.title })] : text(slice(n, ctx), marks)
      }
      case 'textDirective':
        if (n.name === 'u') return inline(n.children, addMark(marks, { type: 'underline' }), ctx)
        if ((n.name === 'color' || n.name === 'mark') && cleanHex(n.attributes?.c)) {
          const type = n.name === 'color' ? 'textColor' : 'highlight'
          return inline(n.children, addMark(marks, { type, attrs: { color: cleanHex(n.attributes.c)! } }), ctx)
        }
        return text(slice(n, ctx), marks) // e.g. "10:am" is just text
      default: return text(slice(n, ctx), marks)
    }
  }))
}

/* ---------------------------- serialize ---------------------------- */

export function toMarkdown(doc: PMNode): string {
  return processor.stringify({ type: 'root', children: mdBlocks(doc.content ?? []) } as any) as string
}

const alignOf = (n: PMNode): string | null => {
  const a = n.attrs?.textAlign
  return (n.type === 'paragraph' || n.type === 'heading') && a && a !== 'left' ? a : null
}

function mdBlocks(nodes: PMNode[]): any[] {
  const out: any[] = []
  for (let i = 0; i < nodes.length; i++) {
    const align = alignOf(nodes[i])
    if (!align) { out.push(...mdBlock(nodes[i])); continue }
    const group = [nodes[i]]
    while (i + 1 < nodes.length && alignOf(nodes[i + 1]) === align) group.push(nodes[++i])
    const children = group.flatMap(mdBlock)
    if (children.length) out.push({ type: 'containerDirective', name: 'align', attributes: { to: align }, children })
  }
  return out
}

function mdBlock(n: PMNode): any[] {
  const c = n.content ?? []
  const a = n.attrs ?? {}
  switch (n.type) {
    // Markdown has no empty paragraph; they are spacing only and are dropped.
    case 'paragraph': return c.length ? [{ type: 'paragraph', children: mdInline(c) }] : []
    case 'heading': return [{ type: 'heading', depth: a.level, children: mdInline(c) }]
    case 'blockquote': return [{ type: 'blockquote', children: mdBlocks(c) }]
    case 'bulletList':
    case 'orderedList': return [{
      type: 'list', ordered: n.type === 'orderedList', start: n.type === 'orderedList' ? a.start ?? 1 : null,
      spread: false,
      children: c.map((li) => ({
        type: 'listItem', checked: li.attrs?.checked ?? null,
        spread: (li.content ?? []).filter((x) => x.type === 'paragraph').length > 1,
        children: mdBlocks(li.content ?? []),
      })),
    }]
    case 'codeBlock': {
      const tint = cleanFill(a.fill)
      return [{ type: 'code', lang: a.language || (tint ? 'text' : null), meta: tint ? `tint=${tint}` : null, value: c.map((t) => t.text).join('') }]
    }
    case 'blockMath': return [{ type: 'math', value: a.latex ?? '' }]
    case 'horizontalRule': return [{ type: 'thematicBreak' }]
    case 'pageBreak': return [{ type: 'leafDirective', name: 'pagebreak', attributes: {}, children: [] }]
    case 'rawBlock': return c.length ? [{ type: 'html', value: c.map((t) => t.text).join('') }] : []
    case 'attachment': return [{ type: 'leafDirective', name: 'attachment', attributes: { src: a.src, name: a.name, size: String(a.size) }, children: [] }]
    case 'image': {
      if (a.width || a.align || a.caption) {
        const attributes: Record<string, string> = { src: a.src }
        for (const k of ['alt', 'title', 'width', 'align', 'caption']) if (a[k]) attributes[k] = String(a[k])
        return [{ type: 'leafDirective', name: 'image', attributes, children: [] }]
      }
      return [{ type: 'paragraph', children: [{ type: 'image', url: a.src, alt: a.alt ?? '', title: a.title }] }]
    }
    case 'table': {
      const rows = c.map((r) => r.content ?? [])
      const t = {
        type: 'table',
        align: (rows[0] ?? []).map((cell) => cell.content?.[0]?.attrs?.textAlign ?? null)
          .map((x) => (x === 'justify' ? null : x)),
        children: rows.map((r) => ({
          type: 'tableRow',
          children: r.map((cell) => ({ type: 'tableCell', children: mdInline(cell.content?.[0]?.content ?? [], true) })),
        })),
      }
      const widths = (rows[0] ?? []).map((cell) => cell.attrs?.colwidth?.[0] ?? 0)
      const tints = rows.map((r) => r.map((cell) => cleanFill(cell.attrs?.fill) ?? ''))
      const attributes = {
        ...(widths.some(Boolean) && { widths: widths.join(',') }),
        ...(tints.some((r) => r.some(Boolean)) && { fills: tints.map((r) => r.join(',')).join(';') }),
      }
      return Object.keys(attributes).length ? [{ type: 'containerDirective', name: 'table', attributes, children: [t] }] : [t]
    }
    default: return []
  }
}

const sameMark = (a: PMMark, b: PMMark) => a.type === b.type && JSON.stringify(a.attrs) === JSON.stringify(b.attrs)

/** Turn flat marked text runs into a nested mdast tree, longest run outermost. */
function mdInline(items: PMNode[], inCell = false): any[] {
  const out: any[] = []
  let i = 0
  while (i < items.length) {
    const marks = (items[i].marks ?? []).filter((m) => m.type !== 'code')
    let best: PMMark | null = null
    let end = i + 1
    for (const m of marks) {
      let j = i + 1
      while (j < items.length && items[j].marks?.some((x) => sameMark(x, m))) j++
      if (!best || j > end) { best = m; end = j }
    }
    if (!best) { out.push(leaf(items[i], inCell)); i++; continue }
    const mark = best
    const children = mdInline(
      items.slice(i, end).map((x) => ({ ...x, marks: (x.marks ?? []).filter((m) => !sameMark(m, mark)) })), inCell)
    const wrappers: Record<string, () => any> = {
      bold: () => ({ type: 'strong', children }),
      italic: () => ({ type: 'emphasis', children }),
      strike: () => ({ type: 'delete', children }),
      underline: () => ({ type: 'textDirective', name: 'u', attributes: {}, children }),
      textColor: () => ({ type: 'textDirective', name: 'color', attributes: { c: mark.attrs?.color }, children }),
      highlight: () => ({ type: 'textDirective', name: 'mark', attributes: { c: mark.attrs?.color }, children }),
      link: () => ({ type: 'link', url: mark.attrs?.href ?? '', title: mark.attrs?.title ?? null, children }),
    }
    out.push(...(wrappers[mark.type] ? [wrappers[mark.type]()] : children))
    i = end
  }
  return out
}

function leaf(n: PMNode, inCell: boolean): any {
  if (n.type === 'inlineMath') return { type: 'inlineMath', value: n.attrs?.latex ?? '' }
  if (n.type === 'hardBreak') return inCell ? { type: 'text', value: ' ' } : { type: 'break' }
  if (n.marks?.some((m) => m.type === 'code')) return { type: 'inlineCode', value: n.text }
  return { type: 'text', value: n.text }
}

/* ------------------------------ checks ----------------------------- */

/** Unclosed blocks would silently swallow the rest of a document, so they block applying a draft. */
export function findProblems(src: string): string[] {
  let fence: { mark: string; line: number } | null = null
  let math = 0
  const containers: number[] = []
  src.split(/\r?\n/).forEach((l, idx) => {
    const line = l.replace(/^[\s>]*/, '')
    if (fence) {
      if (line.startsWith(fence.mark) && !line.replace(new RegExp(`\\${fence.mark[0]}`, 'g'), '').trim()) fence = null
      return
    }
    if (math) { if (/^\$\$+\s*$/.test(line)) math = 0; return }
    const f = line.match(/^(`{3,}|~{3,})/)
    if (f) fence = { mark: f[1], line: idx + 1 }
    else if (/^\$\$[^$]*$/.test(line)) math = idx + 1
    else if (/^:{3,}\s*[a-zA-Z]/.test(line)) containers.push(idx + 1)
    else if (/^:{3,}\s*$/.test(line)) containers.pop()
  })
  const out: string[] = []
  const f = fence as { line: number } | null
  if (f) out.push(`Code block opened on line ${f.line} is never closed.`)
  if (math) out.push(`Equation ($$) opened on line ${math} is never closed.`)
  if (containers.length) out.push(`Block (:::) opened on line ${containers[0]} is never closed.`)
  return out
}
