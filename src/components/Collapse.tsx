import { ChevronDown } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode, type SyntheticEvent } from 'react'
import { flushSync } from 'react-dom'
import { cn } from '../lib/cn'
import { EASE_OUT_SOFT, reducedMotion } from '../lib/motion'

/** O accordion: abrir leva 260 ms na curva de saída suave; recolher, 200 ms acelerando para fora. */
export const COLLAPSE_OPEN = { duration: 260, easing: EASE_OUT_SOFT }
export const COLLAPSE_CLOSE = { duration: 200, easing: 'ease-in' }

/** Folga além do fim da área visível: o corte do accordion nunca aparece na borda de baixo da tela. */
const VISIBLE_SLACK = 32

/**
 * Até onde a altura de `node` aparece na tela: do topo dele até o fim da área visível (com folga). Um conteúdo mais alto
 * que isso (um grupo do Treinar com dezenas de cartões, o roteiro perto da borda) só é visto até aqui: animar a altura
 * inteira faria a parte à vista mexer só no fim da curva (o recolher "instantâneo" da rodada 4).
 */
function visibleLimit(node: HTMLElement): number {
  const viewport = typeof window === 'undefined' ? 0 : (window.visualViewport?.height ?? window.innerHeight)
  return viewport + VISIBLE_SLACK - node.getBoundingClientRect().top
}

/**
 * A animação de um accordion em `node`: a altura vai de `from` a `to` (px), esmaecendo junto, com o conteúdo cortado
 * durante o caminho. A mesma para todo expansível do app (o roteiro de Hoje, os grupos do Treinar, o ponto de partida,
 * a Semana...). É a única animação de altura do app, de propósito: num bloco só, e só quando aberto ou recolhido por um
 * toque. `fade` falso: só a altura (uma lista que mostra mais itens, em que a prévia continua à vista).
 *
 * Só a parte à vista anima (rodada 4): abrindo, a altura vai até o fim da tela e o resto (abaixo da borda) entra no fim;
 * recolhendo, o que está abaixo da borda sai no primeiro quadro, sem ninguém ver, e a parte à vista recolhe a curva
 * inteira.
 *
 * Abrindo, no fim (ou no cancelamento) `node` volta ao normal. Recolhendo, a animação PARA no fim (`fill`), com o
 * conteúdo fechado, até quem a chamou fechar de fato (desmontar, esconder, fechar o `<details>`) e cancelá-la: sem isso,
 * entre o fim da animação e o fechamento, um quadro mostraria o conteúdo inteiro de novo (o "flick" da rodada 4).
 */
export function animateAccordion(node: HTMLElement, open: boolean, from: number, to: number, fade = true): Animation {
  const limit = visibleLimit(node)
  if (open && limit > from && limit < to) to = limit
  if (!open && limit > to && limit < from) from = limit
  node.style.overflow = 'clip'
  const animation = node.animate(
    fade
      ? [
          { height: `${from}px`, opacity: open ? 0 : 1 },
          { height: `${to}px`, opacity: open ? 1 : 0 },
        ]
      : [{ height: `${from}px` }, { height: `${to}px` }],
    { ...(open ? COLLAPSE_OPEN : COLLAPSE_CLOSE), fill: open ? 'none' : 'forwards', id: 'collapse' },
  )
  const clear = () => {
    if (node.getAnimations().some((a) => a.id === 'collapse' && a !== animation && a.playState !== 'idle')) return
    node.style.overflow = ''
  }
  if (open) animation.addEventListener('finish', clear)
  animation.addEventListener('cancel', clear)
  return animation
}

/**
 * Fecha de fato no fim do recolher, no mesmo quadro: `close` (o estado que esconde o conteúdo) é aplicado na hora
 * (`flushSync`) e só então a animação, parada no fim, é cancelada — nunca um quadro com o conteúdo de volta.
 */
function closeThen(animation: Animation, close: () => void) {
  flushSync(close)
  animation.cancel()
}

/**
 * Um conteúdo que abre e recolhe como accordion: a altura vai de zero à do conteúdo (e volta), esmaecendo junto, e o
 * que vem abaixo desce e sobe acompanhando, sem pulo. Só anima quando aberto ou recolhido por um toque (`animate`);
 * voltando a uma tela com ele aberto, já está lá. Recolhendo, o conteúdo sai da árvore de acessibilidade e dos toques
 * na hora e só deixa a tela no fim (`onClosed`). Com menos movimento, abre e fecha no lugar.
 *
 * `rest`: a altura que o bloco ocupa fechado (px; um respiro vazio no lugar do conteúdo). Abrindo, a altura parte dela;
 * recolhendo, volta a ela — o que vem abaixo nunca pula, nem no primeiro quadro.
 */
