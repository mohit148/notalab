/** Text colour and highlight. Only plain #rrggbb values are ever kept. */
import { Mark, mergeAttributes } from '@tiptap/core'
import { cleanHex, inkOn } from '../doc/colors'

const colorMark = (name: 'highlight' | 'textColor', tag: string, read: (e: HTMLElement) => string, style: (hex: string) => string) =>
  Mark.create({
    name,
    addAttributes() {
      return { color: { default: null, parseHTML: (e: HTMLElement) => cleanHex(read(e)), renderHTML: () => ({}) } }
    },
    parseHTML() {
      return [{ tag: `${tag}[data-${name.toLowerCase()}]`, getAttrs: (e) => (cleanHex(read(e as HTMLElement)) ? null : false) }]
    },
    renderHTML({ mark, HTMLAttributes }) {
      const hex = cleanHex(mark.attrs.color)
      return [tag, mergeAttributes(HTMLAttributes, hex ? { [`data-${name.toLowerCase()}`]: hex, style: style(hex) } : {}), 0]
    },
  })

export const Highlight = colorMark('highlight', 'mark', (e) => e.getAttribute('data-highlight') ?? '', (hex) => `background-color: ${hex}; color: ${inkOn(hex)}`)
export const TextColor = colorMark('textColor', 'span', (e) => e.getAttribute('data-textcolor') ?? '', (hex) => `color: ${hex}`)
