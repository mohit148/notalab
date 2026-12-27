/**
 * Turns the laid-out pages (Paged.js, in a same-origin frame) into a real PDF: text stays
 * text, rules and boxes stay vectors. No print dialog is involved.
 */
import fontkit from '@pdf-lib/fontkit'
import {
  PDFDocument, PDFFont, PDFImage, PDFName, PDFPage, PDFString, clip, concatTransformationMatrix,
  endPath, popGraphicsState, pushGraphicsState, rectangle, rgb,
} from 'pdf-lib'
import { fontUrls } from './fonts'

const PT = 0.75 // points per CSS pixel
interface Face { font: PDFFont; has: Set<number>; ascent: number; descent: number }
interface Rect { left: number; top: number; width: number; height: number }

export interface PdfResult { bytes: Uint8Array; rasterized: number }

const color = (css: string) => {
  const n = css.match(/[\d.]+%?/g)?.map(parseFloat)
  if (!n || n.length < 3) return null
  const k = css.startsWith('color(') ? 1 : 255
  const alpha = n[3] ?? 1
  return alpha < 0.02 ? null : { rgb: rgb(n[0] / k, n[1] / k, n[2] / k), alpha }
}

/** pdf-lib misreads compact path syntax such as "1.5.5-3", so separate every number. */
export const tidyPath = (d: string) => (d.match(/[a-df-z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/gi) ?? []).join(' ')

export async function buildPdf(d: Document, meta: { title: string; style?: string }): Promise<PdfResult> {
  const win = d.defaultView!
  d.body.style.zoom = ''
  await d.fonts.ready
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  pdf.setTitle(meta.title || 'Untitled')
  pdf.setCreator('notalab.')

  const faces = new Map<string, Promise<Face | null>>()
  const face = (key: string) => {
    let f = faces.get(key)
    if (!f) faces.set(key, (f = (async () => {
      const url = fontUrls[key]
      if (!url) return null
      const res = await fetch(url)
      if (!res.ok) throw new Error('A font needed for the PDF could not be loaded. Reload the app while online and try again.')
      const bytes = new Uint8Array(await res.arrayBuffer())
      const info: any = fontkit.create(bytes)
      // no ligatures, so copied text is exactly what was typed
      const font = await pdf.embedFont(bytes, { features: { liga: false, clig: false, dlig: false, kern: false } })
      return { font, has: new Set<number>(info.characterSet), ascent: info.ascent, descent: info.descent }
    })().catch((e) => { faces.delete(key); throw e })))
    return f
  }

  /** font keys to try, in the order the browser would */
  const keysFor = (s: CSSStyleDeclaration) => {
    const weight = Number(s.fontWeight) >= 650 ? 700 : Number(s.fontWeight) >= 550 ? 600 : 400
    const italic = s.fontStyle === 'italic'
    const keys: string[] = []
    for (const family of s.fontFamily.split(',').map((f) => f.trim().replace(/["']/g, ''))) {
      if (family === 'PdfSerif') keys.push(`serif-${weight === 400 ? 400 : italic ? 700 : weight}${italic ? 'i' : ''}`)
      else if (family === 'PdfMono') keys.push('mono-400')
      else if (family.startsWith('KaTeX_')) {
        const bold = weight > 500
        const variant = bold && italic ? 'BoldItalic' : bold ? 'Bold' : italic ? 'Italic' : 'Regular'
        keys.push(fontUrls[`${family}-${variant}`] ? `${family}-${variant}` : `${family}-Regular`)
      }
    }
    return [...keys, keys.some((k) => k.startsWith('KaTeX')) ? 'serif-400' : 'mono-400', 'KaTeX_Main-Regular', 'symbols']
  }

  const images = new Map<string, Promise<PDFImage>>()
  const image = (img: HTMLImageElement) => {
    let p = images.get(img.src)
    if (!p) images.set(img.src, (p = (async () => {
      const bytes = new Uint8Array(await (await fetch(img.src)).arrayBuffer())
      if (bytes[0] === 0x89 && bytes[1] === 0x50) return pdf.embedPng(bytes)
      if (bytes[0] === 0xff && bytes[1] === 0xd8) return pdf.embedJpg(bytes)
      await img.decode()
      const c = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight })
      c.getContext('2d')!.drawImage(img, 0, 0)
      return pdf.embedPng(c.toDataURL('image/png'))
    })()))
    return p
  }

  let rasterized = 0
  const pages = [...d.querySelectorAll<HTMLElement>('.pagedjs_page')]
  if (!pages.length) throw new Error('There are no pages to export.')

  for (const [index, el] of pages.entries()) {
    const origin = el.getBoundingClientRect()
    const page = pdf.addPage([origin.width * PT, origin.height * PT])
    const H = page.getHeight()
    const X = (px: number) => (px - origin.left) * PT
    const Y = (px: number) => H - (px - origin.top) * PT
    const fill = (r: Rect, c: ReturnType<typeof color>) => {
      if (c && r.width > 0 && r.height > 0)
        page.drawRectangle({ x: X(r.left), y: Y(r.top + r.height), width: r.width * PT, height: r.height * PT, color: c.rgb, opacity: c.alpha })
    }

    const content = el.querySelector<HTMLElement>('.pagedjs_page_content')!
    const root = win.getComputedStyle(d.documentElement)
    const sheet = hex(root.getPropertyValue('--paper-bg'))
    if (sheet) page.drawRectangle({ x: 0, y: 0, width: page.getWidth(), height: H, color: sheet })
    const dark = d.documentElement.dataset.tone === 'dark'
    paper(page, el.querySelector<HTMLElement>('.pagedjs_area')!.getBoundingClientRect(), meta.style, dark, fill)

    /** Draw one line piece of text with its baseline derived from the browser's box. */
    const word = async (text: string, r: Rect, s: CSSStyleDeclaration, ink: NonNullable<ReturnType<typeof color>>) => {
      const size = parseFloat(s.fontSize)
      const keys = keysFor(s)
      const runs: { face: Face; text: string }[] = []
      for (const ch of text) {
        let found: Face | null = null
        for (const key of keys) {
          const f = await face(key)
          if (f?.has.has(ch.codePointAt(0)!)) { found = f; break }
        }
        if (!found) return raster(text, r, s)
        if (runs.at(-1)?.face === found) runs.at(-1)!.text += ch
        else runs.push({ face: found, text: ch })
      }
      let x = r.left
      for (const run of runs) {
        const { font, ascent, descent } = run.face
        const baseline = r.top + (r.height * ascent) / (ascent - descent)
        page.drawText(run.text, { x: X(x), y: Y(baseline), size: size * PT, font, color: ink.rgb, opacity: ink.alpha })
        x += font.widthOfTextAtSize(run.text, size)
      }
    }

    /** Characters no bundled font has (emoji, some scripts) are drawn as a picture. */
    const raster = async (text: string, r: Rect, s: CSSStyleDeclaration) => {
      if (!text.trim()) return
      rasterized++
      const k = 4
      const c = Object.assign(document.createElement('canvas'), { width: Math.ceil((r.width + 4) * k), height: Math.ceil(r.height * k) })
      const g = c.getContext('2d')!
      g.scale(k, k)
      g.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`
      g.fillStyle = s.color
      g.textBaseline = 'middle'
      g.fillText(text, 0, r.height / 2)
      page.drawImage(await pdf.embedPng(c.toDataURL('image/png')), { x: X(r.left), y: Y(r.top + r.height), width: (r.width + 4) * PT, height: r.height * PT })
    }

    const textNode = async (node: Text) => {
      const parent = node.parentElement!
      const s = win.getComputedStyle(parent)
      const ink = color(s.color)
      if (!ink || s.visibility === 'hidden') return
      const range = d.createRange()
      const lines: { text: string; r: Rect }[] = []
      let offset = 0
      for (const ch of node.data) {
        range.setStart(node, offset)
        range.setEnd(node, (offset += ch.length))
        if (ch === '\u200b' || ch === '\u200c' || ch === '\ufeff') continue
        const b = [...range.getClientRects()].find((x) => x.width > 0)
        if (!b) continue
        const c = /\s/.test(ch) ? ' ' : ch
        const last = lines.at(-1)
        if (last && Math.abs(last.r.top - b.top) < 2 && b.left - (last.r.left + last.r.width) < 1.5 && ch !== '\t') {
          last.text += c
          last.r.width = b.right - last.r.left
        } else lines.push({ text: c, r: { left: b.left, top: b.top, width: b.width, height: b.height } })
      }
      for (const line of lines) {
        const f = await face(keysFor(s)[0])
        const exact = f && [...line.text].every((c) => f.has.has(c.codePointAt(0)!)) &&
          Math.abs(f.font.widthOfTextAtSize(line.text, parseFloat(s.fontSize)) - line.r.width) < 1
        // justified or mixed-font lines are placed word by word so nothing drifts
        if (exact) await word(line.text, line.r, s, ink)
        else {
          let i = 0
          for (const piece of line.text.split(/(?<= )/)) {
            const before = line.text.slice(0, i)
            i += piece.length
            const left = line.r.left + offsetOf(node, line, before.length)
            const right = line.r.left + offsetOf(node, line, i)
            await word(piece, { left, top: line.r.top, width: right - left, height: line.r.height }, s, ink)
          }
        }
        decorate(parent, line.r)
      }
    }

    /** x distance from the start of a line to its n-th character, as the browser placed it */
    const lineBoxes = new WeakMap<object, number[]>()
    const offsetOf = (node: Text, line: { text: string; r: Rect }, n: number) => {
      let at = lineBoxes.get(line)
      if (!at) {
        at = []
        const range = d.createRange()
        let o = 0
        let started = false
        for (const ch of node.data) {
          range.setStart(node, o)
          range.setEnd(node, (o += ch.length))
          const b = [...range.getClientRects()].find((x) => x.width > 0)
          if (!b || Math.abs(b.top - line.r.top) >= 2) continue
          if (!started && b.left < line.r.left - 0.5) continue
          started = true
          at.push(b.left - line.r.left)
          if (at.length === [...line.text].length) break
        }
        lineBoxes.set(line, at)
      }
      return at[n] ?? line.r.width
    }

    const decorate = (start: Element, r: Rect) => {
      for (let e: Element | null = start; e && e !== content; e = e.parentElement) {
        const s = win.getComputedStyle(e)
        const c = color(s.color)
        const size = parseFloat(s.fontSize)
        if (s.textDecorationLine.includes('underline')) fill({ left: r.left, top: r.top + r.height * 0.86, width: r.width, height: size / 15 }, c)
        if (s.textDecorationLine.includes('line-through')) fill({ left: r.left, top: r.top + r.height * 0.55, width: r.width, height: size / 15 }, c)
      }
    }

    const box = (e: Element, s: CSSStyleDeclaration) => {
      for (const r of e.getClientRects()) {
        if (r.width <= 0 && r.height <= 0) continue
        const bg = color(s.backgroundColor)
        const sides = (['Top', 'Right', 'Bottom', 'Left'] as const).map((side) => ({
          w: s[`border${side}Style`] === 'none' ? 0 : parseFloat(s[`border${side}Width`]) || 0,
          c: color(s[`border${side}Color`]),
        }))
        const radius = Math.min(parseFloat(s.borderTopLeftRadius) || 0, parseFloat(s.borderTopRightRadius) || 0, r.height / 2)
        const bottomRadius = Math.min(parseFloat(s.borderBottomLeftRadius) || 0, r.height / 2)
        const [top, right, bottom, left] = sides
        const even = sides.every((x) => x.w === top.w && String(x.c?.rgb.type) === String(top.c?.rgb.type))
        const rounded = (radius || bottomRadius) > 0
        if (rounded && (bg || (even && top.w))) {
          const w = r.width * PT
          const h = r.height * PT
          const a = radius * PT
          const b = bottomRadius * PT
          const path = `M ${a} 0 H ${w - a} Q ${w} 0 ${w} ${a} V ${h - b} Q ${w} ${h} ${w - b} ${h} H ${b} Q 0 ${h} 0 ${h - b} V ${a} Q 0 0 ${a} 0 Z`
          page.drawSvgPath(path, {
            x: X(r.left), y: Y(r.top), color: bg?.rgb, opacity: bg?.alpha ?? 0,
            ...(even && top.w && top.c ? { borderColor: top.c.rgb, borderWidth: top.w * PT, borderOpacity: top.c.alpha } : { borderWidth: 0 }),
          })
          if (even) continue
        } else fill(r, bg)
        if (top.w) fill({ left: r.left, top: r.top, width: r.width, height: top.w }, top.c)
        if (bottom.w) fill({ left: r.left, top: r.bottom - bottom.w, width: r.width, height: bottom.w }, bottom.c)
        if (left.w) fill({ left: r.left, top: r.top, width: left.w, height: r.height }, left.c)
        if (right.w) fill({ left: r.right - right.w, top: r.top, width: right.w, height: r.height }, right.c)
      }
    }

    /** KaTeX draws radicals, long arrows and stretchy brackets as SVG. */
    const svg = (e: SVGSVGElement) => {
      const r = e.getBoundingClientRect()
      const ink = color(win.getComputedStyle(e).color)
      const vb = e.viewBox.baseVal
      if (!ink || !r.width || !r.height) return
      // the visible part is limited by the nearest ancestor that hides overflow
      let cut: Rect = r
      const hider = e.closest('.hide-tail, .overlay, .halfarrow-left, .halfarrow-right, .brace-left, .brace-center, .brace-right')
      if (hider) {
        const h = hider.getBoundingClientRect()
        const left = Math.max(r.left, h.left)
        cut = { left, top: r.top, width: Math.min(r.right, h.right) - left, height: r.height }
      }
      for (const line of e.querySelectorAll('line')) {
        const at = (v: string | null, size: number) => (v?.endsWith('%') ? (parseFloat(v) / 100) * size : Number(v))
        page.drawLine({
          start: { x: X(r.left + at(line.getAttribute('x1'), r.width)), y: Y(r.top + at(line.getAttribute('y1'), r.height)) },
          end: { x: X(r.left + at(line.getAttribute('x2'), r.width)), y: Y(r.top + at(line.getAttribute('y2'), r.height)) },
          thickness: 0.6, color: ink.rgb,
        })
      }
      if (!vb?.width) return
      const par = e.getAttribute('preserveAspectRatio') ?? 'xMidYMid meet'
      let sx = r.width / vb.width
      let sy = r.height / vb.height
      if (par !== 'none') sx = sy = par.includes('slice') ? Math.max(sx, sy) : Math.min(sx, sy)
      const dx = par.startsWith('xMax') ? r.width - vb.width * sx : par.startsWith('xMid') ? (r.width - vb.width * sx) / 2 : 0
      for (const path of e.querySelectorAll('path')) {
        page.pushOperators(pushGraphicsState(), rectangle(X(cut.left), Y(cut.top + cut.height), cut.width * PT, cut.height * PT), clip(), endPath(),
          concatTransformationMatrix(sx * PT, 0, 0, sy * PT, X(r.left + dx - vb.x * sx), Y(r.top - vb.y * sy)))
        page.drawSvgPath(tidyPath(path.getAttribute('d')!), { x: 0, y: 0, color: ink.rgb, borderWidth: 0 })
        page.pushOperators(popGraphicsState())
      }
    }

    const marker = async (li: HTMLElement, s: CSSStyleDeclaration) => {
      if (s.listStyleType === 'none' || s.display !== 'list-item' || li.dataset.splitFrom) return
      const walker = d.createTreeWalker(li, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.textContent!.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) })
      const first = walker.nextNode()
      let line: DOMRect | undefined
      if (first) { const range = d.createRange(); range.selectNodeContents(first); line = range.getClientRects()[0] }
      const at = li.getBoundingClientRect()
      const size = parseFloat(s.fontSize)
      const list = li.parentElement as HTMLOListElement
      let label = '•'
      if (list.tagName === 'OL') label = `${li.dataset.itemNum ?? (list.start || 1) + [...list.children].indexOf(li)}.`
      else if (li.closest('ul ul')) label = '◦'
      const f = await face('serif-400')
      const ink = color(s.color)
      if (!f || !ink) return
      const width = f.font.widthOfTextAtSize(label, size)
      const top = line?.top ?? at.top
      const height = line && first!.parentElement === li ? line.height : size * 1.25
      const shift = line ? (line.height - height) / 2 : 0
      await word(label, { left: at.left - width - size * 0.45, top: top + shift, width, height },
        { fontFamily: 'PdfSerif', fontWeight: '400', fontStyle: 'normal', fontSize: s.fontSize } as CSSStyleDeclaration, ink)
    }

    const walk = async (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE) return textNode(node as Text)
      if (node.nodeType !== Node.ELEMENT_NODE) return
      const e = node as HTMLElement
      // the MathML copy of each equation is for screen readers only
      if (e.classList.contains('katex-mathml')) return
      const s = win.getComputedStyle(e)
      if (s.display === 'none') return
      if (e.tagName.toLowerCase() === 'svg') return svg(e as unknown as SVGSVGElement)
      if (s.visibility !== 'hidden') {
        box(e, s)
        if (e.tagName === 'IMG') {
          const r = e.getBoundingClientRect()
          if (r.width && r.height) page.drawImage(await image(e as HTMLImageElement), { x: X(r.left), y: Y(r.bottom), width: r.width * PT, height: r.height * PT })
        }
        if (e.tagName === 'LI') await marker(e, s)
        const href = e.tagName === 'A' ? e.getAttribute('href') : null
        if (href && /^(https?:|mailto:)/i.test(href)) for (const r of e.getClientRects()) link(pdf, page, href, [X(r.left), Y(r.bottom), X(r.right), Y(r.top)])
      }
      for (const child of e.childNodes) await walk(child)
    }
    await walk(content)

    const f = (await face('serif-400'))!
    const label = String(index + 1)
    const margin = origin.bottom - el.querySelector('.pagedjs_area')!.getBoundingClientRect().bottom
    page.drawText(label, { x: (page.getWidth() - f.font.widthOfTextAtSize(label, 9)) / 2, y: (margin * PT) / 2 - 3, size: 9, font: f.font, color: dark ? rgb(0.6, 0.64, 0.68) : rgb(0.35, 0.35, 0.35) })
  }
  return { bytes: await pdf.save(), rasterized }
}

const hex = (value: string) => {
  const m = value.trim().match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i)
  return m ? rgb(parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255) : null
}

function paper(_page: PDFPage, r: DOMRect, style: string | undefined, dark: boolean, fill: (r: Rect, c: ReturnType<typeof color>) => void) {
  const mm = 96 / 25.4
  const line = color(dark ? 'rgba(255,255,255,0.09)' : 'rgba(60,90,140,0.17)')
  if (style === 'lined') for (let y = r.top + 9.6 * mm; y < r.bottom; y += 9.6 * mm) fill({ left: r.left, top: y, width: r.width, height: 1 }, line)
  if (style === 'grid') {
    for (let y = r.top; y < r.bottom; y += 5 * mm) fill({ left: r.left, top: y, width: r.width, height: 0.8 }, line)
    for (let x = r.left; x < r.right; x += 5 * mm) fill({ left: x, top: r.top, width: 0.8, height: r.height }, line)
  }
  if (style === 'dots') for (let y = r.top + 2.5 * mm; y < r.bottom; y += 5 * mm)
    for (let x = r.left + 2.5 * mm; x < r.right; x += 5 * mm) fill({ left: x, top: y, width: 1.6, height: 1.6 }, color(dark ? 'rgba(255,255,255,0.24)' : 'rgba(70,90,125,0.45)'))
}

function link(pdf: PDFDocument, page: PDFPage, url: string, rect: number[]) {
  const ref = pdf.context.register(pdf.context.obj({
    Type: 'Annot', Subtype: 'Link', Rect: rect, Border: [0, 0, 0],
    A: { Type: 'Action', S: 'URI', URI: PDFString.of(encodeURI(decodeURI(url))) },
  }))
  const list = page.node.Annots()
  if (list) list.push(ref)
  else page.node.set(PDFName.of('Annots'), pdf.context.obj([ref]))
}
