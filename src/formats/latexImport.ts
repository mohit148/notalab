/**
 * Imports a practical subset of LaTeX. Anything not understood is kept as source
 * and reported; nothing is silently dropped.
 */
import { cleanFill, cleanHex, fills, type Fill } from '../doc/colors'
import type { PMMark, PMNode } from '../doc/types'

export interface LatexResult { doc: PMNode; title: string | null; warnings: string[] }

const HEADINGS: Record<string, number> = { chapter: 1, section: 1, subsection: 2, subsubsection: 3, paragraph: 4, subparagraph: 5 }
const MARKS: Record<string, string> = { textbf: 'bold', textit: 'italic', emph: 'italic', underline: 'underline', uline: 'underline', sout: 'strike', texttt: 'code' }
const SYMBOLS: Record<string, string> = {
  textbackslash: '\\', textasciitilde: '~', textasciicircum: '^', textless: '<', textgreater: '>',
  LaTeX: 'LaTeX', TeX: 'TeX', ldots: '…', dots: '…', quad: ' ', qquad: '  ',
}
/** layout commands that carry no content */
const IGNORE = new Set(['noindent', 'centering', 'raggedright', 'raggedleft', 'maketitle', 'bigskip', 'medskip', 'smallskip', 'hline', 'toprule', 'midrule', 'bottomrule', 'endhead', 'indent', 'par'])
const MATH_ENVS = /^(equation|align|gather|multline|flalign|eqnarray|displaymath)\*?$/

/** index after the group that opens at s[i] ('{' or '['), or -1 */
function groupEnd(s: string, i: number): number {
  const open = s[i]
  const close = open === '{' ? '}' : ']'
  let depth = 0
  let braces = 0
  for (let j = i; j < s.length; j++) {
    if (s[j] === '\\') { j++; continue }
    if (open === '[') { if (s[j] === '{') braces++; if (s[j] === '}') braces-- ; if (braces) continue }
    if (s[j] === open) depth++
    else if (s[j] === close && !--depth) return j + 1
  }
  return -1
}
const skipSpace = (s: string, i: number) => { while (s[i] === ' ' || s[i] === '\t' || s[i] === '\n') i++; return i }
function arg(s: string, i: number, open = '{'): { value: string; end: number } | null {
  const j = skipSpace(s, i)
  if (s[j] !== open) return null
  const end = groupEnd(s, j)
  return end < 0 ? null : { value: s.slice(j + 1, end - 1), end }
}

/** End of \begin{env} ... \end{env}, counting nesting. */
function envEnd(s: string, from: number, env: string): { bodyEnd: number; end: number } | null {
  const esc = env.replace(/\*/g, '\\*')
  const re = new RegExp(`\\\\(begin|end)\\{${esc}\\}`, 'g')
  re.lastIndex = from
  let depth = 1
  const verbatim = /^(verbatim|lstlisting|minted)/.test(env)
  for (let m; (m = re.exec(s));) {
    if (m[1] === 'begin' && !verbatim) depth++
    else if (m[1] === 'end' && !--depth) return { bodyEnd: m.index, end: re.lastIndex }
  }
  return null
}

const stripComments = (s: string) => {
  let out = ''
  let i = 0
  const verb = /\\begin\{(verbatim|lstlisting|minted)\}/y
  while (i < s.length) {
    verb.lastIndex = i
    const m = verb.exec(s)
    if (m) {
      const e = envEnd(s, verb.lastIndex, m[1])
      const stop = e ? e.end : s.length
      out += s.slice(i, stop)
      i = stop
    } else if (s[i] === '\\') { out += s.slice(i, i + 2); i += 2 }
    else if (s[i] === '%') {
      const lang = s.slice(i).match(/^% language: (\S+)\n/)
      if (lang) { out += `\\onotelang{${lang[1]}}`; i += lang[0].length; continue }
      const tint = s.slice(i).match(/^% tint: (\w+)\n/)
      if (tint) { out += `\\onotetint{${tint[1]}}`; i += tint[0].length; continue }
      while (i < s.length && s[i] !== '\n') i++
      // a line holding only a comment disappears entirely
      if (/(^|\n)[ \t]*$/.test(out)) { out = out.replace(/[ \t]*$/, ''); i++ }
    } else out += s[i++]
  }
  return out
}

