/*
 * A geometria do indicador deslizante (components/SlidingIndicator): onde fica cada segmento, qual está mais perto do
 * dedo e como a bolha estica no arraste. Funções puras, testadas sem navegador.
 */
import { EASE_OUT_SOFT } from './motion'

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** Tocar num segmento: o indicador desliza do atual para o novo, na curva de saída suave do app. */
export const SLIDE = { duration: 220, easing: EASE_OUT_SOFT }
/** Soltar o arraste: a bolha encaixa no segmento com um pequeno passo além e volta (o encaixe). */
export const SNAP = { duration: 260, easing: 'cubic-bezier(0.3, 1.35, 0.5, 1)' }

/** No arraste, a bolha cresce um pouco ("levantada pelo dedo") e estica no sentido do movimento com a velocidade. */
export const DRAG_LIFT = 0.08
export const DRAG_STRETCH_MAX = 0.35
const STRETCH_PER_SPEED = 0.5 // por px/ms

/** O transform que leva um elemento do tamanho `base` (no estilo, origem no canto) à caixa `box`. */
export function boxTransform(box: Box, base: Box): string {
  const sx = base.width ? box.width / base.width : 1
  const sy = base.height ? box.height / base.height : 1
  return `translate(${round(box.x)}px, ${round(box.y)}px) scale(${round(sx, 4)}, ${round(sy, 4)})`
}

/** A caixa em que um elemento do tamanho `base` está, pelo transform calculado (`matrix(...)` ou `none`). */
export function readTransform(transform: string, base: Box): Box {
  const match = /^matrix\(([^)]+)\)$/.exec(transform.trim())
  if (!match) return { x: 0, y: 0, width: base.width, height: base.height }
  const [a, , , d, e, f] = match[1].split(',').map((n) => Number(n.trim()))
  return { x: e, y: f, width: a * base.width, height: d * base.height }
}

const center = (box: Box, axis: 'x' | 'y') => (axis === 'x' ? box.x + box.width / 2 : box.y + box.height / 2)

/** O segmento cujo centro está mais perto do ponto (no eixo); -1 sem segmentos. */
export function nearestIndex(boxes: Box[], point: number, axis: 'x' | 'y' = 'x'): number {
  let best = -1
  let distance = Infinity
  boxes.forEach((box, i) => {
    const d = Math.abs(center(box, axis) - point)
    if (d < distance) {
      best = i
      distance = d
    }
  })
  return best
}

/**
 * A bolha no arraste: centrada no dedo (sem passar do primeiro nem do último segmento), crescida e esticada pela
 * velocidade no sentido do eixo. Sem `stretch` (menos movimento), só acompanha o dedo, do tamanho de sempre.
 */
export function stretchedBox(boxes: Box[], base: Box, point: number, axis: 'x' | 'y', velocity: number, stretch: boolean): Box {
  if (!boxes.length) return base
  const first = center(boxes[0], axis)
  const last = center(boxes[boxes.length - 1], axis)
  const at = Math.min(Math.max(point, Math.min(first, last)), Math.max(first, last))
  const along = stretch ? 1 + DRAG_LIFT + Math.min(DRAG_STRETCH_MAX, Math.abs(velocity) * STRETCH_PER_SPEED) : 1
  const across = stretch ? 1 + DRAG_LIFT : 1
  if (axis === 'x') {
    const width = base.width * along
    const height = base.height * across
    return { x: at - width / 2, y: base.y + (base.height - height) / 2, width, height }
  }
  const height = base.height * along
  const width = base.width * across
  return { x: base.x + (base.width - width) / 2, y: at - height / 2, width, height }
}

function round(n: number, digits = 2) {
  const f = 10 ** digits
  return Math.round(n * f) / f
}
