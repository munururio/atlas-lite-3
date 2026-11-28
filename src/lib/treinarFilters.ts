import type { OlympicProblem } from '../curriculum/olympic'
import { problemLabel } from '../curriculum/olympic'
import { skillById } from '../curriculum/skills'
import { normalize } from './text'

/*
 * Busca e filtros do Treinar (PR4b), guardados na URL: recarregar a página ou mandar o link mantém a lista como
 * estava. Os filtros de fonte, faixa, técnica e tipo continuam passando por `matchesBankFilters` (a mesma regra de
 * antes, inclusive "faixa e tipo só filtram a seleção do Atlas"); aqui ficam só o que é novo — a habilidade e a busca
 * por texto — e a leitura e escrita dos parâmetros.
 */
export interface TreinarFilters {
  busca: string
  fonte: string
  faixa: string
  habilidade: string
  tecnica: string
  tipo: string
}

export const EMPTY_FILTERS: TreinarFilters = { busca: '', fonte: '', faixa: '', habilidade: '', tecnica: '', tipo: '' }

const KEYS = Object.keys(EMPTY_FILTERS) as (keyof TreinarFilters)[]

/**
 * O link de cadastro que vem da Habilidade (`?nova=1&habilidade=…`) já existia: ali `habilidade` só marca a
 * habilidade no formulário e a lista aparece inteira, como sempre. Sem `nova`, `habilidade` é o filtro.
 */
export const isNewProblemLink = (params: URLSearchParams) => params.get('nova') === '1'

export function readFilters(params: URLSearchParams): TreinarFilters {
  const filters = { ...EMPTY_FILTERS }
  for (const key of KEYS) filters[key] = params.get(key) ?? ''
  if (isNewProblemLink(params)) filters.habilidade = ''
  return filters
}

/**
 * Os parâmetros com estes filtros. Os outros parâmetros (`nova`, os de atalho) ficam como estavam, e um filtro que
 * não mudou não muda de lugar: com os filtros que já estavam na URL, o resultado é a mesma URL.
 */
export function writeFilters(params: URLSearchParams, filters: TreinarFilters): URLSearchParams {
  const next = new URLSearchParams(params)
  for (const key of KEYS) {
    if (key === 'habilidade' && isNewProblemLink(params)) continue
    const value = filters[key]
    if (!value.trim()) next.delete(key)
    else if (next.get(key) !== value) next.set(key, value)
  }
  return next
}

export const hasFilters = (filters: TreinarFilters) => KEYS.some((key) => filters[key].trim() !== '')

/** Habilidade: os problemas que a treinam (a principal ou as outras), da seleção do Atlas e os seus. */
export const matchesSkill = (problem: OlympicProblem, skillId: string) => !skillId || problem.skills.includes(skillId)

/** sem acento nem maiúscula, e "1ª" vira "1a" (quem digita no celular raramente acha o ª) */
const fold = (value: string) => normalize(value.normalize('NFKD'))

/** O texto em que a busca procura: a referência (fonte, ano, nível, fase, número), as habilidades e o enunciado. */
export function searchText(problem: OlympicProblem): string {
  const skills = [...problem.skills, ...problem.requires].map((id) => skillById.get(id)?.name ?? id)
  const content = problem.content ? [problem.content.statement, ...(problem.content.choices ?? [])] : []
  return fold([problemLabel(problem), ...skills, ...content].join(' \n '))
}

/**
 * Cada palavra da busca precisa aparecer (sem diferença de acento e de maiúscula). Um número casa só com o número
 * inteiro: "16" acha a "Questão 16", não a 160 nem um "2016".
 */
export function searchMatcher(query: string): (text: string) => boolean {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return () => true
  const tests = words.map((word) => {
    if (!/^\d+$/.test(word)) return (text: string) => text.includes(word)
    const whole = new RegExp(`(^|\\D)${word}(\\D|$)`)
    return (text: string) => whole.test(text)
  })
  return (text) => tests.every((test) => test(text))
}
