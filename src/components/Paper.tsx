import { forwardRef, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type HTMLAttributes } from 'react'
import { paperSizes, type PageSettings } from '../data/db'
import { pageColors } from '../doc/colors'

const px = (mm: number) => (mm * 96) / 25.4

/**
 * Stretches each page to paper height. The result is a style sheet rather than
 * changes to the elements, because ProseMirror owns the editor's DOM.
 */
function pageCss(sheet: HTMLElement, id: string, ratio: number): string {
  const breaks = [...sheet.querySelectorAll<HTMLElement>('.page-break')]
  if (!breaks.length) return ''
  const pad = parseFloat(getComputedStyle(sheet).paddingTop)
  const scale = sheet.getBoundingClientRect().width / sheet.offsetWidth || 1
  const room = sheet.offsetWidth * ratio - 2 * pad
  const box = (e: Element) => e.getBoundingClientRect()
  const fill = (used: number) => Math.max(0, Math.round(room - used / scale))
  const at = `[data-sheet="${id}"]`
  let from = box(sheet).top + pad * scale
  let css = ''
  for (const b of breaks) {
    const n = [...b.parentElement!.children].indexOf(b) + 1
    css += `${at} .ProseMirror > :nth-child(${n}), ${at} > :nth-child(${n}) { --fill: ${fill(box(b).top - from)}px }\n`
    from = box(b).bottom
  }
  const last = breaks[breaks.length - 1].parentElement!.lastElementChild!
  return `${css}${at} { padding-bottom: ${Math.round(pad + fill(box(last).bottom - from))}px !important }\n${at} .ProseMirror { min-height: 0 }`
}

/**
 * The sheet used by both the editor and the preview. Text stays at reading size: the sheet
 * fills its pane up to the paper's width, so equal panes wrap lines identically.
 * The "PDF pages" view shows the exact printed layout.
 */
export const Paper = forwardRef<HTMLDivElement, { page: PageSettings; zoom?: number; fixed?: number } & HTMLAttributes<HTMLDivElement>>(
  function Paper({ page, zoom = 1, fixed, className = '', style, ...rest }, ref) {
    // margins shrink with the pane, so a small screen spends its width on text
    // with a fixed layout width (the zoomable preview) they are computed once, so zooming never rewraps text
    const pad = fixed
      ? `${Math.min(px(page.margin), Math.max(18, (page.margin * 0.36 * fixed) / 100))}px`
      : `clamp(18px, ${page.margin * 0.36}cqw, ${px(page.margin)}px)`
    const tone = page.color ? pageColors[page.color] : null
    const el = useRef<HTMLDivElement>(null)
    const id = useId()
    const [css, setCss] = useState('')
    const [w, h] = paperSizes[page.size]
    useImperativeHandle(ref, () => el.current!)
    useLayoutEffect(() => {
      const sheet = el.current!
      let frame = 0
      const later = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => setCss(pageCss(sheet, id, h / w))) }
      const resized = new ResizeObserver(later)
      const changed = new MutationObserver(later)
      resized.observe(sheet)
      changed.observe(sheet, { childList: true, subtree: true, characterData: true })
      sheet.addEventListener('load', later, true) // images
      void document.fonts.ready.then(later)
      later()
      return () => { cancelAnimationFrame(frame); resized.disconnect(); changed.disconnect(); sheet.removeEventListener('load', later, true) }
    }, [id, w, h, page.margin, zoom, fixed])
    return (
      <>
        {css && <style>{css}</style>}
        <div ref={el} className={`sheet ${className}`} data-paper={page.style ?? 'plain'} data-sheet={id} data-tone={tone?.tone} {...rest}
          style={{ ...style, zoom, maxWidth: px(w), ...(fixed && { width: fixed }), ...(tone && { ['--paper-bg' as string]: tone.bg }), ['--pad' as string]: pad, padding: 'var(--pad)' }} />
      </>
    )
  },
)
