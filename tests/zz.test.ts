import { it, expect } from 'vitest'
import { parseMarkdown } from '../src/doc/markdown'
import { parseLatex } from '../src/formats/latexImport'
import { toLatex } from '../src/formats/latexExport'
it('rt', () => {
  const md = `# H1\n\n##### H5\n\nA $x_1$ **b** *i* :u[u] ~~s~~ \`c_d\` **bold [link](https://a.com/x%20y#z) end** "q" -- --- \\\` 'a' ^ ~ < > | 100%\\\nnext\n\n:::align{to="right"}\nR\n:::\n\n$$\na=b % c\n$$\n\n> q\n\n- one\n\n  two para\n- [x] d\n\n3. three\n\n\`\`\`js\n  x % 1\n\n\\end{x}\n\`\`\`\n\n:::table{widths="120,0"}\n| a | b |\n| :-: | --: |\n| $x$ | |\n:::\n\n---\n\n::pagebreak\n\n::image{src="asset:p" width="333" align="left" caption="Fig {1} & 50%" alt="alt"}\n\n::image{src="https://a.com/i%20.png"}\n\n::attachment{src="asset:q" name="a_b.pdf" size="12"}\n\n<div>html</div>\n`
  const a = parseMarkdown(md)
  const b = parseLatex(toLatex(a, 't', { size: 'A4', margin: 20 }))
  console.log(b.warnings)
  const n = Math.max(a.content!.length, b.doc.content!.length)
  for (let i = 0; i < n; i++) { const x = JSON.stringify(a.content![i]), y = JSON.stringify(b.doc.content![i]); if (x !== y) console.log('A', x, '\nB', y) }
})
