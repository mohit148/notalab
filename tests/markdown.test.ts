import { describe, expect, it } from 'vitest'
import { findProblems, parseMarkdown, toMarkdown } from '../src/doc/markdown'
import type { PMNode } from '../src/doc/types'

const stable = (md: string) => {
  const a = parseMarkdown(md)
  const out = toMarkdown(a)
  expect(parseMarkdown(out)).toEqual(a)
  expect(toMarkdown(parseMarkdown(out))).toBe(out)
  return { doc: a, out }
}
const p = (...content: PMNode[]): PMNode => ({ type: 'paragraph', attrs: { textAlign: null }, content })
const t = (text: string, ...marks: string[]): PMNode =>
  ({ type: 'text', text, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) })
const roundDoc = (...content: PMNode[]) => {
  const md = toMarkdown({ type: 'doc', content })
  return { md, doc: parseMarkdown(md) }
}

describe('round trip from source', () => {
  const cases: Record<string, string> = {
    headings: '# A\n\n## B\n\ntext **bold** *it* ~~no~~ `c` :u[under]',
    math: 'Inline $a_i^2$ here.\n\n$$\n\\mathbf{a}\\cdot\\mathbf{b}=\\sum_{i=1}^{n} a_i b_i\n$$',
    aligned: '$$\n\\begin{aligned}\nx &= 1 \\\\\ny &= 2\n\\end{aligned}\n$$',
    lists: '- a\n- b\n  - c\n\n1. one\n2. two\n\n- [ ] todo\n- [x] done',
    table: '| a | b |\n| :-- | --: |\n| $x$ | **y** |\n| p \\| q |  |',
    widths: ':::table{widths="120,0"}\n| a | b |\n| - | - |\n| 1 | 2 |\n:::',
    code: '```python\nprint("$$ not math")\n```',
    quote: '> quoted\n>\n> $$\n> x\n> $$',
    links: '[site](https://example.com "T") and [ref][r]\n\n[r]: https://example.org',
    images: '![alt](https://example.com/a.png)\n\n::image{src="asset:1" width="300" align="center" caption="Figure \\"1\\""}',
    align: ':::align{to="center"}\n# Title\n\nbody\n:::',
    html: 'a\n\n<div>\n  <b>kept</b>\n</div>\n\nb',
    footnote: 'note[^1]\n\n[^1]: the note',
    colons: 'Meet at 10:am, ratio a:b, :smile: ::nope',
    dollars: 'It costs \\$5 and \\$10.',
    rule: 'a\n\n---\n\nb',
    break: 'a\\\nb',
  }
  for (const [name, md] of Object.entries(cases)) it(name, () => { stable(md) })

  it('keeps unsupported syntax verbatim', () => {
    expect(stable(cases.html).out).toContain('<div>\n  <b>kept</b>\n</div>')
    expect(stable(cases.footnote).out).toContain('the note')
  })
  it('does not turn a colon into a directive', () => {
    expect(JSON.stringify(stable(cases.colons).doc)).toContain('Meet at 10:am')
  })
})

describe('round trip from the visual editor', () => {
  it('escapes literal markup typed as text', () => {
    for (const s of ['# not heading', '1. not list', '- nope', '$5 and $6', '*stars* _u_', ':u[x]', '```', '$$', '<b>x</b>', '| a |', '[a](b)', '> q', ':::align', 'a ~~b~~']) {
      const { doc, md } = roundDoc(p(t(s)))
      expect(doc.content, md).toEqual([p(t(s))])
    }
  })
  it('keeps overlapping marks', () => {
    const para = p(t('a ', 'bold'), t('both', 'bold', 'italic'), t(' i', 'italic'), t(' u', 'underline', 'strike'))
    expect(roundDoc(para).doc.content).toEqual([para])
  })
  it('keeps formatting that ends in a space', () => {
    const para = p(t('bold ', 'bold'), t('plain'))
    expect(roundDoc(para).doc.content).toEqual([para])
  })
  it('keeps math next to text', () => {
    const para = p(t('x'), { type: 'inlineMath', attrs: { latex: 'y' } }, t('z'))
    expect(roundDoc(para).doc.content).toEqual([para])
  })
  it('keeps a code block containing fences', () => {
    const code: PMNode = { type: 'codeBlock', attrs: { language: 'markdown' }, content: [t('```\nx\n```')] }
    expect(roundDoc(code).doc.content).toEqual([code])
  })
})

describe('draft problems', () => {
  it('flags unclosed blocks only', () => {
    expect(findProblems('$$\nx')).toHaveLength(1)
    expect(findProblems('```\nx')).toHaveLength(1)
    expect(findProblems(':::align{to=center}\nx')).toHaveLength(1)
    expect(findProblems('$$\nx\n$$\n\n```\n$$\n```\n\n$$ y $$\n\n:::align{to=right}\na\n:::')).toEqual([])
  })
})
