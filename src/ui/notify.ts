/** Toasts, confirmations and prompts, callable from anywhere. Rendered by <Feedback/>. */
export interface Toast { id: number; text: string; kind: 'info' | 'success' | 'error' }
export interface Ask {
  title: string
  message?: string
  confirm: string
  danger?: boolean
  /** present = ask for text */
  value?: string
  options?: { value: string; label: string }[]
  resolve: (v: string | null) => void
}
export const state: { toasts: Toast[]; ask: Ask | null } = { toasts: [], ask: null }
const listeners = new Set<() => void>()
let version = 0
export const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export const snapshot = () => version
const emit = () => { version++; listeners.forEach((l) => l()) }

let next = 0
export function dismiss(id: number) { state.toasts = state.toasts.filter((t) => t.id !== id); emit() }
export function toast(text: string, kind: Toast['kind'] = 'info') {
  const id = ++next
  state.toasts = [...state.toasts, { id, text, kind }].slice(-4)
  emit()
  setTimeout(() => dismiss(id), kind === 'error' ? 8000 : 4000)
}
function open(a: Omit<Ask, 'resolve'>): Promise<string | null> {
  state.ask?.resolve(null)
  return new Promise((resolve) => {
    state.ask = { ...a, resolve: (v) => { state.ask = null; emit(); resolve(v) } }
    emit()
  })
}
export const confirmAction = async (title: string, message: string, confirm = 'Confirm', danger = false) =>
  (await open({ title, message, confirm, danger })) !== null
export const promptText = (title: string, value = '', confirm = 'Save') => open({ title, value, confirm })
export const choose = (title: string, options: { value: string; label: string }[], value = '', confirm = 'Move') =>
  open({ title, options, value, confirm })

/** Report a failed action instead of losing the error. */
export const attempt = (p: Promise<unknown>) => p.catch((e) => { console.error(e); toast((e as Error).message, 'error') })
