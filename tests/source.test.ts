import { describe, expect, it } from 'vitest'
import { parseMarkdown, toMarkdown } from '../src/doc/markdown'
import { findLatexProblems, fromLatexSource, isLatex, keptBlocks, toLatexSource } from '../src/formats/source'

const rich = `# Title

Some **bold**, *italic*, ~~struck~~, :u[under], \`code_x\` and $a_1$, a [link](https://x.org) with 50% & #1 {braces} $\\$$.

:::align{to=center}
## Centred
:::

- [x] done
- [ ] open

3. three
4. four

> quoted

$$
\\int_0^1 x\\,dx
$$

\`\`\`python
print("$$ not math $$")
\`\`\`

| a | b |
| - | -: |
| $x$ | 2 |

:::table{widths="120,200"}
| c | d |
| - | - |
| 1 | 2 |
:::

##### Deep

::image{src="data:image/png;base64,AAAA" width="320" align="center" caption="Fig"}

::attachment{src="data:application/pdf;base64,AAAA" name="a.pdf" size="3"}

::pagebreak

---
`

describe('source view', () => {
  it('round-trips a document through LaTeX without losing anything', () => {
    const doc = parseMarkdown(rich)
    const tex = toLatexSource(doc)
    expect(findLatexProblems(tex)).toEqual([])
    expect(tex).not.toContain('base64')
    const back = fromLatexSource(tex, keptBlocks(doc))
    expect(back.warnings).toEqual([])
    expect(toMarkdown(back.doc)).toBe(toMarkdown(doc))
  })

  it('reads every common way of writing math in Markdown', () => {
    const types = (s: string) => parseMarkdown(s).content!.map((n) => n.type)
    for (const s of ['$$x^2$$', '$$\nx^2\n$$', '$$ x^2\ny $$', '\\[ x^2 \\]', '\\begin{align}\na &= b\n\\end{align}'])
      expect(types(s), s).toEqual(['blockMath'])
    expect(parseMarkdown('\\(x^2\\) and $y$').content![0].content!.filter((n) => n.type === 'inlineMath')).toHaveLength(2)
    expect(types('```\n$$x$$\n```')).toEqual(['codeBlock'])
    expect(parseMarkdown('`\\(x\\)`').content![0].content![0].text).toBe('\\(x\\)')
  })

  it('tells LaTeX from Markdown with math', () => {
    expect(isLatex('\\section{A}\ntext')).toBe(true)
    expect(isLatex('\\documentclass{article}')).toBe(true)
    expect(isLatex('# A\n\n\\begin{align}\na\n\\end{align}')).toBe(false)
    expect(isLatex('```latex\n\\begin{document}\n```')).toBe(false)
  })

  it('holds back unfinished LaTeX', () => {
    expect(findLatexProblems('\\begin{itemize}\n\\item a')).toHaveLength(1)
    expect(findLatexProblems('a $x')).toHaveLength(1)
    expect(findLatexProblems('\\textbf{a')).toHaveLength(1)
    expect(findLatexProblems('50\\% \\$5 \\\\ % {')).toEqual([])
  })
})
