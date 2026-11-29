import { beforeEach, describe, expect, it } from 'vitest'
import { tabOf } from './nav'
import { noteNavigation, recall, remember, resetViewMemory } from './viewMemory'

// PR5a: a memória de interface de cada aba dura a visita; voltar nunca esquece, entrar vindo de outra aba começa de novo
let n = 0
const go = (pathname: string, action: 'POP' | 'PUSH' | 'REPLACE') => noteNavigation({ pathname, key: `k${++n}` }, action)

beforeEach(() => {
  resetViewMemory()
  go('/', 'POP')
})

describe('tabOf: a aba de cada tela', () => {
  it('segue a aba acesa na barra, sem diferenciar maiúsculas', () => {
    expect(tabOf('/')).toBe('/')
    expect(tabOf('/semana')).toBe('/')
    expect(tabOf('/Semana')).toBe('/')
    expect(tabOf('/treinar')).toBe('/treinar')
    expect(tabOf('/aprender/biblioteca')).toBe('/aprender')
    expect(tabOf('/trilha/mod-1')).toBe('/aprender')
    expect(tabOf('/habilidade/cnt.pfc')).toBe('/aprender')
    expect(tabOf('/evolucao')).toBe('/evolucao')
  })

  it('as telas de detalhe compartilhadas não são de aba nenhuma', () => {
    expect(tabOf('/treinar/p-3')).toBeUndefined()
    expect(tabOf('/estudar/x')).toBeUndefined()
    expect(tabOf('/configuracoes')).toBeUndefined()
    expect(tabOf('/agenda')).toBeUndefined()
  })
})

describe('memória por visita de aba', () => {
  it('"return" só volta num retorno; "visit" também nas idas e vindas dentro da aba', () => {
    remember('hoje.semana', 'next')
    go('/semana', 'PUSH')
    expect(recall('hoje.semana', 'current', 'return', 'PUSH')).toBe('current')
    expect(recall('hoje.semana', 'current', 'visit', 'PUSH')).toBe('next')
    expect(recall('hoje.semana', 'current', 'return', 'POP')).toBe('next')
  })

  it('Hoje ⇄ Semana e um detalhe aberto de lá não esquecem nada', () => {
    remember('hoje.roteiro', true)
    go('/semana', 'PUSH')
    go('/', 'PUSH')
    go('/treinar/p1', 'PUSH')
    go('/estudar/i1', 'REPLACE')
    go('/', 'POP')
    expect(recall('hoje.roteiro', false, 'visit', 'POP')).toBe(true)
  })

  it('entrar numa aba vindo de outra (barra ou link) começa uma visita nova só daquela aba', () => {
    remember('hoje.roteiro', true)
    remember('aprender.biblioteca.busca', 'pfc')
    go('/aprender', 'PUSH')
    expect(recall('aprender.biblioteca.busca', '', 'return', 'POP'), 'a aba de destino esquece').toBe('')
    remember('aprender.biblioteca.busca', 'raiz')
    go('/', 'PUSH')
    expect(recall('hoje.roteiro', false, 'visit', 'PUSH')).toBe(false)
    expect(recall('aprender.biblioteca.busca', '', 'return', 'POP'), 'a aba de origem guarda até a próxima visita').toBe('raiz')
  })

  it('voltar para outra aba (Voltar do app ou do celular) não esquece', () => {
    remember('hoje.semana', 'next')
    go('/treinar', 'PUSH')
    go('/', 'POP')
    expect(recall('hoje.semana', 'current', 'visit', 'POP')).toBe('next')
  })

  it('a mesma navegação anotada duas vezes conta uma só', () => {
    noteNavigation({ pathname: '/treinar', key: 'mesma' }, 'PUSH')
    remember('treinar.algo', 1)
    noteNavigation({ pathname: '/treinar', key: 'mesma' }, 'PUSH')
    expect(recall('treinar.algo', 0, 'visit', 'PUSH')).toBe(1)
  })
})
