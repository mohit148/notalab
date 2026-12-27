import { PDFDocument, degrees } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { countPages, mergePdfs } from '../src/pdf/merge'

const pdf = async (sizes: [number, number][], rotate = 0) => {
  const d = await PDFDocument.create()
  for (const s of sizes) { const p = d.addPage(s); p.drawText('x'); p.setRotation(degrees(rotate)) }
  return { name: 'a.pdf', bytes: await d.save() }
}
const sizes = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())])

describe('PDF merger', () => {
  it('keeps the listed order and original sizes', async () => {
    const [a, b] = [await pdf([[100, 200]]), await pdf([[300, 400], [500, 600]])]
    expect(await sizes(await mergePdfs([b, a], { size: 'original', orientation: 'auto', numbers: true }))).toEqual([[300, 400], [500, 600], [100, 200]])
  })
  it('resizes, respecting rotation', async () => {
    const turned = await pdf([[200, 100]], 90) // displayed as portrait
    expect(await sizes(await mergePdfs([turned], { size: 'A4', orientation: 'auto', numbers: false }))).toEqual([[595, 842]])
    expect(await sizes(await mergePdfs([turned], { size: 'Letter', orientation: 'landscape', numbers: false }))).toEqual([[792, 612]])
  })
  it('explains bad files', async () => {
    await expect(countPages(new TextEncoder().encode('hello'), 'no.pdf')).rejects.toThrow('"no.pdf" is damaged')
  })
})

describe('page order', () => {
  it('writes the chosen pages in the chosen order, across files', async () => {
    const [a, b] = [await pdf([[100, 200], [110, 210]]), await pdf([[300, 400]])]
    const order = [{ file: 0, page: 1 }, { file: 1, page: 0 }, { file: 0, page: 0 }]
    const run = (size: 'original' | 'A4') => mergePdfs([a, b], { size, orientation: 'auto', numbers: false }, undefined, order)
    expect(await sizes(await run('original'))).toEqual([[110, 210], [300, 400], [100, 200]])
    expect((await sizes(await run('A4'))).length).toBe(3)
  })
})