/** `keep` holds blocks that the source view stands in for with \onoteblock{id}. */
export function parseLatex(source: string, keep: Map<string, PMNode> = new Map()): LatexResult {
  const warnings = new Set<string>()
  let title: string | null = null
  let src = stripComments(source.replace(/\r\n?/g, '\n'))
  const start = src.indexOf('\\begin{document}')
  if (start >= 0) {
    const preamble = src.slice(0, start)
    const t = preamble.indexOf('\\title')
    if (t >= 0) title = arg(preamble, t + 6)?.value ?? null
    if (/\\(newcommand|renewcommand|def|DeclareMathOperator)\b/.test(preamble))
      warnings.add('Custom macro definitions in the preamble are not applied; equations using them may not render.')
    const end = src.lastIndexOf('\\end{document}')
    if (end >= 0 && src.slice(end + 14).trim()) warnings.add('Text after \\end{document} was ignored by LaTeX and is not imported.')
    src = src.slice(start + 16, end >= 0 ? end : undefined)
  }
  const sourceTitle = source.match(/^% title: (.+)$/m)?.[1]
  const content = blocks(src, warnings, (t) => { title = t }, null, keep)
  return {
    doc: { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] },
    title: title ?? sourceTitle ?? null,
    warnings: [...warnings],
  }
}

const rawBlock = (text: string): PMNode => ({ type: 'rawBlock', content: [{ type: 'text', text }] })
const codeBlock = (code: string, language: string | null, tint: Fill | null = null): PMNode => {
  const text = code.replace(/^\n/, '').replace(/\n$/, '')
  return { type: 'codeBlock', attrs: { language, ...(tint && { fill: tint }) }, content: text ? [{ type: 'text', text }] : [] }
}

