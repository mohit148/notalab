import { Extension, Node, mergeAttributes, textblockTypeInputRule, InputRule } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { ListItem } from '@tiptap/extension-list'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { TextAlign } from '@tiptap/extension-text-align'
import { CodeBlock } from '@tiptap/extension-code-block'
import { Plugin } from '@tiptap/pm/state'
import { PageBreak } from './pageBreak'
import katex from './katex'
import { ImageNode } from './image'
import { Attachment } from './attachment'
import { CodeColors } from './codeColors'
import { requestEquation } from './bridge'
import { languages } from './highlight'
import { toast } from '../ui/notify'

export const renderMath = (el: HTMLElement, latex: string, block: boolean) =>
  katex.render(latex || '\\square', el, { displayMode: block, throwOnError: false, trust: false })

const mathNode = (name: 'inlineMath' | 'blockMath', block: boolean) =>
  Node.create({
    name,
    group: block ? 'block' : 'inline',
    inline: !block,
    atom: true,
    draggable: true,
    addAttributes: () => ({
      latex: { default: '', parseHTML: (e) => e.getAttribute('data-latex'), renderHTML: (a) => ({ 'data-latex': a.latex }) },
    }),
    parseHTML: () => [{ tag: `${block ? 'div' : 'span'}[data-math="${name}"]` }],
    renderHTML: ({ HTMLAttributes }) => [block ? 'div' : 'span', mergeAttributes(HTMLAttributes, { 'data-math': name })],
    renderText: ({ node }) => (block ? `$$\n${node.attrs.latex}\n$$` : `$${node.attrs.latex}$`),
    addNodeView() {
      return ({ node, getPos, editor }) => {
        let current = node
        const dom = document.createElement(block ? 'div' : 'span')
        dom.className = block ? 'math math-block' : 'math'
        dom.title = 'Click to edit equation'
        renderMath(dom, node.attrs.latex, block)
        dom.addEventListener('click', () =>
          requestEquation({
            latex: current.attrs.latex,
            block,
            apply: (latex) => {
              const pos = getPos()
              if (pos === undefined || latex === current.attrs.latex) return
              editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { latex }))
            },
          }))
        return {
          dom,
          update: (n) => {
            if (n.type !== current.type) return false
            if (n.attrs.latex !== current.attrs.latex) renderMath(dom, n.attrs.latex, block)
            current = n
            return true
          },
          ignoreMutation: () => true,
        }
      }
    },
    addInputRules() {
      if (block) return []
      return [new InputRule({
        // typing $x^2$ turns into an equation; "$5 and $" does not
        find: /(?<![$\\])\$([^$\s](?:[^$]*[^$\s\\])?)\$$/,
        handler: ({ state, range, match }) => {
          state.tr.replaceWith(range.from, range.to, this.type.create({ latex: match[1] }))
        },
      })]
    },
  })

/** Markdown the editor has no element for (HTML, footnotes): shown and kept as text. */
const RawBlock = Node.create({
  name: 'rawBlock',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,
  parseHTML: () => [{ tag: 'pre[data-raw]', priority: 100, preserveWhitespace: 'full' }],
  renderHTML: () => ['pre', { 'data-raw': '', class: 'raw', title: 'Source kept as written' }, ['code', 0]],
})

const TaskItem = ListItem.extend({
  addAttributes() {
    return {
      checked: {
        default: null,
        parseHTML: (e) => (e.hasAttribute('data-checked') ? e.getAttribute('data-checked') === 'true' : null),
        renderHTML: (a) => (a.checked === null ? {} : { 'data-checked': String(a.checked) }),
      },
    }
  },
})

/** Markdown tables always have exactly one header row, so keep the document that way. */
const TableShape = Extension.create({
  name: 'tableShape',
  addProseMirrorPlugins() {
    return [new Plugin({
      appendTransaction: (trs, _old, state) => {
        if (!trs.some((t) => t.docChanged)) return null
        const tr = state.tr
        const { tableHeader, tableCell } = state.schema.nodes
        state.doc.descendants((table, pos) => {
          if (table.type.name !== 'table') return
          table.forEach((row, rowOffset, r) => {
            row.forEach((cell, cellOffset) => {
              const want = r === 0 ? tableHeader : tableCell
              if (cell.type !== want) tr.setNodeMarkup(pos + 1 + rowOffset + 1 + cellOffset, want, cell.attrs)
            })
          })
          return false
        })
        return tr.docChanged ? tr : null
      },
    })]
  },
})

