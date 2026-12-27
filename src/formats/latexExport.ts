import type { PMMark, PMNode } from '../doc/types'
import { cleanFill, cleanHex, fills, pageColors, type PageColor } from '../doc/colors'

const SPECIAL: Record<string, string> = {
  '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', $: '\\$', '&': '\\&', '#': '\\#', _: '\\_',
  '%': '\\%', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}', '<': '\\textless{}', '>': '\\textgreater{}',
}
export const escapeTex = (s: string) => s.replace(/[\\{}$&#_%~^<>]/g, (c) => SPECIAL[c])
const escapeUrl = (s: string) => s.replace(/[\\{}]/g, (c) => encodeURIComponent(c)).replace(/[%#]/g, '\\$&')

const WRAP: Record<string, string> = { bold: 'textbf', italic: 'emph', underline: 'uline', strike: 'sout', code: 'texttt' }

const COLOR: Record<string, string> = { textColor: 'textcolor', highlight: 'colorbox' }
function colored(tex: string, marks: PMMark[]) {
  // text colour first, so the highlight box wraps around it
  for (const type of ['textColor', 'highlight']) {
    const hex = cleanHex(marks.find((m) => m.type === type)?.attrs?.color)
    if (hex) tex = `\\${COLOR[type]}[HTML]{${hex.slice(1).toUpperCase()}}{${tex}}`
  }
  return tex
}

function textRun(text: string, marks: PMMark[] = []): string {
  let out = escapeTex(text)
  for (const m of marks) if (WRAP[m.type]) out = `\\${WRAP[m.type]}{${out}}`
  out = colored(out, marks)
  const link = marks.find((m) => m.type === 'link')
  return link ? `\\href{${escapeUrl(link.attrs?.href ?? '')}}{${out}}` : out
}

const inline = (nodes: PMNode[] = []) =>
  nodes.map((n) =>
    n.type === 'inlineMath' ? colored(`$${n.attrs!.latex}$`, n.marks ?? []) : n.type === 'hardBreak' ? '\\newline{}' : textRun(n.text ?? '', n.marks),
  ).join('')

const ALIGN: Record<string, string> = { center: 'center', right: 'flushright' }
const aligned = (n: PMNode, body: string) => {
  const env = ALIGN[n.attrs?.textAlign]
  return env ? `\\begin{${env}}\n${body}\n\\end{${env}}` : body
}
const plain = (n: PMNode) => (n.content ?? []).map((c) => c.text ?? '').join('')
const verbatim = (code: string) =>
  `\\begin{verbatim}\n${code.replaceAll('\\end{verbatim}', '\\end {verbatim}')}\n\\end{verbatim}`

const blocks = (nodes: PMNode[] = []): string => nodes.map(block).filter(Boolean).join('\n\n')

/** Environments that start math mode themselves and must not be wrapped in \[ \]. */
const TOP_LEVEL_MATH = /^\s*\\begin\{(align|gather|equation|multline|flalign)\*?\}/

function block(n: PMNode): string {
  const a = n.attrs ?? {}
  switch (n.type) {
    case 'paragraph': return n.content?.length ? aligned(n, inline(n.content)) : ''
    case 'heading': {
      const cmd = ['section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph'][Math.min(a.level, 5) - 1]
      return aligned(n, `\\${cmd}*{${inline(n.content)}}`)
    }
    case 'blockMath': return TOP_LEVEL_MATH.test(a.latex) ? a.latex : `\\[\n${a.latex}\n\\]`
    case 'blockquote': return `\\begin{quote}\n${blocks(n.content)}\n\\end{quote}`
    case 'bulletList':
    case 'orderedList': {
      const env = n.type === 'bulletList' ? 'itemize' : 'enumerate'
      const start = n.type === 'orderedList' && a.start > 1 ? `[start=${Number(a.start)}]` : ''
      const items = (n.content ?? []).map((li) => {
        const box = li.attrs?.checked === true ? '[$\\boxtimes$]' : li.attrs?.checked === false ? '[$\\square$]' : ''
        return `\\item${box || '{}'} ${blocks(li.content)}`
      })
      return `\\begin{${env}}${start}\n${items.join('\n')}\n\\end{${env}}`
    }
    case 'codeBlock': return (a.language ? `% language: ${String(a.language).replace(/\s/g, '')}\n` : '') +
      (cleanFill(a.fill) ? `% tint: ${a.fill}\n` : '') + verbatim(plain(n))
    case 'pageBreak': return '\\newpage'
    case 'horizontalRule': return '\\noindent\\rule{\\linewidth}{0.4pt}'
    case 'rawBlock': return `% Kept as written (no LaTeX equivalent)\n${verbatim(plain(n))}`
    case 'image': {
      const width = a.width ? `width=${Math.min(1, Number(a.width) / 700).toFixed(2)}\\linewidth` : 'max width=\\linewidth'
      const place = a.align === 'left' ? '\\raggedright' : a.align === 'right' ? '\\raggedleft' : '\\centering'
      const body = /^(https?:|data:)/.test(a.src)
        ? `\\href{${escapeUrl(a.src.startsWith('data:') ? '' : a.src)}}{[image: ${escapeTex(a.alt ?? 'external')}]}`
        : `\\includegraphics[${width}]{${a.src}}`
      return `\\begin{figure}[H]\n${place}\n${body}${a.caption ? `\n\\caption*{${escapeTex(a.caption)}}` : ''}\n\\end{figure}`
    }
    case 'attachment': return `\\noindent Attachment: \\texttt{${escapeTex(a.name ?? '')}}${/^assets\//.test(a.src) ? ` (\\texttt{${escapeTex(a.src)}})` : ''}`
    case 'table': {
      const rows = n.content ?? []
      const cols = rows[0]?.content ?? []
      const spec = cols.map((c) => {
        const align = c.content?.[0]?.attrs?.textAlign
        const x = align === 'center' ? '\\centering' : align === 'right' ? '\\raggedleft' : '\\raggedright'
        return `>{${x}\\arraybackslash}X`
      }).join('|')
      const cell = (c: PMNode) => {
        const tint = cleanFill(c.attrs?.fill)
        return (tint ? `\\cellcolor[HTML]{${fills[tint].hex.slice(1).toUpperCase()}} ` : '') + inline(c.content?.[0]?.content)
      }
      const line = (r: PMNode) => (r.content ?? []).map(cell).join(' & ') + ' \\tabularnewline\n\\hline'
      const [head, ...rest] = rows
      return `\\begin{xltabular}{\\linewidth}{|${spec}|}\n\\hline\n${head ? line(head) : ''}\n\\endhead\n${rest.map(line).join('\n')}\n\\end{xltabular}`
    }
    default: return blocks(n.content)
  }
}

export function toLatex(doc: PMNode, title: string, page: { size: string; margin: number; color?: PageColor }): string {
  const paper = page.color ? pageColors[page.color] : null
  const colored = paper || /"fill":"|"type":"(textColor|highlight)"/.test(JSON.stringify(doc))
  return `% Exported from notalab. Compile with pdfLaTeX, XeLaTeX or LuaLaTeX.
\\documentclass[11pt]{article}
\\usepackage{iftex}
\\ifPDFTeX
  \\usepackage[utf8]{inputenc}
  \\usepackage[T1]{fontenc}
\\else
  \\usepackage{fontspec}
\\fi
\\usepackage[${({ Letter: 'letterpaper', A5: 'a5paper', Legal: 'legalpaper' } as Record<string, string>)[page.size] ?? 'a4paper'},margin=${Number(page.margin) || 20}mm]{geometry}
\\usepackage{amsmath,amssymb}${/\\\\(ce|pu)\b/.test(JSON.stringify(doc)) ? '\n\\usepackage[version=4]{mhchem}' : ''}
\\usepackage{graphicx}${colored ? '\n\\usepackage[table]{xcolor}' : ''}
\\usepackage[export]{adjustbox}
\\usepackage{float,caption,array,xltabular,enumitem}
\\usepackage[normalem]{ulem}
\\usepackage[hidelinks]{hyperref}
\\setlength{\\parindent}{0pt}
\\setlength{\\parskip}{0.6em}

% title: ${title.replace(/\s+/g, ' ')}
\\begin{document}
${paper ? `\\pagecolor[HTML]{${paper.bg.slice(1).toUpperCase()}}${paper.tone === 'dark' ? '\\color[HTML]{DFE3E8}' : ''}\n` : ''}
${blocks(doc.content)}

\\end{document}
`
}