export function Collapse({ open, animate, rest = 0, keep, onClosed, className, children }: {
  open: boolean
  animate: boolean
  rest?: number
  /** fechado, o conteúdo continua no documento, escondido (`hidden`): para quem o referencia (aria-controls) */
  keep?: boolean
  onClosed?: () => void
  className?: string
  children: ReactNode
}) {
  const [shown, setShown] = useState(open)
  const el = useRef<HTMLDivElement>(null)
  const running = useRef<Animation | null>(null)
  // aberto agora: entra na tela já neste render (o efeito abaixo anima a partir da altura fechada)
  if (open && !shown) setShown(true)

  useLayoutEffect(() => {
    const node = el.current
    if (!node) return
    const interrupted = running.current
    const close = () => {
      setShown(false)
      onClosed?.()
    }
    if (!animate || reducedMotion() || typeof node.animate !== 'function') {
      running.current = null
      interrupted?.cancel()
      if (!open) close()
      return
    }
    // do ponto em que está (um toque no meio de outro abrir/recolher) ou do começo
    const from = interrupted ? node.getBoundingClientRect().height : open ? rest : node.offsetHeight
    running.current = null
    interrupted?.cancel()
    const to = open ? node.scrollHeight : rest
    const animation = animateAccordion(node, open, from, to)
    running.current = animation
    animation.finished.then(
      () => {
        if (running.current !== animation) return
        running.current = null
        if (!open) closeThen(animation, close)
      },
      () => undefined,
    )
    // só a troca de `open` anima (`animate` diz se a troca veio de um toque)
  }, [open])

  if (!shown && !keep) return rest ? <div aria-hidden style={{ height: rest }} /> : null
  return (
    <div
      ref={el}
      data-collapse={!shown ? 'closed' : open ? 'open' : 'closing'}
      hidden={!shown}
      inert={!open}
      aria-hidden={open || !shown ? undefined : true}
      className={className}
    >
      {children}
    </div>
  )
}

/**
 * Um `<details>` que abre e recolhe com o mesmo accordion (os grupos e o enunciado do Treinar, o "Como ler" da
 * Evolução, o aviso da Agenda). Continua um `<details>` de verdade: abrir por código (`details.open = true`) ou pelo
 * navegador (busca na página) abre na hora, sem animar; só o toque no resumo anima. O conteúdo fica montado (o
 * navegador o esconde fechado), e o resumo recebe `expanded` (a seta gira junto com o accordion).
 *
 * Com `open` + `onToggle` (o estado acompanha `open` sempre que ele muda) ou só `defaultOpen`.
 */
export function AccordionDetails({ open: controlled, defaultOpen = false, onToggle, summary, summaryClassName, className, bodyClassName, children }: {
  open?: boolean
  defaultOpen?: boolean
  onToggle?: (open: boolean) => void
  summary: (expanded: boolean) => ReactNode
  summaryClassName?: string
  className?: string
  bodyClassName?: string
  children: ReactNode
}) {
  // o estado é sempre próprio; `open` (quando dado) o acompanha a cada mudança. Quem só dá o estado inicial e guarda os
  // toques à parte, sem renderizar de novo (a memória dos grupos do Treinar), continua certo: o toque seguinte recolhe
  const [own, setOwn] = useState(controlled ?? defaultOpen)
  const [prop, setProp] = useState(controlled)
  if (controlled !== prop) {
    setProp(controlled)
    if (controlled !== undefined) setOwn(controlled)
  }
  const open = own
  const details = useRef<HTMLDetailsElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const running = useRef<Animation | null>(null)
  /** recolhendo: o `<details>` continua aberto até o fim do accordion, mas a seta já gira de volta */
  const [closing, setClosing] = useState(false)

  const set = (value: boolean) => {
    setOwn(value)
    onToggle?.(value)
  }

  const onSummaryClick = (event: MouseEvent<HTMLElement>) => {
    const node = details.current
    const content = body.current
    if (!node || !content) return
    event.preventDefault()
    const interrupted = running.current
    const height = content.getBoundingClientRect().height
    running.current = null
    interrupted?.cancel()
    const animate = typeof content.animate === 'function' && !reducedMotion()
    // durante o accordion, o esmaecer próprio do `<details>` (index.css) fica de fora: quem esmaece é o accordion
    const track = (animation: Animation) => {
      node.dataset.accordionRunning = ''
      const done = () => {
        if (running.current === animation || running.current === null) delete node.dataset.accordionRunning
      }
      animation.addEventListener('finish', done)
      animation.addEventListener('cancel', done)
      return animation
    }
    if (animate) node.dataset.accordionRunning = ''
    if (!open || closing) {
      // abrir (ou voltar atrás no meio do recolher): o estado e o atributo já, e o conteúdo cresce de onde está
      flushSync(() => {
        setClosing(false)
        set(true)
      })
      node.open = true
      if (animate) running.current = track(animateAccordion(content, true, interrupted ? height : 0, content.scrollHeight))
      return
    }
    if (!animate) return set(false)
    flushSync(() => setClosing(true))
    const animation = track(animateAccordion(content, false, height, 0))
    running.current = animation
    animation.finished.then(
      () => {
        if (running.current !== animation) return
        running.current = null
        // o `<details>` fecha e o esmaecer próprio volta no mesmo quadro em que a animação sai
        closeThen(animation, () => {
          setClosing(false)
          set(false)
        })
        delete node.dataset.accordionRunning
      },
      () => undefined,
    )
  }

  // aberto ou fechado por fora do toque (por código, pela busca do navegador): só acompanha, sem animar
  const onDetailsToggle = (event: SyntheticEvent<HTMLDetailsElement>) => {
    const value = event.currentTarget.open
    if (closing && value) return
    if (value !== open) {
      running.current?.cancel()
      running.current = null
      setClosing(false)
      set(value)
    }
  }

  return (
    <details ref={details} open={open || closing} onToggle={onDetailsToggle} data-accordion="" className={className}>
      <summary onClick={onSummaryClick} className={summaryClassName}>
        {summary(open && !closing)}
      </summary>
      <div ref={body} className={bodyClassName}>
        {children}
      </div>
    </details>
  )
}

