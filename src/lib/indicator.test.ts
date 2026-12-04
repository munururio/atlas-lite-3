import { describe, expect, it } from 'vitest'
import { boxTransform, DRAG_LIFT, DRAG_STRETCH_MAX, grownBox, nearestIndex, PRESS, readTransform, SLIDE, SLIDE_MAX, slideTiming, SNAP, stretchedBox, type Box } from './indicator'

// PR3 do APK, rodada 2: a geometria do indicador deslizante (barra de abas, controles segmentados)
const tabs: Box[] = [0, 1, 2, 3].map((i) => ({ x: 20 + i * 100, y: 14, width: 56, height: 32 }))
const base = tabs[0]
const centerOf = (b: Box) => b.x + b.width / 2

describe('indicador deslizante', () => {
  it('o transform leva o elemento do tamanho base à caixa (translate + scale, a partir do canto)', () => {
    expect(boxTransform(tabs[2], base)).toBe('translate(220px, 14px) scale(1, 1)')
    expect(boxTransform({ x: 10, y: 4, width: 112, height: 16 }, base)).toBe('translate(10px, 4px) scale(2, 0.5)')
  })

  it('lê de volta a caixa pelo transform calculado (para continuar um deslize interrompido de onde ele está)', () => {
    expect(readTransform('matrix(2, 0, 0, 0.5, 10, 4)', base)).toEqual({ x: 10, y: 4, width: 112, height: 16 })
    expect(readTransform('none', base)).toEqual({ x: 0, y: 0, width: 56, height: 32 })
    const there = { x: 133.5, y: 14, width: 61.6, height: 34.56 }
    const back = readTransform(`matrix(${there.width / 56}, 0, 0, ${there.height / 32}, ${there.x}, ${there.y})`, base)
    expect(back.x).toBeCloseTo(there.x)
    expect(back.width).toBeCloseTo(there.width)
  })

  it('o segmento mais perto do dedo, nos dois eixos', () => {
    expect(nearestIndex(tabs, 0)).toBe(0)
    expect(nearestIndex(tabs, centerOf(tabs[1]) + 49)).toBe(1)
    expect(nearestIndex(tabs, centerOf(tabs[1]) + 51)).toBe(2)
    expect(nearestIndex(tabs, 9999)).toBe(3)
    expect(nearestIndex([], 10)).toBe(-1)
    const column: Box[] = [0, 1, 2].map((i) => ({ x: 8, y: i * 72, width: 48, height: 32 }))
    expect(nearestIndex(column, 150, 'y')).toBe(2)
  })

  it('no arraste: centrada no dedo, sem passar das pontas, crescida e esticada pela velocidade', () => {
    const still = stretchedBox(tabs, base, 170, 'x', 0, true)
    expect(centerOf(still)).toBeCloseTo(170)
    expect(still.width).toBeCloseTo(base.width * (1 + DRAG_LIFT))
    expect(still.height).toBeCloseTo(base.height * (1 + DRAG_LIFT))
    // a altura cresce para os dois lados: o centro vertical fica no lugar
    expect(still.y + still.height / 2).toBeCloseTo(base.y + base.height / 2)
    const fast = stretchedBox(tabs, base, 170, 'x', 0.4, true)
    expect(fast.width).toBeGreaterThan(still.width)
    expect(stretchedBox(tabs, base, 170, 'x', -0.4, true).width, 'para os dois lados').toBeCloseTo(fast.width)
    expect(stretchedBox(tabs, base, 170, 'x', 50, true).width, 'esticar tem teto').toBeCloseTo(base.width * (1 + DRAG_LIFT + DRAG_STRETCH_MAX))
    // além da primeira ou da última aba, a bolha para no centro dela
    expect(centerOf(stretchedBox(tabs, base, -40, 'x', 0, true))).toBeCloseTo(centerOf(tabs[0]))
    expect(centerOf(stretchedBox(tabs, base, 900, 'x', 0, true))).toBeCloseTo(centerOf(tabs[3]))
  })

  it('com menos movimento, o arraste só acompanha o dedo, do tamanho de sempre', () => {
    const plain = stretchedBox(tabs, base, 170, 'x', 0.8, false)
    expect(plain).toEqual({ x: 170 - 28, y: 14, width: 56, height: 32 })
  })

  it('tempos curtos: deslizar e encaixar em no máximo 260 ms; o encaixe passa um pouco do ponto e volta', () => {
    expect(SLIDE.duration).toBeLessThanOrEqual(250)
    expect(SNAP.duration).toBeLessThanOrEqual(260)
    const [, , , y2] = /cubic-bezier\(([^)]+)\)/.exec(SNAP.easing)![1].split(',').map(Number)
    expect(y2, 'curva com passo além (overshoot)').toBeLessThanOrEqual(1)
    expect(Number(/cubic-bezier\(([^)]+)\)/.exec(SNAP.easing)![1].split(',')[1]), 'overshoot').toBeGreaterThan(1)
  })

  it('rodada 3 (item 4): todas as pílulas com o deslize da Esta/Próxima — a mesma curva, a duração pela raiz cúbica do passo', () => {
    // a referência: 50 px em 220 ms
    expect(slideTiming(50)).toEqual({ duration: 220, easing: SLIDE.easing })
    // passos menores não ficam mais rápidos que a referência
    expect(slideTiming(10).duration).toBe(220)
    expect(slideTiming(0).duration).toBe(220)
    // Hoje/Semana (115 px), a barra (90 px), Caminho/Habilidades (170 px)
    expect(slideTiming(115).duration).toBe(Math.round(220 * Math.cbrt(115 / 50)))
    expect(slideTiming(115).duration).toBeGreaterThan(280)
    expect(slideTiming(90).duration).toBe(268)
    expect(slideTiming(170).duration).toBe(331)
    // com teto, e a velocidade média ainda cresce com o passo (passos maiores, um pouco mais rápidos, sem ficar duros)
    expect(slideTiming(5000).duration).toBe(SLIDE_MAX)
    expect(115 / slideTiming(115).duration).toBeLessThan((115 / 50) * (50 / 220))
    for (const d of [10, 50, 90, 115, 170, 400]) expect(slideTiming(d).easing).toBe(SLIDE.easing)
  })

  it('rodada 3 (item 1): segurar a bolha a faz crescer por igual — largura e altura na mesma escala, mesmo centro', () => {
    const grown = grownBox(base, DRAG_LIFT)
    expect(grown.width / base.width).toBeCloseTo(1 + DRAG_LIFT)
    expect(grown.height / base.height).toBeCloseTo(1 + DRAG_LIFT)
    expect(grown.x + grown.width / 2).toBeCloseTo(base.x + base.width / 2)
    expect(grown.y + grown.height / 2).toBeCloseTo(base.y + base.height / 2)
    expect(DRAG_LIFT, 'perceptível, e discreto').toBeGreaterThanOrEqual(0.1)
    expect(DRAG_LIFT).toBeLessThanOrEqual(0.15)
    expect(PRESS.duration).toBeLessThanOrEqual(160)
  })
})
