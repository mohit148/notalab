import { expect, test } from 'vitest'
import { parseMarkdown, toMarkdown } from '../src/doc/markdown'
import { toHtml } from '../src/editor/render'
import { toLatex } from '../src/formats/latexExport'
import { parseLatex } from '../src/formats/latexImport'

test('page breaks survive Markdown and LaTeX and reach the PDF', async () => {
  const doc = parseMarkdown('one\n\n::pagebreak\n\ntwo')
  expect(doc.content!.map((n) => n.type)).toEqual(['paragraph', 'pageBreak', 'paragraph'])
  expect(toMarkdown(doc)).toContain('::pagebreak')
  expect(await toHtml(doc)).toContain('class="page-break"')
  const tex = toLatex(doc, 't', { size: 'A4', margin: 20 })
  expect(tex).toContain('\\newpage')
  const back = parseLatex(tex)
  expect(JSON.stringify(back)).toContain('pageBreak')
})