/**
 * A seta de um expansível: gira meia volta ao abrir, no mesmo tempo e na mesma curva do accordion (260 ms na curva
 * suave ao abrir; 200 ms acelerando ao recolher), e volta em sincronia. Com menos movimento, vira na hora (index.css).
 */
export function ExpandChevron({ open, size = 18, from = 'down', className }: {
  open: boolean
  size?: number
  /** `down`: aponta para baixo e gira meia volta; `right` (no lugar do triângulo do `<details>`): aponta para o lado e gira para baixo */
  from?: 'down' | 'right'
  className?: string
}) {
  const angle = from === 'down' ? (open ? 'rotate-180' : 'rotate-0') : open ? 'rotate-0' : '-rotate-90'
  return (
    <ChevronDown
      size={size}
      aria-hidden
      data-expand-chevron={open ? 'open' : 'closed'}
      className={cn('shrink-0 transition-transform', angle, open ? 'duration-[260ms] ease-[cubic-bezier(0.2,0.7,0.2,1)]' : 'duration-200 ease-[ease-in]', className)}
    />
  )
}

/**
 * Uma lista com prévia que mostra o resto num toque ("+N atividades" / "Mostrar menos", na Semana): a mesma lista, com
 * os itens a mais entrando e saindo pelo mesmo accordion (só a altura; a prévia não esmaece). Devolve a referência da
 * lista e o alternar do botão. Com menos movimento, no lugar.
 */
export function useListReveal<T extends HTMLElement>(expanded: boolean, setExpanded: (value: boolean) => void, preview: number) {
  const ref = useRef<T>(null)
  const from = useRef<number | null>(null)
  const running = useRef<Animation | null>(null)
  useLayoutEffect(() => {
    const node = ref.current
    const start = from.current
    from.current = null
    if (!node || start === null || !expanded) return
    running.current?.cancel()
    running.current = animateAccordion(node, true, start, node.scrollHeight, false)
  }, [expanded])
  const toggle = () => {
    const node = ref.current
    const animate = !!node && typeof node.animate === 'function' && !reducedMotion()
    if (!node || !animate) return setExpanded(!expanded)
    const height = node.getBoundingClientRect().height
    const previous = running.current
    running.current = null
    previous?.cancel()
    if (!expanded) {
      from.current = height
      return setExpanded(true)
    }
    const cut = node.children[preview]?.getBoundingClientRect().top
    if (cut === undefined) return setExpanded(false)
    const animation = animateAccordion(node, false, height, cut - node.getBoundingClientRect().top, false)
    running.current = animation
    animation.finished.then(
      () => {
        if (running.current !== animation) return
        running.current = null
        closeThen(animation, () => setExpanded(false))
      },
      () => undefined,
    )
  }
  return { ref, toggle }
}
