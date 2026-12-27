/** Named colours, so documents never carry arbitrary CSS and both themes can restyle them. */

/** Fills for table cells and code blocks. `hex` is the light shade, also used in LaTeX. */
export const fills = {
  gray: { label: 'Gray', hex: '#e7e9ed' }, red: { label: 'Red', hex: '#fddfde' }, orange: { label: 'Orange', hex: '#ffe5c4' },
  yellow: { label: 'Yellow', hex: '#fff1b3' }, green: { label: 'Green', hex: '#d6f0db' }, blue: { label: 'Blue', hex: '#d8e8fd' },
  purple: { label: 'Purple', hex: '#ebe1fb' },
} as const
export type Fill = keyof typeof fills
export const cleanFill = (v: unknown): Fill | null => (typeof v === 'string' && Object.hasOwn(fills, v) ? (v as Fill) : null)

/** Page backgrounds. Leaving it unset gives a white page that follows the app theme. */
export const pageColors = {
  cream: { label: 'Cream', bg: '#fbf6e9', tone: 'light' }, sand: { label: 'Sand', bg: '#f5ecdf', tone: 'light' },
  sage: { label: 'Sage', bg: '#edf3e8', tone: 'light' }, blush: { label: 'Blush', bg: '#fbefee', tone: 'light' },
  sky: { label: 'Sky', bg: '#edf4fb', tone: 'light' }, charcoal: { label: 'Charcoal', bg: '#222426', tone: 'dark' },
  midnight: { label: 'Midnight', bg: '#171d2b', tone: 'dark' }, forest: { label: 'Forest', bg: '#17231e', tone: 'dark' },
  plum: { label: 'Plum', bg: '#231c2a', tone: 'dark' },
} as const
export type PageColor = keyof typeof pageColors

export const cleanHex = (v: unknown): string | null => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null)
/** Dark or light text, whichever can be read on this background. */
export const inkOn = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return 0.299 * r + 0.587 * g + 0.114 * b > 140 ? '#1f2328' : '#ffffff'
}

/** Ready-made choices; the picker beside them allows any other colour. */
export const textColors = [
  ['Red', '#d92d20'], ['Orange', '#d9650b'], ['Green', '#16883f'], ['Blue', '#2563eb'], ['Purple', '#8b47e8'], ['Gray', '#7a828e'],
] as const
export const highlightColors = [
  ['Yellow', '#fff1b3'], ['Orange', '#ffe5c4'], ['Red', '#fddfde'], ['Green', '#d6f0db'], ['Blue', '#d8e8fd'], ['Purple', '#ebe1fb'],
] as const
