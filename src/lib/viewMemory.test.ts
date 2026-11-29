import { beforeEach, describe, expect, it } from 'vitest'
import { tabOf } from './nav'
import { noteNavigation, recall, remember, resetViewMemory, type Scope } from './viewMemory'

// PR5a: a memória de interface é por entrada do histórico e por visita de aba. Entrar numa aba vindo de outra começa uma
// visita nova (no padrão); voltar devolve cada entrada à visita dela, mesmo uma entrada antiga; nada é apagado.
type Loc = { key: string; pathname: string }
let n = 0
/** navega e devolve a entrada (a localização) em que se chegou */
const go = (pathname: string, action: 'POP' | 'PUSH' | 'REPLACE', key = `k${++n}`): Loc => {
  const location = { key, pathname }
  noteNavigation(location, action)
  return location
}
/** volta a uma entrada já visitada */
const back = (location: Loc) => {
  noteNavigation(location, 'POP')
  return location
}
const get = <T,>(key: string, fallback: T, scope: Scope, at: Loc, type = 'POP') => recall(key, fallback, scope, at, type)

let home: Loc
beforeEach(() => {
  resetViewMemory()
  home = go('/', 'POP', 'default')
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

describe('memória por entrada e por visita', () => {
  it('"return" só volta num retorno àquela entrada; "visit" também nas idas e vindas dentro da aba', () => {
    const week = go('/semana', 'PUSH')
    remember('hoje.semana', 'next', 'visit', week)
    remember('aprender.x', 'y', 'return', week)
    const today = go('/', 'PUSH')
    expect(get('hoje.semana', 'current', 'visit', today, 'PUSH'), 'Hoje, na mesma visita').toBe('next')
    expect(get('aprender.x', '', 'return', today, 'POP'), '"return" é da entrada, não da visita').toBe('')
    const week2 = go('/semana', 'PUSH')
    expect(get('aprender.x', '', 'return', week2, 'PUSH'), 'outra entrada da mesma tela, sem ser retorno').toBe('')
    back(week)
    expect(get('aprender.x', '', 'return', week, 'POP')).toBe('y')
    expect(get('aprender.x', '', 'return', week, 'PUSH'), '"return" só num retorno').toBe('')
  })

  it('Hoje ⇄ Semana e um detalhe aberto de lá continuam na mesma visita', () => {
    remember('hoje.roteiro', true, 'visit', home)
    go('/semana', 'PUSH')
    const today = go('/', 'PUSH')
    go('/treinar/p1', 'PUSH')
    go('/estudar/i1', 'REPLACE')
    back(today)
    expect(get('hoje.roteiro', false, 'visit', today)).toBe(true)
  })

  it('entrar numa aba vindo de outra (barra ou link) começa uma visita nova, no padrão', () => {
    remember('hoje.roteiro', true, 'visit', home)
    const learn = go('/aprender', 'PUSH')
    remember('aprender.algo', 1, 'visit', learn)
    const today = go('/', 'PUSH')
    expect(get('hoje.roteiro', false, 'visit', today, 'PUSH'), 'Hoje de novo, visita nova').toBe(false)
    const learn2 = go('/aprender', 'PUSH')
    expect(get('aprender.algo', 0, 'visit', learn2, 'PUSH'), 'Aprender de novo, visita nova').toBe(0)
  })

  it('voltar para outra aba (Voltar do app ou do celular) devolve a visita dela', () => {
    const week = go('/semana', 'PUSH')
    remember('hoje.semana', 'next', 'visit', week)
    go('/treinar', 'PUSH')
    expect(get('hoje.semana', 'current', 'visit', back(week))).toBe('next')
  })

  it('achado 3 (visit): uma visita nova não apaga a entrada antiga — Semana/Próxima → Treinar → Hoje pela barra → Voltar 2×', () => {
    const week = go('/semana', 'PUSH')
    remember('hoje.semana', 'next', 'visit', week)
    const train = go('/treinar', 'PUSH')
    const today = go('/', 'PUSH')
    expect(get('hoje.semana', 'current', 'visit', today, 'PUSH'), 'a visita nova abre no padrão').toBe('current')
    remember('hoje.semana', 'current', 'visit', today)
    back(train)
    expect(get('hoje.semana', 'current', 'visit', back(week)), 'a entrada antiga continua com "Próxima"').toBe('next')
  })

  it('achado 3 (return): busca da Biblioteca e filtro do módulo sobrevivem a visitas novas do Aprender', () => {
    const learn = go('/aprender', 'PUSH')
    const library = go('/aprender/biblioteca', 'PUSH')
    remember('aprender.biblioteca.busca', 'frações', 'return', library)
    const module = go('/trilha/mod-1', 'PUSH')
    remember('aprender.modulo.mod-1.filtro', 'exercise', 'return', module)
    go('/treinar', 'PUSH')
    go('/aprender', 'PUSH')
    expect(get('aprender.modulo.mod-1.filtro', 'all', 'return', back(module))).toBe('exercise')
    expect(get('aprender.biblioteca.busca', '', 'return', back(library))).toBe('frações')
    back(learn)
  })

  it('achado 4: rotas coladas chegam com a chave padrão; o destino distingue as entradas', () => {
    resetViewMemory()
    // /#/semana aberto direto, "Próxima"; o hash editado para #/treinar; Hoje pela barra; Semana
    const week = go('/semana', 'POP', 'default')
    remember('hoje.semana', 'next', 'visit', week)
    go('/treinar', 'POP', 'default')
    go('/', 'PUSH')
    const week2 = go('/semana', 'PUSH')
    expect(get('hoje.semana', 'current', 'visit', week2, 'PUSH'), 'visita nova: "Esta"').toBe('current')
  })

  it('um endereço colado (retorno a uma entrada desconhecida) começa visita nova, mesmo na mesma aba', () => {
    const week = go('/semana', 'PUSH')
    remember('hoje.semana', 'next', 'visit', week)
    const pasted = go('/semana', 'POP', 'default')
    expect(get('hoje.semana', 'current', 'visit', pasted)).toBe('current')
  })

  it('a mesma navegação anotada duas vezes conta uma só', () => {
    const train = { key: 'mesma', pathname: '/treinar' }
    noteNavigation(train, 'PUSH')
    remember('treinar.algo', 1, 'visit', train)
    noteNavigation(train, 'PUSH')
    expect(get('treinar.algo', 0, 'visit', train, 'PUSH')).toBe(1)
  })
})
