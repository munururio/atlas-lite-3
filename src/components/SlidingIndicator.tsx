import { useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react'
import { cn } from '../lib/cn'
import { reducedMotion } from '../lib/motion'
import { APPEAR, boxDistance, boxTransform, DRAG_LIFT, grownBox, nearestIndex, PRESS, readTransform, slideTiming, SNAP, stretchedBox, type Box } from '../lib/indicator'

/**
 * O indicador laranja deslizante de toda pílula do app: a barra de abas, a lateral do computador, os controles
 * segmentados (Hoje/Semana, Esta/Próxima, Caminho/Habilidades) e o nível do ponto de partida. Um elemento só, atrás dos
 * segmentos, que vai de um segmento ao outro só com transform (translate + scale a partir do canto): nada de layout por
 * quadro.
 *
 * Como usar: o recipiente é `relative` e marca cada segmento com `data-segment` (na ordem); dentro do segmento, a forma
 * acesa é o `[data-pill]` (ou o próprio segmento). O segmento aceso não pinta o próprio fundo: quem pinta é este
 * indicador. `active` -1: nenhum aceso (o indicador some; o próximo aceso aparece esmaecendo no lugar).
 *
 * Toque: `moveTo` desliza já, antes de a tela mudar (o roteador só acende o segmento novo quando a tela nova chega).
 * Segurar (a barra de abas): `press` faz a bolha crescer sob o dedo, `release` a devolve. Arraste: `drag` leva a bolha
 * com o dedo, esticando com a velocidade; `settle` encaixa no segmento.
 *
 * `continuity`: o mesmo seletor em duas telas (Hoje e Semana montam cada uma o seu). A instância que sai entrega o
 * deslize em curso, e a que entra o continua do mesmo ponto e no mesmo tempo, em vez de nascer já no destino.
 *
 * Com menos movimento, tudo acontece no lugar, sem deslizar, crescer nem esticar.
 */
export interface IndicatorHandle {
  moveTo(index: number): void
  /** a bolha no ponto do dedo (coordenada do eixo, na tela), esticada pela velocidade em px/ms */
  drag(point: number, velocity: number): void
  /** o segmento mais perto de um ponto da tela */
  nearest(point: number): number
  settle(index: number): void
  /** o dedo segurando a bolha: ela cresce um pouco */
  press(): void
  /** o dedo soltou sem arrastar: a bolha volta ao tamanho */
  release(): void
}

/** A caixa da forma acesa de cada segmento, relativa ao recipiente, pelas medidas de layout (sem as escalas de toque). */
function segmentBoxes(container: HTMLElement): Box[] {
  return [...container.querySelectorAll<HTMLElement>('[data-segment]')].map((segment) => {
    const pill = segment.querySelector<HTMLElement>('[data-pill]') ?? segment
    let x = 0
    let y = 0
    let node: HTMLElement | null = pill
    while (node && node !== container) {
      x += node.offsetLeft
      y += node.offsetTop
      node = node.offsetParent as HTMLElement | null
    }
    if (node !== container) {
      // fora da cadeia de posicionamento (recipiente sem `relative`): pelas caixas na tela
      const c = container.getBoundingClientRect()
      const r = pill.getBoundingClientRect()
      return { x: r.left - c.left, y: r.top - c.top, width: r.width, height: r.height }
    }
    return { x, y, width: pill.offsetWidth, height: pill.offsetHeight }
  })
}

type Timing = { duration: number; easing: string }

/** Um deslize em curso, para continuar noutra instância (`continuity`): caixas na tela e o início no relógio do documento. */
interface Flight {
  from: Box
  to: Box
  timing: Timing
  start: number
}
const flights = new Map<string, Flight>()

const now = () => Number(document.timeline?.currentTime ?? performance.now())
const shift = (box: Box, dx: number, dy: number): Box => ({ ...box, x: box.x + dx, y: box.y + dy })

export function SlidingIndicator({ active, axis = 'x', className, handle, continuity }: {
  active: number
  axis?: 'x' | 'y'
  className?: string
  handle?: Ref<IndicatorHandle>
  continuity?: string
}) {
  const el = useRef<HTMLSpanElement>(null)
  /** o segmento em que o indicador está (ou para onde vai) e a caixa base dele (largura e altura no estilo) */
  const at = useRef<{ index: number; box: Box } | null>(null)
  const running = useRef<Animation | null>(null)
  /** o deslize em curso (caixas relativas ao recipiente), para entregar a outra instância */
  const flight = useRef<Flight | null>(null)
  /** o recipiente mudou de tamanho no meio de uma animação: mede de novo quando ela terminar */
  const resized = useRef(false)
  const pressed = useRef(false)
  const activeNow = useRef(active)
  activeNow.current = active

  const container = () => el.current?.parentElement ?? null

  /** a animação em curso; no fim ou no cancelamento ela deixa de ser a atual (e uma medida adiada acontece) */
  const run = (animation: Animation, travel: Flight | null = null) => {
    running.current = animation
    flight.current = travel
    const done = () => {
      if (running.current !== animation) return
      running.current = null
      flight.current = null
      if (resized.current) {
        resized.current = false
        place(at.current?.index ?? activeNow.current)
      }
    }
    animation.addEventListener('finish', done)
    animation.addEventListener('cancel', done)
  }

  /**
   * Para tudo o que move o indicador: a animação em curso e as que ficaram presas no fim (`fill`, a bolha crescida ao
   * segurar: terminada, ela sai de `running`, mas continuaria valendo por cima do estilo).
   */
  const stop = (node: HTMLElement) => {
    const previous = running.current
    running.current = null
    flight.current = null
    previous?.cancel()
    for (const animation of node.getAnimations?.() ?? []) if ((animation as Animation & { id: string }).id === 'indicator') animation.cancel()
    pressed.current = false
  }

  /** põe o indicador no segmento, sem animar; devolve a caixa ou nada (sem segmento, ou recipiente sem tamanho) */
  const place = (index: number): Box | null => {
    const node = el.current
    const parent = container()
    if (!node || !parent) return null
    stop(node)
    const box = index >= 0 ? segmentBoxes(parent)[index] : undefined
    if (!box || box.width < 1 || box.height < 1) {
      node.style.opacity = '0'
      at.current = null
      return null
    }
    node.style.width = `${box.width}px`
    node.style.height = `${box.height}px`
    node.style.transform = boxTransform(box, box)
    node.style.opacity = '1'
    at.current = { index, box }
    return box
  }

  const animated = () => {
    const node = el.current
    return !!node && typeof node.animate === 'function' && !reducedMotion()
  }

  /** onde o indicador está agora na tela (no meio de um deslize, de um arraste ou crescido) */
  const current = (): Box | null => {
    const node = el.current
    return node && at.current ? readTransform(getComputedStyle(node).transform, at.current.box) : null
  }

  /** anima de `from` (caixa relativa) até a caixa do segmento já posta */
  const travel = (from: Box, box: Box, timing: Timing, currentTime = 0) => {
    const node = el.current!
    const animation = node.animate([{ transform: boxTransform(from, box) }, { transform: boxTransform(box, box) }], { ...timing, id: 'indicator' })
    if (currentTime > 0) animation.currentTime = currentTime
    run(animation, { from, to: box, timing, start: now() - currentTime })
  }

  /** aparece no segmento (nenhum estava aceso): esmaece e cresce um pouco no lugar */
  const appear = (index: number) => {
    const box = place(index)
    if (!box || !animated()) return
    const small = grownBox(box, APPEAR.scale - 1)
    run(
      el.current!.animate(
        [
          { opacity: 0, transform: boxTransform(small, box) },
          { opacity: 1, transform: boxTransform(box, box) },
        ],
        { duration: APPEAR.duration, easing: APPEAR.easing, id: 'indicator' },
      ),
    )
  }

  /** desliza do lugar em que o indicador está agora (no meio de outro deslize ou arraste) até o segmento */
  const slideTo = (index: number, timing?: Timing) => {
    if (!at.current) return appear(index)
    if (!animated()) return void place(index)
    const from = current()!
    const box = place(index)
    if (!box) return
    if (boxDistance(from, box) < 0.5 && Math.abs(from.width - box.width) < 0.5 && Math.abs(from.height - box.height) < 0.5) return
    travel(from, box, timing ?? slideTiming(boxDistance(from, box)))
  }

  /** a primeira medida: no lugar ou, se outra instância entregou um deslize em curso, continuando-o */
  const first = (index: number) => {
    const handed = continuity ? flights.get(continuity) : undefined
    if (continuity) flights.delete(continuity)
    const box = place(index)
    const parent = container()
    if (!handed || !box || !parent || !animated()) return
    const elapsed = now() - handed.start
    if (elapsed >= handed.timing.duration) return
    const origin = parent.getBoundingClientRect()
    const from = shift(handed.from, -origin.left, -origin.top)
    const to = shift(handed.to, -origin.left, -origin.top)
    // o mesmo destino: continua o mesmo deslize, do ponto do tempo em que estava; outro destino: desliza de onde estava
    if (boxDistance(to, box) < 1) travel(from, box, handed.timing, elapsed)
    else travel(from, box, slideTiming(boxDistance(from, box)))
  }

  const mounted = useRef(false)
  useLayoutEffect(() => {
    if (!mounted.current) {
      mounted.current = true
      return first(active)
    }
    if (at.current?.index === active) return
    if (active < 0) place(active)
    else slideTo(active)
  }, [active])

  // o recipiente mudou de tamanho (fonte carregada, rotação, largura): o indicador acompanha no lugar, no segmento de
  // agora; no meio de uma animação, mede de novo quando ela terminar (sem cortá-la)
  useLayoutEffect(() => {
    const parent = container()
    if (!parent || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (running.current) resized.current = true
      else place(at.current?.index ?? activeNow.current)
    })
    observer.observe(parent)
    return () => observer.disconnect()
  }, [])

  // a instância sai no meio de um deslize (Hoje ⇄ Semana trocam o cabeçalho): entrega o deslize, na tela, à próxima
  useLayoutEffect(() => {
    const node = el.current
    return () => {
      const travelling = flight.current
      const parent = node?.parentElement
      if (!continuity || !travelling || !running.current || !parent) return
      const origin = parent.getBoundingClientRect()
      flights.set(continuity, {
        ...travelling,
        from: shift(travelling.from, origin.left, origin.top),
        to: shift(travelling.to, origin.left, origin.top),
      })
      // só vale para a próxima montagem, logo em seguida
      setTimeout(() => flights.delete(continuity), travelling.timing.duration)
    }
  }, [continuity])

  useImperativeHandle(handle, () => ({
    moveTo(index) {
      if (at.current?.index === index && !pressed.current) return
      slideTo(index)
    },
    drag(point, velocity) {
      const node = el.current
      const parent = container()
      const base = at.current
      if (!node || !parent || !base) return
      stop(node)
      const rect = parent.getBoundingClientRect()
      const local = axis === 'x' ? point - rect.left : point - rect.top
      const box = stretchedBox(segmentBoxes(parent), base.box, local, axis, reducedMotion() ? 0 : velocity, !reducedMotion())
      node.style.transform = boxTransform(box, base.box)
    },
    nearest(point) {
      const parent = container()
      if (!parent) return activeNow.current
      const rect = parent.getBoundingClientRect()
      return nearestIndex(segmentBoxes(parent), axis === 'x' ? point - rect.left : point - rect.top, axis)
    },
    settle(index) {
      if (!at.current) return void place(index)
      // do ponto em que o dedo soltou, mesmo que seja o segmento em que já estava
      if (!animated()) return void place(index)
      const from = current()!
      const box = place(index)
      if (box) travel(from, box, SNAP)
    },
    press() {
      const base = at.current
      if (!base || pressed.current || !animated()) return
      const from = current()!
      const lifted = grownBox(base.box, DRAG_LIFT)
      const previous = running.current
      running.current = null
      previous?.cancel()
      pressed.current = true
      run(el.current!.animate([{ transform: boxTransform(from, base.box) }, { transform: boxTransform(lifted, base.box) }], { ...PRESS, fill: 'forwards', id: 'indicator' }))
    },
    release() {
      if (!pressed.current || !at.current) return
      const from = current()!
      const box = place(at.current.index)
      if (box && animated()) travel(from, box, PRESS)
    },
  }))

  return (
    <span
      ref={el}
      aria-hidden
      data-sliding-indicator=""
      // antes da primeira medida, invisível (a medida acontece antes de pintar; depois, a opacidade fica no estilo)
      className={cn('pointer-events-none absolute left-0 top-0 origin-top-left opacity-0 will-change-transform', className)}
    />
  )
}
