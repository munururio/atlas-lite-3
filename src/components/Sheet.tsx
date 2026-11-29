import { X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useBlocker } from 'react-router'
import { cn } from '../lib/cn'
import { reducedMotion } from '../lib/motion'
import { takeAppBack } from '../lib/nav'
import { IconButton } from './ui'

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), textarea, select, [tabindex]:not([tabindex="-1"])'
/** a saída: o mesmo tempo da animação `sheet-out`/`fade-out` (index.css) */
const EXIT_MS = 180

interface SheetProps {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
}

/**
 * O botão ou gesto Voltar do sistema com o painel aberto fecha o painel e fica na tela (PR5b). O retorno é bloqueado pelo
 * roteador, que desfaz o passo no histórico: nenhuma entrada a mais é criada, e o próximo Voltar sai da tela como
 * sempre. Um "Voltar" pedido pelo próprio app (lib/nav) passa direto. Limites: a primeira tela aberta (sem tela do app
 * antes) não tem para onde voltar dentro do app, e o Voltar do sistema sai dele; numa entrada colada ou editada à mão,
 * o Voltar também segue normal.
 */
function CloseOnBack({ onClose }: { onClose: () => void }) {
  const close = useRef(onClose)
  close.current = onClose
  // o roteador só consegue desfazer o passo quando as duas entradas do histórico são dele (têm índice); numa entrada
  // colada ou editada à mão, desfazer viraria recarregar a página: aí o Voltar segue normal
  const indexed = useRef(hasIndex())
  const blocker = useBlocker(({ historyAction }) => historyAction === 'POP' && indexed.current && hasIndex() && !takeAppBack())
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    blocker.reset()
    close.current()
  }, [blocker])
  return null
}

/** A entrada atual do histórico foi criada pelo roteador (tem índice). */
const hasIndex = () => typeof (window.history.state as { idx?: unknown } | null)?.idx === 'number'

/**
 * Folha inferior no celular, diálogo centralizado no desktop. Entra com o fundo esmaecendo e o painel subindo; sai do
 * mesmo jeito, ao contrário (PR5b), já fora do caminho: sem foco, sem leitores de tela e sem receber toques enquanto
 * sai. Quem pediu menos movimento vê o painel sumir na hora.
 */
export function Sheet({ open, onClose, title, children }: SheetProps) {
  const panel = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  // o que o painel mostrava aberto continua na saída (quem usa o painel costuma esvaziar o conteúdo ao fechar)
  const shown = useRef({ title, children })
  if (open) shown.current = { title, children }
  const [leaving, setLeaving] = useState(false)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    setLeaving(!open && !reducedMotion())
  }
  useEffect(() => {
    if (!leaving) return
    const timer = window.setTimeout(() => setLeaving(false), EXIT_MS)
    return () => window.clearTimeout(timer)
  }, [leaving])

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
      // fechar devolve a rolagem e o foco na hora, sem esperar a saída terminar
      document.body.style.overflow = overflow
      previous?.focus?.({ preventScroll: true })
    }
  }, [open])

  if (!open && !leaving) return null
  const content = open ? { title, children } : shown.current

  return createPortal(
    <div
      className={cn('fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-6', !open && 'pointer-events-none')}
      aria-hidden={!open || undefined}
      inert={!open}
      data-leaving={!open || undefined}
    >
      {open && <CloseOnBack onClose={onClose} />}
      <div className={cn('absolute inset-0 bg-black/70 backdrop-blur-[2px]', open ? 'animate-fade' : 'animate-fade-out')} onClick={onClose} aria-hidden />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn(
          'relative max-h-[88dvh] w-full overflow-y-auto overscroll-contain rounded-t-[28px] border border-line bg-surface px-5 pb-[calc(env(safe-area-inset-bottom)+var(--spacing-page-inset))] pt-3 shadow-card outline-none md:max-w-[440px] md:rounded-[24px] md:pb-6',
          open ? 'animate-sheet' : 'animate-sheet-out',
        )}
      >
        <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-line md:hidden" aria-hidden />
        <div className="flex items-center justify-between gap-3 pb-2">
          <h2 id={titleId} className="font-display text-[length:calc(var(--text-heading-xs)+1px)] font-bold text-ink">
            {content.title}
          </h2>
          <IconButton label="Fechar" onClick={onClose} className="-mr-2">
            <X size={20} />
          </IconButton>
        </div>
        {content.children}
      </div>
    </div>,
    document.body,
  )
}
