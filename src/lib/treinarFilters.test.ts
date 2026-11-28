import { describe, expect, it } from 'vitest'
import type { OlympicProblem } from '../curriculum/olympic'
import { EMPTY_FILTERS, hasFilters, matchesSkill, readFilters, searchMatcher, searchText, writeFilters } from './treinarFilters'

const problem = (over: Partial<OlympicProblem> = {}): OlympicProblem => ({
  id: 'p-43',
  origin: 'atlas',
  source: { competition: 'Vestibular Modelo', year: 2005, phase: '2ª fase', number: 'X3' },
  url: 'https://example.org/prova',
  skills: ['cnt.pfc', 'cnt.combinacoes'],
  requires: ['fun.fracoes'],
  difficulty: 2,
  content: { statement: 'Quantos números de três algarismos distintos existem?', choices: ['648', '720'], credit: 'Vestibular Modelo' },
  ...over,
} as OlympicProblem)

describe('filtros do Treinar na URL', () => {
  it('lê os seis filtros; o que não está na URL fica vazio', () => {
    const filters = readFilters(new URLSearchParams('busca=vestibular%20modelo%202005&fonte=vestibular%20modelo&habilidade=cnt.pfc&origem=atalho'))
    expect(filters).toEqual({ ...EMPTY_FILTERS, busca: 'vestibular modelo 2005', fonte: 'vestibular modelo', habilidade: 'cnt.pfc' })
    expect(readFilters(new URLSearchParams(''))).toEqual(EMPTY_FILTERS)
  })

  it('escreve só os filtros preenchidos e mantém os outros parâmetros', () => {
    const next = writeFilters(new URLSearchParams('nova=1&origem=atalho'), { ...EMPTY_FILTERS, faixa: 'solido', busca: 'q19' })
    expect(next.get('nova')).toBe('1')
    expect(next.get('origem')).toBe('atalho')
    expect(next.get('faixa')).toBe('solido')
    expect(next.get('busca')).toBe('q19')
    expect(next.has('fonte')).toBe(false)
  })

  it('com os filtros que já estavam na URL, a URL não muda (nem a ordem dos parâmetros)', () => {
    const params = new URLSearchParams('nova=1&habilidade=cnt.pfc&origem=atalho&origem=favorito')
    expect(writeFilters(params, readFilters(params)).toString()).toBe(params.toString())
  })

  it('no link de cadastro da Habilidade (nova=1), habilidade marca o formulário e não filtra; a URL fica como veio', () => {
    const params = new URLSearchParams('nova=1&habilidade=cnt.pfc')
    expect(readFilters(params).habilidade).toBe('')
    expect(writeFilters(params, { ...EMPTY_FILTERS, faixa: 'forte' }).toString()).toBe('nova=1&habilidade=cnt.pfc&faixa=forte')
    expect(readFilters(new URLSearchParams('habilidade=cnt.pfc')).habilidade).toBe('cnt.pfc')
  })

  it('apagar um filtro tira o parâmetro; busca só com espaços conta como vazia', () => {
    const next = writeFilters(new URLSearchParams('fonte=olimpíada modelo&busca=x'), { ...EMPTY_FILTERS, busca: '   ' })
    expect(next.toString()).toBe('')
    expect(hasFilters({ ...EMPTY_FILTERS, busca: '  ' })).toBe(false)
    expect(hasFilters({ ...EMPTY_FILTERS, tipo: 'contagem-de-configuracoes' })).toBe(true)
  })
})

describe('habilidade', () => {
  it('casa com qualquer habilidade treinada, não com as exigidas', () => {
    expect(matchesSkill(problem(), '')).toBe(true)
    expect(matchesSkill(problem(), 'cnt.pfc')).toBe(true)
    expect(matchesSkill(problem(), 'cnt.combinacoes')).toBe(true)
    expect(matchesSkill(problem(), 'fun.fracoes')).toBe(false)
  })
})

describe('busca por texto', () => {
  const text = searchText(problem())
  const finds = (query: string) => searchMatcher(query)(text)

  it('acha pela fonte, pelo ano, pelo número, pela habilidade e pelo enunciado, sem acento nem maiúscula', () => {
    expect(finds('vestibular modelo 2005')).toBe(true)
    expect(finds('X3')).toBe(true)
    expect(finds('principio fundamental')).toBe(true)
    expect(finds('ALGARISMOS distintos')).toBe(true)
    expect(finds('648')).toBe(true)
  })

  it('cada palavra precisa aparecer', () => {
    expect(finds('vestibular modelo 2006')).toBe(false)
    expect(finds('vestibular modelo geometria')).toBe(false)
  })

  it('um número casa só inteiro', () => {
    const q19 = searchText(problem({ source: { competition: 'Olimpíada Exemplo', year: 2007, level: 'Nível 1', phase: '1ª fase', number: '23' }, content: undefined }))
    expect(searchMatcher('23')(q19)).toBe(true)
    expect(searchMatcher('3')(q19)).toBe(false)
    expect(searchMatcher('200')(q19)).toBe(false)
    expect(searchMatcher('2007')(q19)).toBe(true)
  })

  it('"1a fase" acha "1ª fase"; busca vazia acha tudo', () => {
    const q19 = searchText(problem({ source: { competition: 'Olimpíada Exemplo', year: 2007, phase: '1ª fase', number: '23' } }))
    expect(searchMatcher('1a fase')(q19)).toBe(true)
    expect(searchMatcher('   ')(q19)).toBe(true)
  })
})
