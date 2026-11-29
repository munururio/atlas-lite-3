import { afterEach, describe, expect, it, vi } from 'vitest'
import { PAGE_MOTION, pageMotion } from './motion'
import { markAppBack, takeAppBack } from './nav'

// PR5b: qual transição cada navegação ganha, e que todas são curtas e só de opacidade/transform
const TABS = ['/', '/treinar', '/aprender', '/evolucao']

describe('pageMotion', () => {
  it('trocar de aba pela barra: só esmaecer', () => {
    expect(pageMotion('/', '/treinar', 'PUSH', TABS)).toBe('tab')
    expect(pageMotion('/treinar/x', '/aprender', 'PUSH', TABS)).toBe('tab')
    expect(pageMotion('/aprender', '/', 'REPLACE', TABS)).toBe('tab')
  })

  it('abrir um detalhe (questão, habilidade, módulo, biblioteca) entra com movimento; trocar de questão também', () => {
    expect(pageMotion('/treinar', '/treinar/exemplo-1', 'PUSH', TABS)).toBe('enter')
    expect(pageMotion('/aprender', '/habilidade/cnt.pfc', 'PUSH', TABS)).toBe('enter')
    expect(pageMotion('/aprender', '/aprender/biblioteca', 'PUSH', TABS)).toBe('enter')
    expect(pageMotion('/treinar/a', '/treinar/b', 'REPLACE', TABS)).toBe('enter')
  })

  it('voltar (e a primeira tela do app) só esmaece, mais curto', () => {
    expect(pageMotion('/treinar/exemplo-1', '/treinar', 'POP', TABS)).toBe('back')
    expect(pageMotion('/evolucao', '/', 'POP', TABS)).toBe('back')
    expect(pageMotion(null, '/', 'POP', TABS)).toBe('back')
  })

  it('Hoje ⇄ Semana e a mesma tela (filtros na URL, maiúsculas, barra final) não animam', () => {
    expect(pageMotion('/', '/semana', 'PUSH', TABS)).toBe('none')
    expect(pageMotion('/semana', '/', 'POP', TABS)).toBe('none')
    expect(pageMotion('/treinar', '/treinar', 'REPLACE', TABS)).toBe('none')
    expect(pageMotion('/Treinar/', '/treinar', 'PUSH', TABS)).toBe('none')
  })

  it('as transições: curtas (≤ 250 ms) e só de opacidade e transform', () => {
    for (const { keyframes, duration } of Object.values(PAGE_MOTION)) {
      expect(duration).toBeLessThanOrEqual(250)
      for (const frame of keyframes) for (const key of Object.keys(frame)) expect(['opacity', 'transform', 'offset']).toContain(key)
    }
    // voltar não desloca nada (a devolução da rolagem mede posições)
    expect(PAGE_MOTION.back.keyframes.every((f) => !('transform' in f))).toBe(true)
    expect(PAGE_MOTION.tab.keyframes.every((f) => !('transform' in f))).toBe(true)
  })
})

describe('Voltar pedido pelo app', () => {
  afterEach(() => vi.useRealTimers())

  it('a marca vale para o próximo retorno, uma vez, por pouco tempo', () => {
    vi.useFakeTimers()
    expect(takeAppBack()).toBe(false)
    markAppBack()
    expect(takeAppBack()).toBe(true)
    expect(takeAppBack(), 'consumida').toBe(false)
    markAppBack()
    vi.advanceTimersByTime(1500)
    expect(takeAppBack(), 'expirada').toBe(false)
  })
})
