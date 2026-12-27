import { Node, mergeAttributes } from '@tiptap/core'
import { resolveSrc } from '../data/assets'

/** Block image with width, alignment and caption. Drag the corner handle to resize. */
export const ImageNode = Node.create({
  name: 'image',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes: () => ({
    src: { default: '' }, alt: { default: null }, title: { default: null },
    width: { default: null }, align: { default: null }, caption: { default: null },
  }),
  parseHTML: () => [{
    tag: 'img[src]',
    getAttrs: (e) => {
      // (assets may also be relative paths while importing)
      const src = (e as HTMLElement).getAttribute('src') ?? ''
      return /^(https?:|asset:|data:image\/)/.test(src) ? { src } : false
    },
  }],
  renderHTML: ({ HTMLAttributes }) => ['img', mergeAttributes(HTMLAttributes)],
  addNodeView() {
    return ({ node, getPos, editor }) => {
      let current = node
      const dom = document.createElement('figure')
      const frame = document.createElement('div')
      const img = document.createElement('img')
      const handle = document.createElement('span')
      const caption = document.createElement('figcaption')
      frame.className = 'img-frame'
      handle.className = 'resize-handle'
      frame.append(img, handle)
      dom.append(frame, caption)

      const paint = async () => {
        const a = current.attrs
        dom.dataset.align = a.align ?? ''
        img.alt = a.alt ?? ''
        img.style.width = a.width ? `${a.width}px` : ''
        caption.textContent = a.caption ?? ''
        const url = await resolveSrc(a.src)
        if (img.getAttribute('src') !== url) img.src = url
      }
      handle.addEventListener('pointerdown', (e) => {
        e.preventDefault()
        e.stopPropagation()
        const startX = e.clientX
        const startW = img.getBoundingClientRect().width
        let width = startW
        const move = (m: PointerEvent) => {
          width = Math.max(40, Math.round(startW + m.clientX - startX))
          img.style.width = `${width}px`
        }
        const up = () => {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', up)
          const pos = getPos()
          if (pos !== undefined)
            editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, width: Math.round(width) }))
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
      })
      void paint()
      return {
        dom,
        update: (n) => {
          if (n.type !== current.type) return false
          current = n
          void paint()
          return true
        },
        stopEvent: (e) => e.target === handle,
        ignoreMutation: () => true,
      }
    }
  },
})
