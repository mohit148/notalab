/**
 * TrueType files for the PDF. public/pdf-fonts holds Source Serif 4 and JetBrains Mono
 * (SIL Open Font License) and DejaVu Sans for symbols; KaTeX ships its own.
 */
const katex = import.meta.glob('../../node_modules/katex/dist/fonts/*.ttf', { eager: true, query: '?url', import: 'default' }) as Record<string, string>

export const fontUrls: Record<string, string> = {
  ...Object.fromEntries(['serif-400', 'serif-400i', 'serif-600', 'serif-700', 'serif-700i', 'mono-400', 'symbols'].map((k) => [k, `/pdf-fonts/${k}.ttf`])),
  ...Object.fromEntries(Object.entries(katex).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -4), url])),
}
