import { afterEach, describe, expect, it, vi } from 'vitest'
import { PAGE_MOTION, pageMotion } from './motion'
import { markAppBack, settleAppBack, takeAppBack } from './nav'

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
    // nem abrir um detalhe (8ª rodada): um toque começado durante a entrada termina no mesmo alvo
    expect(PAGE_MOTION.enter.keyframes.every((f) => !('transform' in f))).toBe(true)
  })
})

describe('Voltar pedido pelo app', () => {
  afterEach(() => vi.useRealTimers())

  it('a marca vale para o próximo retorno, uma vez, por pouco tempo', () => {
    vi.useFakeTimers()
    expect(takeAppBack()).toBe(false)
    markAppBack('k1')
    expect(takeAppBack()).toBe(true)
    expect(takeAppBack(), 'consumida').toBe(false)
    markAppBack('k1')
    vi.advanceTimersByTime(1500)
    expect(takeAppBack(), 'expirada').toBe(false)
  })

  it('achado 2: a marca não sobrevive a uma navegação que nenhum painel consumiu', () => {
    markAppBack('questao')
    // o roteador avisa outras mudanças ainda na mesma entrada: a marca continua
    settleAppBack('questao')
    expect(takeAppBack()).toBe(true)
    markAppBack('questao')
    // o retorno chegou à lista sem painel aberto: ninguém consumiu, e a marca sai
    settleAppBack('lista')
    expect(takeAppBack(), 'um Voltar do sistema logo depois, com um painel aberto, não é confundido').toBe(false)
  })
})
