import { Node } from '@tiptap/core'

/** Ends a page. On screen it shows as the gap between two sheets; in the PDF it is a real break. */
export const PageBreak = Node.create({
  name: 'pageBreak',
  group: 'block',
  atom: true,
  parseHTML: () => [{ tag: 'div[data-page-break]' }],
  renderHTML: () => ['div', { 'data-page-break': '', class: 'page-break' }],
})