function blocks(s: string, warnings: Set<string>, setTitle: (t: string) => void, align: string | null = null, keep: Map<string, PMNode> = new Map()): PMNode[] {
  const out: PMNode[] = []
  let run: PMNode[] = []
  let marks: PMMark[] = []
  let language: string | null = null
  let widths: number[] = []
  let tint: Fill | null = null

  const flush = () => {
    const merged: PMNode[] = []
    for (const n of run) {
      const prev = merged[merged.length - 1]
      if (prev?.type === 'text' && n.type === 'text' && JSON.stringify(prev.marks) === JSON.stringify(n.marks)) prev.text += n.text!
      else merged.push({ ...n })
    }
    const first = merged[0]
    if (first?.type === 'text') first.text = first.text!.replace(/^\s+/, '')
    const last = merged[merged.length - 1]
    if (last?.type === 'text') last.text = last.text!.replace(/\s+$/, '')
    const content = merged.filter((n) => n.type !== 'text' || n.text)
    if (content.length) out.push({ type: 'paragraph', attrs: { textAlign: align }, content })
    run = []
  }
  const push = (n: PMNode) => { flush(); out.push(n) }
  const text = (t: string, m: PMMark[] = marks) => run.push({ type: 'text', text: t, ...(m.length ? { marks: m } : {}) })
  const math = (latex: string) => {
    const colors = marks.filter((m) => m.type === 'textColor' || m.type === 'highlight')
    run.push({ type: 'inlineMath', attrs: { latex: latex.trim() }, ...(colors.length && { marks: colors }) })
  }
  const display = (latex: string) => push({ type: 'blockMath', attrs: { latex: latex.trim() } })

  /** inline content, recursing into formatting commands */
  const inline = (str: string) => {
    let i = 0
    while (i < str.length) {
      const c = str[i]
      if (c === '$') {
        const double = str[i + 1] === '$'
        const n = double ? 2 : 1
        let j = i + n
        while (j < str.length && !(str[j] === '$' && (!double || str[j + 1] === '$'))) j += str[j] === '\\' ? 2 : 1
        if (j >= str.length) { warnings.add('A $ without a partner was kept as text.'); text('$'); i++; continue }
        ;(double ? display : math)(str.slice(i + n, j))
        i = j + n
      } else if (c === '\\') {
        i = command(str, i)
      } else if (c === '{') {
        const end = groupEnd(str, i)
        if (end < 0) { text('{'); i++ } else { inline(str.slice(i + 1, end - 1)); i = end }
      } else if (c === '}') { i++ }
      else if (c === '\n' && /^\n[ \t]*\n/.test(str.slice(i))) { flush(); i = skipSpace(str, i) }
      else if (c === '~') { text('\u00a0'); i++ }
      else if (c === '\n') { text(' '); i = skipSpace(str, i) }
      else {
        const plain = str.slice(i).match(/^[^$\\{}~\n]+/)![0]
        text(plain.replace(/---/g, '—').replace(/--/g, '–').replace(/``|''/g, '"'))
        i += plain.length
      }
    }
  }

  function command(str: string, i: number): number {
    const next = str[i + 1] ?? ''
    if ('{}$&#_% '.includes(next) && next) { text(next); return i + 2 }
    if (next === '\\') { run.push({ type: 'hardBreak' }); const o = arg(str, i + 2, '['); return o && str[i + 2] === '[' ? o.end : i + 2 }
    if (next === '(') { const e = str.indexOf('\\)', i + 2); if (e > 0) { math(str.slice(i + 2, e)); return e + 2 } }
    if (next === '[') { const e = str.indexOf('\\]', i + 2); if (e > 0) { display(str.slice(i + 2, e)); return e + 2 } }
    const name = str.slice(i + 1).match(/^[a-zA-Z]+/)?.[0]
    if (!name) { text(next); return i + 2 }
    let j = i + 1 + name.length
    const star = str[j] === '*'
    if (star) j++

    if (name === 'begin') return environment(str, i)
    if (name in HEADINGS) {
      const opt = arg(str, j, '[')
      const a = arg(str, opt?.end ?? j)
      if (a) {
        flush()
        const keep = run
        run = []
        inline(a.value)
        const content = run
        run = keep
        out.push({ type: 'heading', attrs: { level: HEADINGS[name], textAlign: align }, content })
        return a.end
      }
    }
    if (name === 'textcolor' || name === 'colorbox') {
      const model = arg(str, j, '[')
      const color = model?.value === 'HTML' && arg(str, model.end)
      const hex = color && cleanHex(`#${color.value}`)
      const body = color && arg(str, color.end)
      if (hex && body) {
        const before = marks
        const type = name === 'textcolor' ? 'textColor' : 'highlight'
        marks = [...marks.filter((m) => m.type !== type), { type, attrs: { color: hex } }]
        inline(body.value)
        marks = before
        return body.end
      }
    }
    if (name in MARKS) {
      const a = arg(str, j)
      if (a) {
        const before = marks
        marks = [...marks.filter((m) => m.type !== MARKS[name]), { type: MARKS[name] }]
        inline(a.value)
        marks = before
        return a.end
      }
    }
    if (name === 'href') {
      const url = arg(str, j)
      const label = url && arg(str, url.end)
      if (url && label) {
        const before = marks
        marks = [...marks, { type: 'link', attrs: { href: url.value.replace(/\\([%#&_])/g, '$1'), title: null } }]
        inline(label.value)
        marks = before
        return label.end
      }
    }
    if (name === 'url') {
      const a = arg(str, j)
      if (a) { text(a.value, [...marks, { type: 'link', attrs: { href: a.value, title: null } }]); return a.end }
    }
    if (name === 'onoteblock') {
      const a = arg(str, j)
      const node = a && keep.get(a.value)
      if (node) { push(node); return a.end }
    }
    if (name === 'onotewidths') { const a = arg(str, j); if (a) { widths = a.value.split(',').map(Number); return a.end } }
    if (name === 'onotetint') { const a = arg(str, j)!; tint = cleanFill(a.value); return skipSpace(str, a.end) }
    if (name === 'onotelang') { const a = arg(str, j)!; language = a.value; return skipSpace(str, a.end) }
    if (name === 'title') { const a = arg(str, j); if (a) { setTitle(a.value); return a.end } }
    if (name === 'rule') {
      const w = arg(str, j)
      const h = w && arg(str, w.end)
      if (h) { push({ type: 'horizontalRule' }); return h.end }
    }
    if (name === 'hrule') { push({ type: 'horizontalRule' }); return j }
    if (name === 'newpage' || name === 'clearpage') { push({ type: 'pageBreak' }); return j }
    if (name === 'newline' || name === 'linebreak') { run.push({ type: 'hardBreak' }); return arg(str, j)?.end ?? j }
    if (name === 'includegraphics') {
      const opt = arg(str, j, '[')
      const a = arg(str, opt?.end ?? j)
      if (a) { push(imageNode(a.value, opt?.value)); return a.end }
    }
    if (name in SYMBOLS) { text(SYMBOLS[name]); return str.startsWith('{}', j) ? j + 2 : j + (str[j] === ' ' ? 1 : 0) }
    if (IGNORE.has(name)) return str.startsWith('{}', j) ? j + 2 : j

    // unknown: keep the exact source, including its arguments
    let end = j
    for (;;) {
      const open = str[end]
      if (open !== '{' && open !== '[') break
      const e = groupEnd(str, end)
      if (e < 0) break
      end = e
    }
    warnings.add(`\\${name} is not supported; it was kept as LaTeX source.`)
    text(str.slice(i, end), [...marks, { type: 'code' }])
    return end
  }

  function environment(str: string, i: number): number {
    const name = arg(str, i + 6)
    if (!name) { text('\\begin'); return i + 6 }
    const env = name.value
    const found = envEnd(str, name.end, env)
    if (!found) {
      warnings.add(`Environment "${env}" is never closed; the rest was kept as source.`)
      push(rawBlock(str.slice(i)))
      return str.length
    }
    const body = str.slice(name.end, found.bodyEnd)
    const whole = str.slice(i, found.end)
    const nested = (b: string, al: string | null = null) => blocks(b, warnings, setTitle, al, keep)

    if (MATH_ENVS.test(env)) {
      const clean = body.replace(/\\label\{[^}]*\}/g, '').trim()
      if (/^(equation\*?|displaymath)$/.test(env)) display(clean)
      else if (/^(align|flalign|eqnarray)/.test(env)) display(`\\begin{aligned}\n${clean}\n\\end{aligned}`)
      else if (/^gather/.test(env)) display(`\\begin{gathered}\n${clean}\n\\end{gathered}`)
      else display(`\\begin{multline}\n${clean}\n\\end{multline}`)
    } else if (env === 'verbatim') { push(codeBlock(body, language, tint)); language = null; tint = null }
    else if (env === 'lstlisting') {
      const opt = arg(body, 0, '[')
      const lang = opt?.value.match(/language\s*=\s*(\w+)/)?.[1]?.toLowerCase() ?? null
      push(codeBlock(body.slice(body.startsWith('[') ? opt!.end : 0), lang))
    } else if (env === 'minted') {
      const lang = arg(body, 0)
      push(codeBlock(body.slice(lang?.end ?? 0), lang?.value ?? null))
    } else if (env === 'quote' || env === 'quotation') {
      const c = nested(body)
      push({ type: 'blockquote', content: c.length ? c : [{ type: 'paragraph' }] })
    } else if (env === 'itemize' || env === 'enumerate') {
      const opt = /^\s*\[/.test(body) ? arg(body, 0, '[') : null
      const start = Number(opt?.value.match(/start\s*=\s*(\d+)/)?.[1] ?? 1)
      const items = splitItems(body.slice(opt?.end ?? 0)).map(({ label, text: t }) => {
        const c = nested(t)
        if (c[0]?.type !== 'paragraph') c.unshift({ type: 'paragraph' })
        const checked = label === '$\\boxtimes$' ? true : label === '$\\square$' ? false : null
        if (label && checked === null) warnings.add('Custom list labels are not supported.')
        if (label && checked === null) c[0].content = [{ type: 'text', text: `${label} ` }, ...(c[0].content ?? [])]
        return { type: 'listItem', attrs: { checked }, content: c }
      })
      if (items.length) push({ type: env === 'itemize' ? 'bulletList' : 'orderedList', ...(env === 'enumerate' ? { attrs: { start } } : {}), content: items })
    } else if (env === 'center' || env === 'flushright' || env === 'flushleft') {
      flush()
      out.push(...nested(body, env === 'center' ? 'center' : env === 'flushright' ? 'right' : null))
    } else if (env === 'figure') {
      const pic = body.match(/\\includegraphics\s*(\[[^\]]*\])?\s*\{([^}]*)\}/)
      const cap = body.indexOf('\\caption')
      const caption = cap >= 0 ? arg(body, cap + (body[cap + 8] === '*' ? 9 : 8))?.value ?? null : null
      const side = body.includes('\\raggedleft') ? 'right' : body.includes('\\raggedright') ? 'left' : 'center'
      const extra = body.replace(/\\includegraphics\s*(\[[^\]]*\])?\s*\{[^}]*\}|\\caption\*?\{[^}]*\}|\\label\{[^}]*\}|\\(centering|raggedleft|raggedright)|^\s*\[[^\]]*\]/g, '').trim()
      if (pic && !extra) {
        const node = imageNode(pic[2], pic[1]?.slice(1, -1))
        node.attrs = { ...node.attrs, align: side, caption: caption ? caption.replace(/\\([{}$&#_%])/g, '$1') : null }
        push(node)
      } else { warnings.add('A complex figure was kept as LaTeX source.'); push(rawBlock(whole)) }
    } else if (/^(tabular|tabularx|xltabular|longtable)$/.test(env)) {
      const table = tableNode(body, env, nested)
      if (table) {
        table.content!.forEach((row) => row.content!.forEach((cell, c) => {
          if (widths[c] > 0) cell.attrs = { ...cell.attrs, colwidth: [widths[c]] }
        }))
        widths = []
        push(table)
      }
      else { warnings.add('A table with merged cells or unusual layout was kept as LaTeX source.'); push(rawBlock(whole)) }
    } else if (env === 'table') {
      const cap = body.indexOf('\\caption')
      flush()
      out.push(...nested(body.replace(/^\s*\[[^\]]*\]/, '').replace(/\\label\{[^}]*\}/g, '').replace(/\\caption\*?\{([^{}]*)\}/g, '')))
      if (cap >= 0) { const c = arg(body, cap + (body[cap + 8] === '*' ? 9 : 8)); if (c) out.push(...nested(`\\emph{${c.value}}`)) }
    } else {
      warnings.add(`Environment "${env}" is not supported; it was kept as LaTeX source.`)
      push(rawBlock(whole))
    }
    return found.end
  }

  inline(s)
  flush()
  return out
}

const imageNode = (path: string, options = ''): PMNode => {
  const rel = options.match(/width\s*=\s*([\d.]+)\s*\\(line|text)width/)
  return {
    type: 'image',
    attrs: { src: path, alt: null, title: null, width: rel && !options.includes('max width') ? Math.round(Number(rel[1]) * 700) : null, align: null, caption: null },
  }
}

/** split at top-level \item */
function splitItems(body: string) {
  const items: { label: string | null; text: string }[] = []
  const re = /\\(begin|end)\{(itemize|enumerate|verbatim|lstlisting|minted)\}|\\item(?![a-zA-Z])/g
  let depth = 0
  let last = -1
  let label: string | null = null
  for (let m; (m = re.exec(body));) {
    if (m[1]) depth += m[1] === 'begin' ? 1 : -1
    else if (!depth) {
      if (last >= 0) items.push({ label, text: body.slice(last, m.index) })
      const opt = body[re.lastIndex] === '[' ? arg(body, re.lastIndex, '[') : null
      label = opt?.value ?? null
      last = opt?.end ?? re.lastIndex
      if (body.startsWith('{}', last)) last += 2
      re.lastIndex = last
    }
  }
  if (last >= 0) items.push({ label, text: body.slice(last) })
  return items
}

/** split on a separator that is not inside braces or math */
function split(s: string, sep: '&' | '\\\\') {
  const out: string[] = []
  let depth = 0
  let math = false
  let cur = ''
  for (let i = 0; i < s.length; i++) {
    if (!depth && !math && s.startsWith(sep, i)) { out.push(cur); cur = ''; i += sep.length - 1; continue }
    if (s[i] === '\\') { cur += s.slice(i, i + 2); i++; continue }
    if (s[i] === '{') depth++
    if (s[i] === '}') depth--
    if (s[i] === '$') math = !math
    cur += s[i]
  }
  out.push(cur)
  return out
}

function tableNode(body: string, env: string, nested: (b: string) => PMNode[]): PMNode | null {
  let rest = body
  if (env === 'tabularx' || env === 'xltabular') rest = rest.slice(arg(rest, 0)?.end ?? 0)
  const spec = arg(rest, 0)
  if (!spec) return null
  rest = rest.slice(spec.end).replace(/\\tabularnewline/g, '\\\\').replace(/\\(hline|toprule|midrule|bottomrule|endhead|endfirsthead)\b/g, '')
  if (/\\multi(column|row)/.test(rest)) return null
  const aligns = [...spec.value.matchAll(/>\{\\(centering|raggedleft|raggedright)\\arraybackslash\}X|([lcrX]|p\{[^}]*\})/g)]
    .map((m) => (m[1] === 'centering' || m[2] === 'c' ? 'center' : m[1] === 'raggedleft' || m[2] === 'r' ? 'right' : null))
  const rows = split(rest, '\\\\').map((r) => r.trim()).filter(Boolean).map((r) => split(r, '&'))
  if (!rows.length) return null
  const cols = Math.max(...rows.map((r) => r.length))
  return {
    type: 'table',
    content: rows.map((r, ri) => ({
      type: 'tableRow',
      content: Array.from({ length: cols }, (_, i) => {
        let cell = r[i]?.trim() ?? ''
        const shade = cell.match(/^\\cellcolor\[HTML\]\{([0-9A-Fa-f]{6})\}\s*/)
        const tint = shade && (Object.keys(fills) as Fill[]).find((k) => fills[k].hex.slice(1) === shade[1].toLowerCase())
        if (tint) cell = cell.slice(shade![0].length)
        const parsed = nested(cell)
        const content = parsed.flatMap((b) => (b.type === 'paragraph' ? b.content ?? [] : b.type === 'blockMath' ? [{ type: 'inlineMath', attrs: b.attrs }] : []))
        return { type: ri === 0 ? 'tableHeader' : 'tableCell', ...(tint && { attrs: { fill: tint } }), content: [{ type: 'paragraph', attrs: { textAlign: aligns[i] ?? null }, content }] }
      }),
    })),
  }
}
