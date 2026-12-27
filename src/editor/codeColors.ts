import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Node } from '@tiptap/pm/model'
import { tokens } from './highlight'

const key = new PluginKey<DecorationSet>('codeColors')

async function decorate(doc: Node, dark: boolean) {
  const blocks: { node: Node; pos: number }[] = []
  doc.descendants((node, pos) => { if (node.type.name === 'codeBlock') blocks.push({ node, pos }) })
  const all = await Promise.all(blocks.map(async ({ node, pos }) =>
    (await tokens(node.textContent, node.attrs.language, dark)).map((t) =>
      Decoration.inline(pos + 1 + t.from, pos + 1 + t.to, { style: `color:${t.color}` }))))
  return DecorationSet.create(doc, all.flat())
}

export const CodeColors = Extension.create({
  name: 'codeColors',
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key,
      state: {
        init: () => DecorationSet.empty,
        apply: (tr, old) => tr.getMeta(key) ?? old.map(tr.mapping, tr.doc),
      },
      props: { decorations: (state) => key.getState(state) },
      view: (view) => {
        // the page's own colour decides, then the app theme
        const isDark = () => {
          const tone = view.dom.closest<HTMLElement>('.sheet')?.dataset.tone
          return tone ? tone === 'dark' : document.documentElement.dataset.theme === 'dark'
        }
        let run = 0
        const refresh = () => {
          const id = ++run
          const doc = view.state.doc
          void decorate(doc, isDark()).then((set) => {
            if (id === run && !view.isDestroyed && view.state.doc === doc) view.dispatch(view.state.tr.setMeta(key, set))
          })
        }
        const theme = new MutationObserver(refresh)
        theme.observe(document.documentElement, { attributeFilter: ['data-theme', 'data-tone'], subtree: true })
        // once the editor is on the page its sheet can be asked about
        requestAnimationFrame(refresh)
        return {
          update: (v, prev) => { if (!v.state.doc.eq(prev.doc)) refresh() },
          destroy: () => { run++; theme.disconnect() },
        }
      },
    })]
  },
})
