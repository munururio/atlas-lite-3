import { X } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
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

/** Um painel aberto, para o bloqueio do Voltar: a posição da entrada em que abriu e o que fazer quando o Voltar é barrado. */
interface OpenPanel {
  opened: number | undefined
  onBlocked: () => void
}
/** os painéis abertos, o de cima por último (o Voltar fecha o de cima) */
const openPanels: OpenPanel[] = []

/**
 * A rajada de Voltar: o painel fechou pela recomposição do histórico (um Voltar barrado, ou um fechamento no meio dela),
 * mas a pessoa já tinha apertado Voltar de novo enquanto ele estava na tela, e esse Voltar só chega agora (num aparelho
 * lento, bem depois da decisão de fechar). Ele também é barrado (o roteador desfaz o passo): a tela fica, como o painel
 * prometia. A rajada vale enquanto o painel está na tela e por `BURST_AFTER_CLOSE_MS` depois de ele sumir dela (contados
 * da desmontagem, não da decisão, que num aparelho lento vem bem antes): um Voltar depois disso sai da tela como sempre.
 */
let burst: { opened: number; until: number } | null = null
const BURST_AFTER_CLOSE_MS = 400
/** teto, caso o painel nunca chegue a sumir da tela (quem o abriu não o fechou) */
const BURST_CEILING_MS = 3000
// o fim da rajada é um instante, comparado na hora de cada Voltar: num aparelho lento, um temporizador atrasaria
const inBurst = () => burst !== null && performance.now() < burst.until

/** O Voltar do sistema é barrado quando há um painel aberto (ou uma rajada dele) e o destino é anterior à entrada dele. */
function shouldBlockBack({ historyAction }: { historyAction: string }): boolean {
  if (historyAction !== 'POP') return false
  const top = openPanels[openPanels.length - 1]
  const opened = top ? top.opened : inBurst() ? burst!.opened : undefined
  if (opened === undefined) return false
  const next = historyIndex()
  return next !== undefined && next < opened && !takeAppBack()
}

/**
 * O bloqueio do Voltar, um só para o app inteiro (o roteador só consulta um bloqueio por vez), montado com a casca do app
 * e registrado desde o início. Um bloqueio montado junto com o painel só passaria a valer dois ciclos de efeitos depois de
 * o painel aparecer (o `useBlocker` registra num efeito, depois de outra renderização): um Voltar nesse meio tempo (dois
 * Voltar logo na abertura, num aparelho lento) saía da tela. Cada painel entra na lista de abertos antes de ser pintado.
 */
export function SheetBackGuard() {
  const blocker = useBlocker(shouldBlockBack)
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    blocker.reset()
    // o roteador já mandou desfazer o passo: o painel de cima espera o retorno dele (sem caminhar por conta própria antes)
    openPanels[openPanels.length - 1]?.onBlocked()
  }, [blocker])
  return null
}

/**
 * O botão ou gesto Voltar do sistema com o painel aberto fecha o painel e fica na tela (PR5b). O retorno é barrado pelo
 * bloqueio do app (`SheetBackGuard`), e o roteador desfaz o passo no histórico: nenhuma entrada a mais é criada, e o
 * próximo Voltar sai da tela como sempre. Só o Voltar: o Avançar segue normal. Um "Voltar" pedido pelo próprio app
 * (lib/nav) passa direto. Limites: a primeira tela aberta (sem tela do app antes) não tem para onde voltar dentro do app,
 * e o Voltar do sistema sai dele; numa entrada colada ou editada à mão, o Voltar também segue normal.
 */
