import { createHighlighterCore, type HighlighterCore } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'

const langs = {
  bash: () => import('shiki/langs/bash.mjs'), c: () => import('shiki/langs/c.mjs'),
  cpp: () => import('shiki/langs/cpp.mjs'), css: () => import('shiki/langs/css.mjs'),
  go: () => import('shiki/langs/go.mjs'), html: () => import('shiki/langs/html.mjs'),
  java: () => import('shiki/langs/java.mjs'), javascript: () => import('shiki/langs/javascript.mjs'),
  json: () => import('shiki/langs/json.mjs'), latex: () => import('shiki/langs/latex.mjs'),
  markdown: () => import('shiki/langs/markdown.mjs'), python: () => import('shiki/langs/python.mjs'),
  r: () => import('shiki/langs/r.mjs'), rust: () => import('shiki/langs/rust.mjs'),
  sql: () => import('shiki/langs/sql.mjs'), typescript: () => import('shiki/langs/typescript.mjs'),
}
export const languages = Object.keys(langs)
const aliases: Record<string, string> = { js: 'javascript', ts: 'typescript', py: 'python', sh: 'bash', 'c++': 'cpp', rs: 'rust', md: 'markdown', tex: 'latex' }

let core: Promise<HighlighterCore> | null = null

async function load(language: string | null) {
  const lang = (aliases[language ?? ''] ?? language ?? '') as keyof typeof langs
  if (!Object.hasOwn(langs, lang)) return null
  core ??= createHighlighterCore({
    themes: [import('shiki/themes/github-light.mjs'), import('shiki/themes/github-dark.mjs')],
    langs: [], engine: createJavaScriptRegexEngine(),
  })
  const hl = await core
  if (!hl.getLoadedLanguages().includes(lang)) await hl.loadLanguage(await langs[lang]())
  return { hl, lang }
}

/** Returns escaped, highlighted HTML, or null for unknown languages. */
export async function highlight(code: string, language: string | null): Promise<string | null> {
  const l = await load(language)
  // light colours inline (used on paper), dark ones as CSS variables for the dark theme
  return l ? l.hl.codeToHtml(code, { lang: l.lang, themes: { light: 'github-light', dark: 'github-dark' } }) : null
}

/** Coloured ranges (offsets into code) for editor decorations. */
export async function tokens(code: string, language: string | null, dark: boolean) {
  const l = await load(language)
  if (!l) return []
  return l.hl.codeToTokensBase(code, { lang: l.lang, theme: dark ? 'github-dark' : 'github-light' }).flat()
    .map((t) => ({ from: t.offset, to: t.offset + t.content.length, color: t.color }))
}
