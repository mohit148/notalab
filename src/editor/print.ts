/** Paginates the rendered HTML with Paged.js inside an isolated frame. */
// by path: pagedjs does not export this build, and an alias breaks the dev server
import pagedUrl from '../../node_modules/pagedjs/dist/paged.polyfill.js?url'
import katexCss from 'katex/dist/katex.min.css?inline'
import docCss from '../doc.css?inline'
import { cleanPage, type PageSettings } from '../data/db'
import { fontUrls } from '../pdf/fonts'
import { pageColors } from '../doc/colors'
import { buildPdf, type PdfResult } from '../pdf/vector'

const paperCss = {
  plain: '',
  lined: 'background-image: repeating-linear-gradient(to bottom, transparent 0 calc(9.6mm - 1px), var(--rule) calc(9.6mm - 1px) 9.6mm);',
  grid: 'background-image: linear-gradient(var(--rule) 1px, transparent 1px), linear-gradient(90deg, var(--rule) 1px, transparent 1px); background-size: 5mm 5mm;',
  dots: 'background-image: radial-gradient(circle, var(--dot) 1px, transparent 1.4px); background-size: 5mm 5mm;',
}

export function pagedHtml(title: string, body: string, page: PageSettings): string {
  const { margin, size, style, color } = cleanPage(page)
  const tone = color ? pageColors[color] : null
  const safeTitle = title.replace(/[<>&]/g, ' ')
  const faces = [['PdfSerif', 'serif-400', 400, 'normal'], ['PdfSerif', 'serif-400i', 400, 'italic'], ['PdfSerif', 'serif-600', 600, 'normal'],
    ['PdfSerif', 'serif-700', 700, 'normal'], ['PdfSerif', 'serif-700i', 700, 'italic'], ['PdfMono', 'mono-400', 400, 'normal'], ['PdfSymbols', 'symbols', 400, 'normal']]
    // the PDF writer embeds these same files, so line breaks and positions match exactly
    .map(([family, key, weight, st]) => `@font-face { font-family: '${family}'; font-weight: ${weight}; font-style: ${st}; src: url('${new URL(fontUrls[key], location.href).href}') }`)
    .join('')
  return `<!doctype html><html${tone ? ` data-tone="${tone.tone}" style="--paper-bg: ${tone.bg}"` : ''}><head><meta charset="utf-8"><title>${safeTitle}</title>
<style>${faces}${katexCss}</style><style>${docCss}
@page { size: ${size}; margin: ${margin}mm; @bottom-center { content: counter(page); font: 9pt 'PdfSerif', serif; color: ${tone?.tone === 'dark' ? '#9aa2ad' : '#595959'} } }
body { margin: 0; color: var(--ink); }
.pagedjs_pagebox { background-color: var(--paper-bg, transparent); ${paperCss[style ?? 'plain']} -webkit-print-color-adjust: exact; print-color-adjust: exact }
.prose, .prose * { font-kerning: none; font-variant-ligatures: none }
.prose { font-family: 'PdfSerif', 'PdfSymbols', serif }
.prose code, .prose pre { font-family: 'PdfMono', 'PdfSymbols', monospace }
.prose .math-block { overflow: visible }
.code-bar { font: 8.5pt/1 'PdfMono', monospace; height: 24px }
.page-break { break-after: page }
</style>
<style data-pagedjs-ignore>
@media screen {
  html { background: #8b939e }
  .pagedjs_page { background: var(--paper-bg, #fff); margin: 0 auto 16px; box-shadow: 0 2px 8px #0004 }
}
</style>
<script>window.PagedConfig = { after: () => {
  // shrink equations wider than the page instead of clipping them
  document.querySelectorAll('.math-block').forEach((m) => {
    const k = m.querySelector('.katex-html'); if (!k) return
    const need = k.scrollWidth, have = m.clientWidth
    if (need > have && have) m.style.fontSize = (have / need) + 'em'
  })
  // paper cannot scroll: shrink a formula that is wider than its table cell
  document.querySelectorAll('td .katex, th .katex').forEach((k) => {
    const need = k.scrollWidth, have = k.clientWidth
    if (need > have && have) k.style.fontSize = (1.21 * have / need * 0.98) + 'em'
  })
  const fit = () => { document.body.style.zoom = ''; const p = document.querySelector('.pagedjs_page')
    if (p && innerWidth) document.body.style.zoom = Math.min(1, (innerWidth - 24) / p.offsetWidth) * (window.userZoom || 1) }
  addEventListener('resize', fit); addEventListener('beforeprint', () => { document.body.style.zoom = '' })
  addEventListener('afterprint', fit); fit()
  parent.postMessage({ type: 'paged', pages: document.querySelectorAll('.pagedjs_page').length }, '*')
}}</script>
<script src="${new URL(pagedUrl, location.href).href}"></script>
</head><body><div class="prose">${body || '<p></p>'}</div></body></html>`
}

/**
 * Load a real same-origin page first, then write into it: Paged.js needs a normal URL,
 * and only a navigated frame is served by the service worker when offline.
 */
export function writeFrame(frame: HTMLIFrameElement, html: string) {
  frame.addEventListener('load', () => {
    const d = frame.contentDocument!
    d.open()
    d.write(html)
    d.close()
  }, { once: true })
  frame.src = '/print-frame.html'
}

/** Lays the pages out off screen and writes them into a PDF. */
export function renderPdf(html: string, meta: { title: string; style?: string }): Promise<PdfResult> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe')
    frame.id = 'print-frame'
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:1000px;height:800px;border:0'
    const done = () => {
      clearTimeout(timer)
      window.removeEventListener('message', onMessage)
    }
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow || e.data?.type !== 'paged') return
      done()
      buildPdf(frame.contentDocument!, meta).then(resolve, reject).finally(() => frame.remove())
    }
    const timer = setTimeout(() => { done(); frame.remove(); reject(new Error('Preparing the PDF timed out.')) }, 60000)
    window.addEventListener('message', onMessage)
    document.getElementById('print-frame')?.remove()
    writeFrame(frame, html)
    document.body.append(frame)
  })
}