const icon = (paths: string) => `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`
const copyIcon = icon('<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>')
const doneIcon = icon('<path d="M20 6 9 17l-5-5"/>')

const Code = CodeBlock.extend({
  addCommands() {
    return {
      ...this.parent?.(),
      // code blocks hold only text, so equations become their $source$ instead of vanishing
      toggleCodeBlock: (attributes) => ({ chain }) => chain()
        .command(({ tr, state }) => {
          const { $from, $to } = tr.selection
          if ($from.parent.type.name === 'codeBlock' || !$from.parent.isTextblock || !$to.parent.isTextblock) return true
          const found: { pos: number; size: number; text: string }[] = []
          tr.doc.nodesBetween($from.start(), $to.end(), (n, pos) => {
            if (n.type.name === 'inlineMath') found.push({ pos, size: n.nodeSize, text: `$${n.attrs.latex}$` })
            if (n.type.name === 'hardBreak') found.push({ pos, size: n.nodeSize, text: '\n' })
          })
          for (const f of found.reverse()) tr.replaceWith(f.pos, f.pos + f.size, state.schema.text(f.text))
          return true
        })
        .toggleNode('codeBlock', 'paragraph', attributes)
        .run(),
    }
  },
  addNodeView() {
    return ({ node, getPos, editor }) => {
      let current = node
      const dom = document.createElement('div')
      dom.className = 'code-block'
      const bar = document.createElement('div')
      bar.className = 'code-bar'
      bar.contentEditable = 'false'
      const select = document.createElement('select')
      select.setAttribute('aria-label', 'Code language')
      const paint = () => {
        const lang = current.attrs.language ?? ''
        select.replaceChildren(new Option('Plain text', ''), ...[...new Set([...languages, ...(lang ? [lang] : [])])].map((l) => new Option(l, l)))
        select.value = lang
      }
      select.addEventListener('change', () => {
        const pos = getPos()
        if (pos !== undefined) editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, language: select.value || null }))
      })
      // copying is the only action here: duplicate and delete live in the block controls
      const copy = document.createElement('button')
      copy.type = 'button'
      copy.title = 'Copy code'
      copy.setAttribute('aria-label', 'Copy code')
      copy.innerHTML = copyIcon
      copy.addEventListener('click', () => void navigator.clipboard.writeText(current.textContent).then(
        () => { copy.innerHTML = doneIcon; setTimeout(() => { copy.innerHTML = copyIcon }, 1500) },
        () => toast('Could not access the clipboard.', 'error')))
      bar.append(select, copy)
      const pre = document.createElement('pre')
      const code = document.createElement('code')
      pre.append(code)
      dom.append(bar, pre)
      paint()
      return {
        dom,
        contentDOM: code,
        update: (n) => {
          if (n.type !== current.type) return false
          const changed = n.attrs.language !== current.attrs.language
          current = n
          if (changed) paint()
          return true
        },
        stopEvent: (e) => bar.contains(e.target as globalThis.Node),
        ignoreMutation: (m) => !code.contains(m.target),
      }
    }
  },
  addInputRules() {
    return [textblockTypeInputRule({ find: /^```([\w+#-]*)[\s\n]$/, type: this.type, getAttributes: (m) => ({ language: m[1] || null }) })]
  },
})

export const extensions = [
  StarterKit.configure({
    codeBlock: false,
    listItem: false,
    trailingNode: false,
    link: { openOnClick: false, protocols: ['http', 'https', 'mailto'] },
  }),
  TaskItem,
  Code,
  CodeColors,
  TextAlign.configure({ types: ['heading', 'paragraph'], defaultAlignment: null as unknown as string }),
  Table.configure({ resizable: true }),
  TableRow,
  // one paragraph per cell: anything richer cannot be written as a Markdown table
  TableHeader.extend({ content: 'paragraph' }),
  TableCell.extend({ content: 'paragraph' }),
  TableShape,
  ImageNode,
  mathNode('inlineMath', false),
  mathNode('blockMath', true),
  RawBlock,
  Attachment,
  PageBreak,
]
