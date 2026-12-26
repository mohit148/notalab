import { useEffect, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'

/** Native dialog (focus trap, Escape) with a short closing transition. */
export function Modal({ title, onClose, children, wide }: {
  title: string; onClose: () => void; children: ReactNode | ((close: (then?: () => void) => void) => ReactNode); wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [closing, setClosing] = useState(false)
  useEffect(() => { if (!ref.current!.open) ref.current!.showModal() }, [])
  const close = (then?: () => void) => {
    setClosing(true)
    setTimeout(() => { onClose(); then?.() }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180)
  }
  return (
    <dialog ref={ref} className={`dialog${wide ? ' wide' : ''}${closing ? ' closing' : ''}`} aria-label={title}
      onCancel={(e) => { e.preventDefault(); close() }}>
      <header><h2>{title}</h2><button className="icon-btn" aria-label="Close" title="Close" onClick={() => close()}><X size={18} /></button></header>
      {typeof children === 'function' ? children(close) : children}
    </dialog>
  )
}
