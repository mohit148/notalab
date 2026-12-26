/** Document -> HTML for the preview and PDF. Everything from the document is escaped. */
import katex from './katex'
import type { PMNode } from '../doc/types'
import { resolveSrc } from '../data/assets'
import { highlight } from './highlight'

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export const safeHref = (href: string) => (/^(https?:|mailto:|#)/i.test(href.trim()) ? href : '#')

const math = (latex: string, displayMode: boolean) =>
  katex.renderToString(latex, { displayMode, throwOnError: false, trust: false })

const align = (n: PMNode) => {
  const a = n.attrs?.textAlign
  return ['left', 'center', 'right', 'justify'].includes(a) ? ` style="text-align:${a}"` : ''
}

export async function toHtml(n: PMNode): Promise<string> {
  const a = n.attrs ?? {}
  const inner = async () => (await Promise.all((n.content ?? []).map(toHtml))).join('')
  switch (n.type) {
    case 'doc': return inner()
    case 'text': {
      let h = esc(n.text)
      for (const m of n.marks ?? []) {
        if (m.type === 'link') h = `<a href="${esc(safeHref(m.attrs?.href ?? ''))}" rel="noopener noreferrer" target="_blank">${h}</a>`
        else {
          const tag = { bold: 'strong', italic: 'em', underline: 'u', strike: 's', code: 'code' }[m.type]
          if (tag) h = `<${tag}>${h}</${tag}>`
        }
      }
      return h
    }
    case 'paragraph': return `<p${align(n)}>${await inner()}</p>`
    case 'heading': {
      const l = Math.min(6, Math.max(1, Number(a.level) || 1))
      return `<h${l}${align(n)}>${await inner()}</h${l}>`
    }
    case 'hardBreak': return '<br>'
    case 'horizontalRule': return '<hr>'
    case 'pageBreak': return '<div class="page-break"></div>'
    case 'blockquote': return `<blockquote>${await inner()}</blockquote>`
    case 'bulletList': return `<ul>${await inner()}</ul>`
    case 'orderedList': return `<ol start="${Number(a.start) || 1}">${await inner()}</ol>`
    case 'listItem': {
      const box = a.checked === null || a.checked === undefined ? '' : `<span class="task">${a.checked ? '☑' : '☐'}</span>`
      return `<li${box ? ' class="task-item"' : ''}>${box}${await inner()}</li>`
    }
    case 'inlineMath': return math(a.latex, false)
    case 'blockMath': return `<div class="math-block">${math(a.latex, true)}</div>`
    case 'codeBlock': {
      const code = (n.content ?? []).map((c) => c.text).join('')
      const body = (await highlight(code, a.language)) ?? `<pre><code>${esc(code)}</code></pre>`
      return `<div class="code-block"><div class="code-bar"><span>${esc(a.language || 'Plain text')}</span></div>${body}</div>`
    }
    case 'rawBlock': return `<pre class="raw"><code>${esc((n.content ?? []).map((c) => c.text).join(''))}</code></pre>`
    case 'image': {
      const width = Number(a.width) ? ` style="width:${Number(a.width)}px"` : ''
      const caption = a.caption ? `<figcaption>${esc(a.caption)}</figcaption>` : ''
      return `<figure data-align="${esc(a.align)}"><img src="${esc(await resolveSrc(a.src))}" alt="${esc(a.alt)}"${width}>${caption}</figure>`
    }
    case 'attachment': return `<p class="attachment">📎 ${esc(a.name)}</p>`
    case 'table': {
      const widths = n.content?.[0]?.content?.map((c) => c.attrs?.colwidth?.[0]) ?? []
      const cols = widths.some(Boolean)
        ? `<colgroup>${widths.map((w) => (w ? `<col style="width:${Number(w)}px">` : '<col>')).join('')}</colgroup>`
        : ''
      const [head, ...body] = await Promise.all((n.content ?? []).map(toHtml))
      return `<table>${cols}<thead>${head ?? ''}</thead><tbody>${body.join('')}</tbody></table>`
    }
    case 'tableRow': return `<tr>${await inner()}</tr>`
    case 'tableHeader': return `<th>${await inner()}</th>`
    case 'tableCell': return `<td>${await inner()}</td>`
    default: return inner()
  }
}
