import { X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { IconButton } from './ui'

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), textarea, select, [tabindex]:not([tabindex="-1"])'

interface SheetProps {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
}

/** Folha inferior no celular, diálogo centralizado no desktop. */
export function Sheet({ open, onClose, title, children }: SheetProps) {
  const panel = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const node = panel.current
    const first = node?.querySelector<HTMLElement>('[data-autofocus]') ?? node
    first?.focus()

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeRef.current()
        return
      }
      if (event.key !== 'Tab' || !node) return
      const focusable = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE))
      if (!focusable.length) {
        event.preventDefault()
        node.focus()
        return
      }
      const firstEl = focusable[0]
      const lastEl = focusable[focusable.length - 1]
      const active = document.activeElement
      // o foco começa no próprio painel quando nada pede autofoco: Tab e Shift+Tab
      // a partir dele também precisam continuar dentro do diálogo
      const atEdge = active === node || !node.contains(active)
      if (event.shiftKey && (atEdge || active === firstEl)) {
        event.preventDefault()
        lastEl.focus()
      } else if (!event.shiftKey && (atEdge || active === lastEl)) {
        event.preventDefault()
        firstEl.focus()
      }
    }
    // rede de segurança: se o foco for parar fora do diálogo, volta para ele
    const onFocusIn = (event: FocusEvent) => {
      if (node && event.target instanceof Node && !node.contains(event.target)) node.focus()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('focusin', onFocusIn)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('focusin', onFocusIn)
      document.body.style.overflow = overflow
      previous?.focus?.()
    }
  }, [open])

  if (!open) return null

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-6">
      <div className="absolute inset-0 animate-fade bg-black/70 backdrop-blur-[2px]" onClick={onClose} aria-hidden />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative max-h-[88dvh] w-full animate-sheet overflow-y-auto rounded-t-[28px] border border-line bg-surface px-5 pb-[calc(env(safe-area-inset-bottom)+var(--spacing-page-inset))] pt-3 shadow-card outline-none md:max-w-[440px] md:rounded-[24px] md:pb-6"
      >
        <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-line md:hidden" aria-hidden />
        <div className="flex items-center justify-between gap-3 pb-2">
          <h2 id={titleId} className="font-display text-[length:calc(var(--text-heading-xs)+1px)] font-medium text-ink">
            {title}
          </h2>
          <IconButton label="Fechar" onClick={onClose} className="-mr-2">
            <X size={20} />
          </IconButton>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}
