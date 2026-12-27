import { describe, expect, it } from 'vitest'
import { parseMarkdown, toMarkdown } from '../src/doc/markdown'
import { welcomeMarkdown } from '../src/doc/welcome'
import { fromLatexSource, keptBlocks, toLatexSource } from '../src/formats/source'
import { toLatex } from '../src/formats/latexExport'
import { cleanPage } from '../src/data/db'
import type { PMNode } from '../src/doc/types'
import { capWidths } from '../src/editor/extensions'

const colours = (n: PMNode, out: string[] = []) => {
  if (n.attrs?.fill) out.push(`${n.type}:${n.attrs.fill}`)
  n.content?.forEach((c) => colours(c, out))
  return out
}

describe('colours', () => {
  const doc = parseMarkdown(welcomeMarkdown)

  it('reads and writes cell and code block colours in Markdown', () => {
    expect(colours(doc)).toEqual(['tableHeader:blue', 'tableHeader:blue', 'tableHeader:blue', 'tableCell:green', 'tableCell:yellow', 'codeBlock:blue'])
    expect(colours(parseMarkdown(toMarkdown(doc)))).toEqual(colours(doc))
  })

  it('keeps them through LaTeX source', () => {
    const back = fromLatexSource(toLatexSource(doc), keptBlocks(doc))
    expect(back.warnings).toEqual([])
    expect(colours(back.doc)).toEqual(colours(doc))
  })

  it('keeps a tint on a block with no language', () => {
    const plain: PMNode = { type: 'doc', content: [{ type: 'codeBlock', attrs: { language: null, fill: 'red' }, content: [{ type: 'text', text: 'x' }] }] }
    expect(parseMarkdown(toMarkdown(plain)).content![0].attrs).toEqual({ language: null, fill: 'red' })
  })

  it('writes page colour to LaTeX and drops unknown colours', () => {
    expect(toLatex(doc, 't', { size: 'A4', margin: 20, color: 'midnight' })).toContain('\\pagecolor[HTML]{171D2B}')
    expect(cleanPage({ color: 'url(x)' as never })).not.toHaveProperty('color')
    expect(cleanPage({ color: 'cream' }).color).toBe('cream')
  })
})

describe('column widths', () => {
  it('stops a dragged column before the others are squeezed', () => {
    expect(capWidths([900, 0, 0], [0, 0, 0], 554)).toEqual([374, 0, 0])
    expect(capWidths([200, 0, 0], [0, 0, 0], 554)).toEqual([200, 0, 0])
    expect(capWidths([300, 300, 300], [300, 300, 300], 600)).toEqual([200, 200, 200])
  })
})

describe('text colours', () => {
  const src = 'A :color[red]{c="#d92d20"} and :mark[lit **bold** $x$]{c="#fff1b3"} word, at 10:30.'
  const marks = (n: PMNode) => JSON.stringify(n.content![0].content!.flatMap((t) => (t.marks ?? []).filter((m) => m.type === 'textColor' || m.type === 'highlight').map((m) => [m.type, m.attrs!.color, t.text ?? t.attrs!.latex])))

  it('round-trips through Markdown and LaTeX', () => {
    const doc = parseMarkdown(src)
    expect(marks(doc)).toContain('textColor')
    expect(marks(parseMarkdown(toMarkdown(doc)))).toBe(marks(doc))
    const back = fromLatexSource(toLatexSource(doc), keptBlocks(doc))
    expect(back.warnings).toEqual([])
    expect(marks(back.doc)).toBe(marks(doc))
    expect(toLatex(doc, 't', { size: 'A4', margin: 20 })).toContain('\\usepackage[table]{xcolor}')
  })
})
