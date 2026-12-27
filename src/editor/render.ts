/** Document -> HTML for the preview and PDF. Everything from the document is escaped. */
import katex from './katex'
import type { PMNode } from '../doc/types'
import { resolveSrc } from '../data/assets'
import { highlight } from './highlight'
import { cleanFill, cleanHex, inkOn } from '../doc/colors'

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export const safeHref = (href: string) => (/^(https?:|mailto:|#)/i.test(href.trim()) ? href : '#')

const math = (latex: string, displayMode: boolean) =>
  katex.renderToString(latex, { displayMode, throwOnError: false, trust: false })

const align = (n: PMNode) => {
  const a = n.attrs?.textAlign
  return ['left', 'center', 'right', 'justify'].includes(a) ? ` style="text-align:${a}"` : ''
}

const tint = (n: PMNode) => {
  const f = cleanFill(n.attrs?.fill)
  return f ? ` data-fill="${f}"` : ''
}

/** Highlight goes outside text colour. */
function colored(html: string, marks: PMNode['marks'] = []) {
  const of = (type: string) => cleanHex(marks.find((m) => m.type === type)?.attrs?.color)
  const ink = of('textColor')
  const back = of('highlight')
  if (ink) html = `<span style="color:${ink}">${html}</span>`
  return back ? `<mark style="background-color:${back};color:${inkOn(back)}">${html}</mark>` : html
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
      return colored(h, n.marks)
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
    case 'inlineMath': return colored(math(a.latex, false), n.marks)
    case 'blockMath': return `<div class="math-block">${math(a.latex, true)}</div>`
    case 'codeBlock': {
      const code = (n.content ?? []).map((c) => c.text).join('')
      const body = (await highlight(code, a.language)) ?? `<pre><code>${esc(code)}</code></pre>`
      // short blocks move to the next page whole rather than leaving a line or two behind
      const keep = code.split('\n').length <= 25 ? ' keep' : ''
      return `<div class="code-block${keep}"${tint(n)}><div class="code-bar"><span>${esc(a.language || 'Plain text')}</span></div>${body}</div>`
    }
    case 'rawBlock': return `<pre class="raw"><code>${esc((n.content ?? []).map((c) => c.text).join(''))}</code></pre>`
    case 'image': {
      const width = Number(a.width) ? ` style="width:${Number(a.width)}px"` : ''
      const caption = a.caption ? `<figcaption>${esc(a.caption)}</figcaption>` : ''
      return `<figure data-align="${esc(a.align)}"><img src="${esc(await resolveSrc(a.src))}" alt="${esc(a.alt)}"${width}>${caption}</figure>`
    }
    case 'attachment': return `<p class="attachment">📎 ${esc(a.name)}</p>`
    case 'table': {
      const widths = n.content?.[0]?.content?.map((c) => Number(c.attrs?.colwidth?.[0]) || 0) ?? []
      const total = widths.reduce((x, w) => x + w, 0)
      // the same proportions as in the editor, never wider than the page
      const all = widths.length > 0 && widths.every(Boolean)
      const cols = total
        ? `<colgroup>${widths.map((w) => (w ? `<col style="width:${((100 * w) / (all ? total : Math.max(640, total + 90 * widths.filter((x) => !x).length))).toFixed(2)}%">` : '<col>')).join('')}</colgroup>`
        : ''
      const [head, ...body] = await Promise.all((n.content ?? []).map(toHtml))
      return `<table${all ? ` style="width:min(100%, ${total}px)"` : ''}>${cols}<thead>${head ?? ''}</thead><tbody>${body.join('')}</tbody></table>`
    }
    case 'tableRow': return `<tr>${await inner()}</tr>`
    case 'tableHeader': return `<th${tint(n)}>${await inner()}</th>`
    case 'tableCell': return `<td${tint(n)}>${await inner()}</td>`
    default: return inner()
  }
}