function CloseOnBack({
  onClose,
  onDismiss,
  guard,
}: {
  onClose: () => void
  /** o painel some da tela na hora em que o fechamento é decidido */
  onDismiss: () => void
  guard: MutableRefObject<(() => void) | null>
}) {
  const dismiss = useRef(onDismiss)
  dismiss.current = onDismiss
  // fechar: sai da lista de abertos e some da tela no mesmo instante, e avisa quem o abriu
  const close = useRef(onClose)
  close.current = onClose
  const closeNow = () => {
    release()
    dismiss.current()
    close.current()
  }
  // a posição da entrada em que o painel abriu. O roteador só consegue desfazer o passo quando as duas entradas do
  // histórico são dele (têm índice); numa entrada colada ou editada à mão, desfazer viraria recarregar a página: aí o
  // Voltar segue normal. E só um destino antes desta entrada é um Voltar (depois dela, é o Avançar)
  const opened = useRef(historyIndex())
  // a própria entrada do painel (a chave que o roteador grava no histórico): só ela pode receber a limpeza ao fechar
  const entry = useRef(historyKey())
  // o fechamento à espera do retorno do roteador; desmontado antes (a tela saiu), não fecha mais nada
  const pending = useRef<(() => void) | null>(null)
  useEffect(() => () => pending.current?.(), [])
  const onPanelEntry = () => historyKey() === entry.current && historyIndex() === opened.current
  /**
   * Fecha o painel só quando a entrada dele for a atual no histórico. O roteador desfaz o Voltar com um `history.go`
   * que só termina depois: fechar antes disso faria a limpeza do painel (um `replace` na URL, como tirar `nova=1`) cair
   * em outra entrada, apagando-a. Um `popstate` que traga outra entrada não serve. Com dois Voltar seguidos, o
   * navegador descarta o `go` do roteador, que toma o 2º retorno pelo seu: se, passado um instante, a entrada atual
   * ainda for anterior à do painel, completa o caminho de volta até ela (`retryNow`: sem esperar um `popstate`, para o
   * fechamento pedido fora da entrada). No teto, fecha se estiver na entrada do painel; senão, não grava nada em
   * entrada nenhuma.
   */
  const closeOnEntry = (retryNow: boolean) => {
    // já à espera: a mesma espera serve (um 2º Voltar, ou um Fechar no meio da recomposição)
    if (pending.current) return
    let done = false
    let retry = 0
    const stop = () => {
      done = true
      pending.current = null
      window.removeEventListener('popstate', onPop)
      window.clearTimeout(timer)
      window.clearTimeout(retry)
    }
    const finish = () => {
      if (done) return
      stop()
      // um Voltar apertado enquanto o painel estava na tela pode chegar logo depois: ainda é desta rajada (até o painel
      // sumir da tela, na desmontagem)
      if (opened.current !== undefined) burst = { opened: opened.current, until: performance.now() + BURST_CEILING_MS }
      closeNow()
    }
    const walkBack = () => {
      const now = historyIndex()
      if (done || onPanelEntry() || now === undefined || opened.current === undefined || now >= opened.current) return
      window.history.go(opened.current - now)
    }
    const onPop = () => {
      window.clearTimeout(retry)
      if (onPanelEntry()) return finish()
      retry = window.setTimeout(walkBack, 80)
    }
    window.addEventListener('popstate', onPop)
    const timer = window.setTimeout(() => (onPanelEntry() ? finish() : stop()), 1500)
    pending.current = stop
    if (retryNow) retry = window.setTimeout(walkBack, 0)
  }
  // entra na lista de abertos antes de o painel ser pintado: desde o primeiro quadro em que ele aparece, o Voltar o fecha.
  // E sai dela no instante em que o fechamento é decidido, sem esperar a tela desmontá-lo (quem fecha pode levar uma
  // renderização de transição para isso, como a limpeza do `nova=1` na URL): um Voltar nesse meio tempo é da tela
  const blocked = useRef(() => closeOnEntry(false))
  blocked.current = () => closeOnEntry(false)
  const panel = useRef<OpenPanel | null>(null)
  const release = () => {
    const at = panel.current ? openPanels.indexOf(panel.current) : -1
    if (at >= 0) openPanels.splice(at, 1)
    panel.current = null
  }
  useLayoutEffect(() => {
    panel.current = { opened: opened.current, onBlocked: () => blocked.current() }
    openPanels.push(panel.current)
    return () => {
      release()
      // o painel saiu da tela: a rajada de Voltar dele termina logo depois
      if (burst) burst.until = Math.min(burst.until, performance.now() + BURST_AFTER_CLOSE_MS)
    }
    // release só lê refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // o fechamento pedido na tela (Fechar, Escape, o fundo) passa pela mesma guarda: com a recomposição em curso, quem
  // fecha é ela, ao voltar à entrada do painel; fora da entrada do painel, volta até ela antes de fechar; na entrada
  // (o caso de sempre) ou numa entrada sem índice do roteador, fecha na hora
  guard.current = () => {
    if (pending.current) return
    if (opened.current === undefined || entry.current === undefined || onPanelEntry()) return closeNow()
    closeOnEntry(true)
  }
  useEffect(() => () => {
    guard.current = null
  }, [guard])
  return null
}

/** A chave da entrada atual no histórico, quando ela foi criada pelo roteador. */
const historyKey = (): string | undefined => {
  const key = (window.history.state as { key?: unknown } | null)?.key
  return typeof key === 'string' ? key : undefined
}

/** A posição da entrada atual no histórico, quando ela foi criada pelo roteador (tem índice). */
const historyIndex = (): number | undefined => {
  const idx = (window.history.state as { idx?: unknown } | null)?.idx
  return typeof idx === 'number' ? idx : undefined
}

/**
 * Folha inferior no celular, diálogo centralizado no desktop. Entra com o fundo esmaecendo e o painel subindo; sai do
 * mesmo jeito, ao contrário (PR5b), já fora do caminho: sem foco, sem leitores de tela e sem receber toques enquanto
 * sai. Quem pediu menos movimento vê o painel sumir na hora.
 */
export function Sheet({ open: requested, onClose, title, children }: SheetProps) {
  // fechado pela guarda do Voltar: some na hora, sem esperar quem o abriu fechá-lo (isso pode levar uma renderização de
  // transição, como a limpeza do `nova=1` na URL). Quando quem o abriu fecha de fato, volta a poder abrir
  const [dismissed, setDismissed] = useState(false)
  if (dismissed && !requested) setDismissed(false)
  const open = requested && !dismissed
  const panel = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  // fechar pela tela (Fechar, Escape, o fundo) passa pela guarda do Voltar (CloseOnBack): nunca fecha, e nunca deixa a
  // limpeza do painel gravar, numa entrada do histórico que não é a dele
  const backGuard = useRef<(() => void) | null>(null)
  const requestClose = useRef(() => (backGuard.current ? backGuard.current() : closeRef.current()))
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
        requestClose.current()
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
      {open && <CloseOnBack onClose={onClose} onDismiss={() => setDismissed(true)} guard={backGuard} />}
      <div className={cn('absolute inset-0 bg-black/70 backdrop-blur-[2px]', open ? 'animate-fade' : 'animate-fade-out')} onClick={() => requestClose.current()} aria-hidden />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn(
          'relative max-h-[88dvh] w-full overflow-y-auto overscroll-contain rounded-t-[28px] border border-line bg-surface px-5 pb-[calc(env(safe-area-inset-bottom)+var(--spacing-page-inset)+var(--keyboard-inset,0px))] pt-3 shadow-card outline-none md:max-w-[440px] md:rounded-[24px] md:pb-[calc(1.5rem+var(--keyboard-inset,0px))]',
          open ? 'animate-sheet' : 'animate-sheet-out',
        )}
      >
        <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-line md:hidden" aria-hidden />
        <div className="flex items-center justify-between gap-3 pb-2">
          <h2 id={titleId} className="font-display text-[length:calc(var(--text-heading-xs)+1px)] font-bold text-ink">
            {content.title}
          </h2>
          <IconButton label="Fechar" onClick={() => requestClose.current()} className="-mr-2">
            <X size={20} />
          </IconButton>
        </div>
        {content.children}
      </div>
    </div>,
    document.body,
  )
}
