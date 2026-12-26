import 'fake-indexeddb/auto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { strToU8, unzipSync, zipSync } from 'fflate'
import Dexie from 'dexie'
import { describe, expect, it } from 'vitest'
import { parseMarkdown, toMarkdown } from '../src/doc/markdown'
import { NoteDB, db } from '../src/data/db'
import { exportOnote, exportZip, importFile } from '../src/formats/files'
import { unpackOnote } from '../src/formats/onote'
import { parseLatex } from '../src/formats/latexImport'
import { toLatex } from '../src/formats/latexExport'
import { walk } from '../src/formats/onote'

// 1x1 PNG
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))

const sample = `# Linear Algebra

Area $\\pi r^2$, **bold** *italic* :u[under] ~~gone~~ \`a_b\` [site](https://example.com/a_b?x=1#y)

:::align{to="center"}
Centred 50% & more {braces} \\\\ back^slash
:::

$$
\\begin{aligned}
a &= b \\\\
c &= d
\\end{aligned}
$$

> quoted

- one
- two
  1. nested

- [x] done
- [ ] todo

\`\`\`python
print("100% $x$")
\`\`\`

| Property | Expression |
| :--: | --: |
| Commutative | $a \\cdot b$ |
| Pipe \\| and \\& | x |

---

::image{src="asset:pic" width="350" align="center" caption="Figure 1"}
`

const make = async () => {
  await db.assets.put({ id: 'pic', blob: new Blob([PNG], { type: 'image/png' }), name: 'pic.png', uploadedTo: [] })
  return {
    id: crypto.randomUUID(), title: 'Linear Algebra', content: parseMarkdown(sample), page: { size: 'A4' as const, margin: 20 },
    folderId: null, starred: true, trashedAt: null, createdAt: 1000, updatedAt: 2000, schemaVersion: 1,
  }
}
const types = (md: ReturnType<typeof parseMarkdown>) => {
  const out: string[] = []
  walk(md, (n) => { if (n.type !== 'text') out.push(n.type) })
  return out
}

describe('.onote', () => {
  it('has the documented layout and restores the document exactly', async () => {
    const doc = await make()
    const bytes = await exportOnote(doc)
    expect(Object.keys(unzipSync(bytes)).sort()).toEqual(['assets/file-1.png', 'content.md', 'document.json', 'equations.tex', 'manifest.json'])
    const { id } = await importFile(new File([bytes as BlobPart], 'x.onote'))
    const got = (await db.docs.get(id))!
    expect(id).toBe(doc.id)
    expect({ ...got.content }).toBeTruthy()
    expect(toMarkdown(got.content).replace(/asset:[\w-]+/, 'asset:pic')).toBe(toMarkdown(doc.content))
    expect([got.title, got.starred, got.createdAt]).toEqual(['Linear Algebra', true, 1000])
    // importing again must not overwrite the first
    const again = await importFile(new File([bytes as BlobPart], 'x.onote'))
    expect(again.id).not.toBe(id)
  })
  it('rejects damaged, foreign and newer files', async () => {
    const bad = (files: Record<string, string>) => () => unpackOnote(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))))
    expect(() => unpackOnote(new Uint8Array([1, 2, 3]))).toThrow('damaged')
    expect(bad({ 'a.txt': 'x' })).toThrow('manifest.json is missing')
    expect(bad({ 'manifest.json': '{"format":"OpenNote","formatVersion":9}' })).toThrow('Update notalab.')
    await expect(importFile(new File([zipSync({
      'manifest.json': strToU8('{"format":"OpenNote","formatVersion":1,"assets":[]}'),
      'document.json': strToU8('{"content":{"type":"doc","content":[{"type":"evil"}]}}'),
    }) as BlobPart], 'e.onote'))).rejects.toThrow('damaged')
  })
})

