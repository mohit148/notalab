import { Node } from '@tiptap/core'
import { formatBytes, openAttachment } from '../data/assets'
import { toast } from '../ui/notify'

export const Attachment = Node.create({
  name: 'attachment',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes: () => ({ src: { default: '' }, name: { default: 'attachment' }, size: { default: 0 } }),
  parseHTML: () => [{ tag: 'div[data-attachment]' }],
  renderHTML: ({ node }) => ['div', { 'data-attachment': '', src: node.attrs.src, name: node.attrs.name, size: node.attrs.size }],
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement('div')
      dom.className = 'attachment-card'
      const label = document.createElement('span')
      label.textContent = `📄 ${node.attrs.name} · ${formatBytes(node.attrs.size)}`
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = 'Download'
      button.addEventListener('click', () => openAttachment(node.attrs.src).catch((e) => toast(e.message, 'error')))
      dom.append(label, button)
      return { dom, stopEvent: (e) => e.target === button, ignoreMutation: () => true }
    }
  },
})
