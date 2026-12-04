import { useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react'
import { cn } from '../lib/cn'
import { reducedMotion } from '../lib/motion'
import { boxTransform, nearestIndex, readTransform, SLIDE, SNAP, stretchedBox, type Box } from '../lib/indicator'

/**
 * O indicador laranja deslizante de toda pílula do app: a barra de abas, a lateral do computador e os controles
 * segmentados (Hoje/Semana, Esta/Próxima, Caminho/Habilidades). Um elemento só, atrás dos segmentos, que vai de um
 * segmento ao outro só com transform (translate + scale a partir do canto): nada de layout por quadro.
 *
 * Como usar: o recipiente é `relative` e marca cada segmento com `data-segment` (na ordem); dentro do segmento, a forma
 * acesa é o `[data-pill]` (ou o próprio segmento). O segmento aceso não pinta o próprio fundo: quem pinta é este
 * indicador. `active` -1: nenhum aceso (o indicador some).
 *
 * Toque: `moveTo` desliza já, antes de a tela mudar (o roteador só acende o segmento novo quando a tela nova chega).
 * Arraste (a barra de abas): `drag` leva a bolha com o dedo, esticando com a velocidade; `settle` encaixa no segmento.
 * Com menos movimento, tudo acontece no lugar, sem deslizar nem esticar.
 */
export interface IndicatorHandle {
  moveTo(index: number): void
  /** a bolha no ponto do dedo (coordenada do eixo, na tela), esticada pela velocidade em px/ms */
  drag(point: number, velocity: number): void
  /** o segmento mais perto de um ponto da tela */
  nearest(point: number): number
  settle(index: number): void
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

export function SlidingIndicator({ active, axis = 'x', className, handle }: {
  active: number
  axis?: 'x' | 'y'
  className?: string
  handle?: Ref<IndicatorHandle>
}) {
  const el = useRef<HTMLSpanElement>(null)
  /** o segmento em que o indicador está (ou para onde vai) e a caixa base dele (largura e altura no estilo) */
  const at = useRef<{ index: number; box: Box } | null>(null)
  const running = useRef<Animation | null>(null)

  const container = () => el.current?.parentElement ?? null

  /** põe o indicador no segmento, sem animar; devolve a caixa ou nada (sem segmento, ou recipiente sem tamanho) */
  const place = (index: number): Box | null => {
    const node = el.current
    const parent = container()
    if (!node || !parent) return null
    running.current?.cancel()
    running.current = null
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

  /** desliza do lugar em que o indicador está agora (no meio de outro deslize ou arraste) até o segmento */
  const slideTo = (index: number, timing: { duration: number; easing: string }) => {
    const node = el.current
    const from = at.current
    if (!node || !from || reducedMotion() || typeof node.animate !== 'function') return void place(index)
    const current = readTransform(getComputedStyle(node).transform, from.box)
    const box = place(index)
    if (!box) return
    if (Math.abs(current.x - box.x) < 0.5 && Math.abs(current.y - box.y) < 0.5 && Math.abs(current.width - box.width) < 0.5) return
    running.current = node.animate([{ transform: boxTransform(current, box) }, { transform: boxTransform(box, box) }], { ...timing, id: 'indicator' })
  }

  useLayoutEffect(() => {
    if (at.current?.index === active) return
    if (!at.current || active < 0) place(active)
    else slideTo(active, SLIDE)
  }, [active])

  // o recipiente mudou de tamanho (fonte carregada, rotação, largura): o indicador acompanha no lugar, sem deslizar
  useLayoutEffect(() => {
    const parent = container()
    if (!parent || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (!running.current) place(at.current?.index ?? active)
    })
    observer.observe(parent)
    return () => observer.disconnect()
  }, [])

  useImperativeHandle(handle, () => ({
    moveTo(index) {
      if (at.current?.index === index) return
      if (!at.current) place(index)
      else slideTo(index, SLIDE)
    },
    drag(point, velocity) {
      const node = el.current
      const parent = container()
      const base = at.current
      if (!node || !parent || !base) return
      running.current?.cancel()
      running.current = null
      const rect = parent.getBoundingClientRect()
      const local = axis === 'x' ? point - rect.left : point - rect.top
      const box = stretchedBox(segmentBoxes(parent), base.box, local, axis, reducedMotion() ? 0 : velocity, !reducedMotion())
      node.style.transform = boxTransform(box, base.box)
    },
    nearest(point) {
      const parent = container()
      if (!parent) return active
      const rect = parent.getBoundingClientRect()
      return nearestIndex(segmentBoxes(parent), axis === 'x' ? point - rect.left : point - rect.top, axis)
    },
    settle(index) {
      if (!at.current) return void place(index)
      // do ponto em que o dedo soltou, mesmo que seja o segmento em que já estava
      const node = el.current
      if (!node || reducedMotion() || typeof node.animate !== 'function') return void place(index)
      const current = readTransform(getComputedStyle(node).transform, at.current.box)
      const box = place(index)
      if (box) running.current = node.animate([{ transform: boxTransform(current, box) }, { transform: boxTransform(box, box) }], { ...SNAP, id: 'indicator' })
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
