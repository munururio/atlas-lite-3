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

/**
 * Tocar num segmento: o indicador desliza do atual para o novo, na curva de saída suave do app. A referência é a pílula
 * Esta/Próxima da Semana (rodada 3: "muito boa"): 220 ms para andar o passo dela, 50 px. Pílulas maiores andam mais;
 * com a mesma duração, uma pílula de 115 px (Hoje/Semana) correria 2,3× mais rápido ("dura e rápida"). A duração cresce
 * com a raiz cúbica da distância (a curva é a mesma): passos maiores levam um pouco mais, sem ficar lentos.
 */
export const SLIDE = { duration: 220, easing: EASE_OUT_SOFT }
export const SLIDE_REFERENCE_STEP = 50
export const SLIDE_MAX = 340

/** O deslize para uma distância (px): a curva da referência, a duração proporcional (ver `SLIDE`). */
export function slideTiming(distance: number): { duration: number; easing: string } {
  const scaled = SLIDE.duration * Math.cbrt(Math.max(distance, 0) / SLIDE_REFERENCE_STEP)
  return { duration: Math.round(Math.min(SLIDE_MAX, Math.max(SLIDE.duration, scaled))), easing: SLIDE.easing }
}

/** Segurar o dedo na bolha: ela cresce por igual (o mesmo "levantar" do arraste, `DRAG_LIFT`), rápido e na curva suave. */
export const PRESS = { duration: 140, easing: EASE_OUT_SOFT }
/** Um indicador que aparece onde não havia nenhum aceso: esmaece e cresce um pouco no lugar. */
export const APPEAR = { duration: 180, easing: EASE_OUT_SOFT, scale: 0.85 }
/** Soltar o arraste: a bolha encaixa no segmento com um pequeno passo além e volta (o encaixe). */
export const SNAP = { duration: 260, easing: 'cubic-bezier(0.3, 1.35, 0.5, 1)' }

/**
 * Segurando (e arrastando), a bolha cresce por igual em todas as direções ("levantada pelo dedo": a mesma escala na
 * largura e na altura, a partir do centro); no arraste, além disso, estica no sentido do movimento com a velocidade.
 */
export const DRAG_LIFT = 0.12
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

/** A caixa crescida em `by` (fração) para todos os lados, com o mesmo centro. */
export function grownBox(box: Box, by: number): Box {
  const width = box.width * (1 + by)
  const height = box.height * (1 + by)
  return { x: box.x - (width - box.width) / 2, y: box.y - (height - box.height) / 2, width, height }
}

/** A distância entre duas caixas (pelos cantos). */
export const boxDistance = (a: Box, b: Box) => Math.hypot(a.x - b.x, a.y - b.y)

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