describe('LaTeX', () => {
  it('survives export and re-import', async () => {
    const doc = await make()
    const tex = toLatex(doc.content, doc.title, doc.page)
    const r = parseLatex(tex)
    expect(r.warnings).toEqual([])
    expect(r.title).toBe('Linear Algebra')
    expect(types(r.doc)).toEqual(types(doc.content))
    const text = JSON.stringify(r.doc)
    for (const s of ['50% & more {braces}', 'back^slash', 'https://example.com/a_b?x=1#y', 'print(\\"100% $x$\\")', 'Pipe | and &']) expect(text).toContain(s.trim())
  })
  it('imports a hand-written document and reports what it cannot convert', () => {
    const r = parseLatex(`\\documentclass{article}\\title{My Paper}\\begin{document}\\maketitle
\\section{Intro} % comment
Text with \\textbf{bold $x$} and \\cite{knuth} here.
\\begin{equation}\\label{e} E = mc^2 \\end{equation}
\\begin{itemize}\\item A \\item B\\end{itemize}
\\begin{tikzpicture}\\draw (0,0);\\end{tikzpicture}
\\end{document}`)
    expect(r.title).toBe('My Paper')
    expect(types(r.doc)).toEqual(expect.arrayContaining(['heading', 'inlineMath', 'blockMath', 'bulletList', 'rawBlock']))
    expect(JSON.stringify(r.doc)).toContain('\\\\cite{knuth}')
    expect(JSON.stringify(r.doc)).toContain('\\\\draw (0,0);')
    expect(r.warnings.join()).toMatch(/cite.*tikzpicture/s)
  })
  it('never drops text, even for broken input', () => {
    for (const s of ['\\begin{foo} KEEP', 'a $ KEEP', '\\textbf{KEEP', 'x \\unknown[a]{KEEP}', '\\begin{tabular}{cc} \\multicolumn{2}{c}{KEEP} \\end{tabular}'])
      expect(JSON.stringify(parseLatex(s).doc), s).toContain('KEEP')
  })
  it('compiles with pdfLaTeX', async () => {
    let zip: Record<string, Uint8Array>
    try { execFileSync('pdflatex', ['--version']) } catch { return }
    zip = unzipSync(await exportZip(await make(), 'latex'))
    const dir = '/tmp/opennote-tex'
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(`${dir}/assets`, { recursive: true })
    for (const [name, data] of Object.entries(zip)) writeFileSync(`${dir}/${name}`, data)
    // some minimal TeX installs lack ulem; stand in for it so the rest is still checked
    try { execFileSync('kpsewhich', ['ulem.sty']) } catch { writeFileSync(`${dir}/ulem.sty`, '\\DeclareOption*{}\\ProcessOptions\\newcommand\\uline[1]{\\underline{#1}}\\newcommand\\sout[1]{#1}\n') }
    const log = (() => {
      try { return execFileSync('pdflatex', ['-interaction=nonstopmode', '-halt-on-error', 'main.tex'], { cwd: dir }).toString() }
      catch (e: any) { return 'FAILED\n' + e.stdout.toString().split('\n').filter((l: string, i: number, a: string[]) => l.startsWith('!') || a[i - 1]?.startsWith('!') || a[i - 2]?.startsWith('!')).join('\n') }
    })()
    expect(log).not.toContain('FAILED')
  }, 60000)
  it('round-trips the source ZIP', async () => {
    const bytes = await exportZip(await make(), 'source')
    expect(Object.keys(unzipSync(bytes)).sort()).toEqual(['assets/file-1.png', 'content.md', 'main.tex'])
    const r = await importFile(new File([bytes as BlobPart], 'Algebra.zip'))
    expect(r.warnings).toEqual([])
    expect(JSON.stringify((await db.docs.get(r.id))!.content)).toContain('"src":"asset:')
  })
})

describe('upgrade from the first version', () => {
  it('keeps documents, folders and images', async () => {
    const old = new Dexie('upgrade-test')
    old.version(1).stores({ docs: 'id, folderId, updatedAt, dirty', folders: 'id, dirty', assets: 'id, uploaded' })
    const content = parseMarkdown('# Keep me')
    await old.table('docs').add({ id: 'd', ownerId: 'u1', title: 'Old', content, updatedAt: 5, dirty: 0, version: 3, rev: 2, deleted: false })
    await old.table('folders').add({ id: 'f', name: 'Math' })
    await old.table('assets').add({ id: 'a', blob: new Blob(['x']), uploaded: 1 })
    old.close()
    const now = new NoteDB('upgrade-test')
    expect(await now.docs.get('d')).toMatchObject({ title: 'Old', content, version: 3, starred: false, trashedAt: null, createdAt: 5 })
    expect((await now.folders.get('f'))!.name).toBe('Math')
    expect((await now.assets.get('a'))!.uploadedTo).toEqual(['u1'])
  })
})

describe('code block conversion', () => {
  it('keeps inline equations as source', async () => {
    const { Editor } = await import('@tiptap/core')
    const { extensions } = await import('../src/editor/extensions')
    const editor = new Editor({ element: null, extensions, content: parseMarkdown('Dot $a\\cdot b$ here') })
    editor.commands.setTextSelection(2)
    editor.commands.toggleCodeBlock()
    expect(toMarkdown(editor.getJSON() as never)).toContain('Dot $a\\cdot b$ here')
    editor.destroy()
  })
})
