import type { OlympicProblem } from '../curriculum/olympic'
import { PROBLEM_FIGURE_MARKER, problemLabel } from '../curriculum/olympic'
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

/**
 * O painel de cadastro tem a própria entrada no histórico (PR5b, 13ª rodada, decisão de produto): abrir cria a
 * entrada, o Voltar a consome (fecha o painel e fica na tela), e fechar de outro jeito também a consome. Esta é a marca
 * dela, no estado da entrada (`location.state`): sem a marca (um `?nova=1` colado, um atalho antigo redirecionado), o
 * painel abre na entrada da própria tela, como antes.
 */
export const NEW_PROBLEM_ENTRY = { cadastro: true } as const
export const isNewProblemEntry = (state: unknown) => (state as { cadastro?: unknown } | null)?.cadastro === true
/** O endereço do link de cadastro que vem da Habilidade (também o que abre numa aba nova). */
export const newProblemHref = (skillId: string) => `/treinar?nova=1&habilidade=${skillId}`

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

/**
 * O que é só apresentação sai do texto procurado: o marcador de figura (`[[fig:2]]`), os comandos do LaTeX
 * (`\displaystyle`, `\frac`…), o nome e as colunas dos ambientes (`\begin{array}{c|c}`). O conteúdo fica: `\text{área}`
 * vira "área" e `\frac{1}{2}`, "1 2".
 */
function plainText(value: string): string {
  return value
    .replace(new RegExp(PROBLEM_FIGURE_MARKER, 'g'), ' ')
    .replace(/\\(?:begin|end)\{[^}]*\}(?:\{[^}]*\})?/g, ' ')
    .replace(/\\[a-zA-Z]+/g, ' ')
}

/**
 * Palavras e números. Um número com vírgula ou ponto entre dígitos é um número só ("33,40", "1.000"); a pontuação em
 * volta não conta ("Olimpíada," e "16." viram "olimpíada" e "16").
 */
const TOKEN = /[\p{L}\p{N}]+(?:[.,]\p{N}+)*/gu
const NUMBER = /^\p{N}+(?:[.,]\p{N}+)*$/u

/**
 * Um número na forma de comparar: sem separador de milhar ("1.000" → "1000") e com ponto decimal ("33,40" → "33.40").
 * Começando por 0 não há milhar: "0.125" é decimal.
 */
function numberKey(token: string): string {
  const withoutThousands = /^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/.test(token) ? token.replace(/\./g, '') : token
  return withoutThousands.replace(/,/g, '.')
}

/** O decimal escrito em LaTeX ("0{,}125", "2{.}5") vira o número de sempre ("0,125") antes de quebrar em termos. */
const latexDecimals = (value: string) => value.replace(/(\d)\{([,.])\}(?=\d)/g, '$1$2')

const tokens = (value: string) => fold(latexDecimals(value)).match(TOKEN) ?? []

/** O que a busca consulta em um problema: as palavras (para casar por trecho) e os números (para casar inteiros). */
export interface SearchIndex {
  words: string[]
  numbers: Set<string>
}

/** O texto em que a busca procura: a referência (fonte, ano, nível, fase, número), as habilidades e o enunciado. */
export function searchIndex(problem: OlympicProblem): SearchIndex {
  const skills = [...problem.skills, ...problem.requires].map((id) => skillById.get(id)?.name ?? id)
  const content = problem.content ? [problem.content.statement, ...(problem.content.choices ?? [])].map(plainText) : []
  const words = tokens([problemLabel(problem), ...skills, ...content].join(' \n '))
  return { words, numbers: new Set(words.filter((t) => NUMBER.test(t)).map(numberKey)) }
}

/**
 * Cada termo da busca precisa aparecer (sem diferença de acento, de maiúscula e da pontuação em volta). Uma palavra
 * casa por trecho ("princ" acha "princípio"); um número casa só inteiro: "16" acha a "Questão 16", não a 160, nem
 * "2016", nem "16,5"; "33,40" e "33.40" acham a alternativa 33,40.
 */
export function searchMatcher(query: string): (index: SearchIndex) => boolean {
  const terms = tokens(query)
  if (!terms.length) return () => true
  const tests = terms.map((term) => {
    if (NUMBER.test(term)) {
      const key = numberKey(term)
      return (index: SearchIndex) => index.numbers.has(key)
    }
    return (index: SearchIndex) => index.words.some((word) => word.includes(term))
  })
  return (index) => tests.every((test) => test(index))
}
