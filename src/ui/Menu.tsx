import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** Dropdown that closes on outside click or Escape and supports arrow keys. */
export function Menu({ label, title, className = '', children, align = 'left' }: {
  label: ReactNode; title: string; className?: string; align?: 'left' | 'right'
  children: (close: () => void) => ReactNode
}) {
  const [at, setAt] = useState<{ top: number; left?: number; right?: number } | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const close = () => setAt(null)
  useEffect(() => {
    if (!at) return
    const outside = (e: Event) => { if (!root.current!.contains(e.target as Node) && !popup.current?.contains(e.target as Node)) close() }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { close(); root.current!.querySelector('button')?.focus() }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const items = [...popup.current!.querySelectorAll<HTMLButtonElement>('button')]
        const i = items.indexOf(document.activeElement as HTMLButtonElement)
        items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1) + (i < 0 && e.key === 'ArrowUp' ? 1 : 0)) % items.length]?.focus()
        e.preventDefault()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', key)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', key)
      window.removeEventListener('resize', close)
    }
  }, [at])
  return (
    <div className="menu-anchor" ref={root}>
      <button type="button" className={className} title={title} aria-label={title} aria-haspopup="menu" aria-expanded={!!at}
        onClick={(e) => {
          if (at) return close()
          const r = e.currentTarget.getBoundingClientRect()
          // fixed position, so menus are never clipped by scrolling panels
          const top = Math.min(r.bottom + 4, Math.max(8, innerHeight - 380))
          setAt(align === 'right' ? { top, right: Math.max(8, innerWidth - r.right) } : { top, left: Math.max(8, Math.min(r.left, innerWidth - 248)) })
        }}>
        {label}
      </button>
      {/* outside every toolbar, so no scrolling or moved parent can clip or displace it */}
      {at && createPortal(<div ref={popup} className="menu" role="menu" style={at}>{children(close)}</div>,
        root.current!.closest('dialog') ?? document.body)}
    </div>
  )
}
