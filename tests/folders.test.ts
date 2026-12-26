import { expect, test } from 'vitest'
import { folderTree } from '../src/app/folders'
import type { Folder } from '../src/data/db'
import { toHtml } from '../src/editor/render'
import { toLatex } from '../src/formats/latexExport'

const f = (id: string, parentId: string | null = null, deleted = false): Folder => ({ id, name: id, parentId, deleted, ownerId: null, dirty: 0 })
const shape = (list: Folder[]) => folderTree(list).map((r) => `${r.depth}${r.folder.id}`)

test('nests folders and never loses one to a missing parent or a loop', () => {
  expect(shape([f('b', 'a'), f('a'), f('c', 'b')])).toEqual(['0a', '1b', '2c'])
  expect(shape([f('b', 'gone'), f('x', null, true), f('y', 'x')])).toEqual(['0b', '0y'])
  expect(shape([f('a', 'b'), f('b', 'a')])).toEqual(['0a', '1b'])
})

test('renders chemistry and loads mhchem only when used', async () => {
  const doc = (latex: string) => ({ type: 'doc', content: [{ type: 'blockMath', attrs: { latex } }] })
  expect(await toHtml(doc('\\ce{H2O}'))).not.toContain('katex-error')
  expect(toLatex(doc('\\ce{H2O}'), 't', { size: 'A4', margin: 20 })).toContain('{mhchem}')
  expect(toLatex(doc('x'), 't', { size: 'A4', margin: 20 })).not.toContain('mhchem')
})
