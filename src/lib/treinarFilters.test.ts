import { describe, expect, it } from 'vitest'
import type { OlympicProblem } from '../curriculum/olympic'
import { EMPTY_FILTERS, hasFilters, matchesSkill, readFilters, searchMatcher, searchIndex, writeFilters } from './treinarFilters'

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
  const text = searchIndex(problem())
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
    const q19 = searchIndex(problem({ source: { competition: 'Olimpíada Exemplo', year: 2007, level: 'Nível 1', phase: '1ª fase', number: '23' }, content: undefined }))
    expect(searchMatcher('23')(q19)).toBe(true)
    expect(searchMatcher('3')(q19)).toBe(false)
    expect(searchMatcher('200')(q19)).toBe(false)
    expect(searchMatcher('2007')(q19)).toBe(true)
  })

  it('"1a fase" acha "1ª fase"; busca vazia acha tudo', () => {
    const q19 = searchIndex(problem({ source: { competition: 'Olimpíada Exemplo', year: 2007, phase: '1ª fase', number: '23' } }))
    expect(searchMatcher('1a fase')(q19)).toBe(true)
    expect(searchMatcher('   ')(q19)).toBe(true)
  })

  it('decimais e milhar: "33" não acha a alternativa 33,40; "33,40" e "33.40" acham; "1000" acha "1.000"', () => {
    const q = searchIndex(problem({ content: { statement: 'Qual o valor, em reais?', choices: ['33,40', '1.000', '2,5'], credit: 'Vestibular Exemplo' } }))
    expect(searchMatcher('33')(q)).toBe(false)
    expect(searchMatcher('40')(q)).toBe(false)
    expect(searchMatcher('33,40')(q)).toBe(true)
    expect(searchMatcher('33.40')(q)).toBe(true)
    expect(searchMatcher('1000')(q)).toBe(true)
    expect(searchMatcher('1.000')(q)).toBe(true)
    expect(searchMatcher('2.5')(q)).toBe(true)
    expect(searchMatcher('5')(q)).toBe(false)
  })

  it('marcador de figura e comandos do LaTeX não entram na busca; o conteúdo deles entra', () => {
    const q = searchIndex(problem({
      requires: [],
      content: {
        statement: String.raw`Observe o desenho [[fig:2]]. Calcule $\displaystyle \frac{7}{9}$ da \text{área} \begin{array}{c|c} x & y \end{array}`,
        credit: 'Olimpíada Modelo',
      },
    }))
    expect(searchMatcher('2')(q)).toBe(false)
    expect(searchMatcher('fig')(q)).toBe(false)
    expect(searchMatcher('displaystyle')(q)).toBe(false)
    expect(searchMatcher('frac')(q)).toBe(false)
    expect(searchMatcher('array')(q)).toBe(false)
    expect(searchMatcher('area 7 9')(q)).toBe(true)
    expect(searchMatcher('desenho')(q)).toBe(true)
  })

  it('a pontuação da consulta não atrapalha: "Olimpíada Exemplo, 2007 NÍVEL 1 1a fase 23." acha a questão', () => {
    const q19 = searchIndex(problem({ source: { competition: 'Olimpíada Exemplo', year: 2007, level: 'Nível 1', phase: '1ª fase', number: '23' }, content: undefined }))
    expect(searchMatcher('Olimpíada Exemplo, 2007 NÍVEL 1 1a fase 23.')(q19)).toBe(true)
    expect(searchMatcher('olimpíada exemplo; 2007 — questão 23!')(q19)).toBe(true)
    expect(searchMatcher('Olimpíada Exemplo, 2007 nível 2')(q19)).toBe(false)
  })

  it('decimal em LaTeX ("0{,}125", "2{.}5") é um número só, no texto e na consulta', () => {
    const q28 = searchIndex(problem({
      source: { competition: 'Olimpíada Modelo', year: 2000, level: 'Nível 2', phase: '1ª fase', number: '10' },
      content: { statement: 'Qual a razão?', choices: [String.raw`Menos de $0{,}125$.`, String.raw`Exatamente $2{.}5$.`], credit: 'Olimpíada Modelo' },
    }))
    expect(searchMatcher('olimpíada modelo 2000 125')(q28)).toBe(false)
    expect(searchMatcher('olimpíada modelo 2000 0,125')(q28)).toBe(true)
    expect(searchMatcher('olimpíada modelo 2000 0.125')(q28)).toBe(true)
    expect(searchMatcher('0{,}125')(q28)).toBe(true)
    expect(searchMatcher('2,5')(q28)).toBe(true)
    expect(searchMatcher('5')(q28)).toBe(false)
  })
})
