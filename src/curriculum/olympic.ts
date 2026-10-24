import { stageIndex, type SkillStage } from './knowledge'
import vocab from '../data/bank/vocab.json'

/*
 * Banco olímpico do Atlas — independente do curso.
 *
 * Cada problema é uma REFERÊNCIA: prova, ano, nível, fase, número da questão e
 * o link oficial. O enunciado não é copiado; você resolve na prova original.
 *
 *  • origem "atlas": seleção do Atlas, só com link conferido (`verifiedAt`).
 *  • origem "pessoal": problemas que você cadastrou (fonte + link).
 *  • `skills` são as habilidades treinadas; `requires`, os pré-requisitos reais.
 *    O desafio só é recomendado quando todas elas estão prontas (nível 3).
 *  • `difficulty` 1–5 dá a progressão dentro do nível olímpico.
 * Entrada inválida é recusada com o motivo, nunca "consertada" no chute.
 */

export interface OlympicSource {
  /** ex.: "Olimpíada Regional" */
  competition: string
  year: number
  /** ex.: "Nível 2" */
  level?: string
  /** ex.: "1ª fase" */
  phase?: string
  /** número da questão (ou item) como aparece na prova */
  number: string
}

export type OlympicOrigin = 'atlas' | 'pessoal'

export interface OlympicProblem {
  id: string
  source: OlympicSource
  /** link https da prova ou da questão */
  url: string
  /** link https da solução oficial (a tela só mostra depois de uma tentativa) */
  solutionUrl?: string
  /** habilidades que o problema treina */
  skills: string[]
  /** habilidades que ele exige além dessas */
  requires: string[]
  difficulty: 1 | 2 | 3 | 4 | 5
  techniques?: string[]
  /** quando o link foi conferido (obrigatório na seleção do Atlas) */
  verifiedAt?: string
  origin: OlympicOrigin
  /** Legado: ainda não passou pela classificação v2. Só é acrescentado na leitura. */
  review?: { status: 'a-reclassificar' }
}

// ── Schema v2 (C1/C2 do plano) ────────────────────────────────────────────
// O app continua usando OlympicProblem e a progressão antiga nesta etapa.
// Estes metadados não são deduzidos de difficulty, da prova ou de skills[0].

export const PROBLEM_TYPES = vocab.types
export const SOLUTION_TECHNIQUES = vocab.techniques
export type OlympicProblemType = keyof typeof PROBLEM_TYPES
export type OlympicTechnique = keyof typeof SOLUTION_TECHNIQUES

export const SOURCE_KINDS = ['olimpiada', 'vestibular', 'banco', 'revista', 'livro', 'outro'] as const
export const PROBLEM_FORMATS = ['multipla-escolha', 'resposta', 'discursiva', 'demonstracao'] as const
export const SOLUTION_KINDS = ['oficial', 'gabarito', 'nenhuma'] as const
export const REQUIREMENT_LEVELS = ['teoria', 'aplicacao', 'fluencia'] as const
export const OLYMPIC_BANDS = ['aquecimento', 'solido', 'forte', 'profundo', 'extremo'] as const
export const CLASSIFICATION_LEVELS = ['baixa', 'media', 'alta'] as const
export const REVIEW_STATUSES = ['ia', 'ia-dupla', 'conferida'] as const
export const REVIEW_SOURCES = ['solucao-oficial', 'gabarito'] as const

export interface OlympicSourceV2 {
  contest: string
  kind: typeof SOURCE_KINDS[number]
  year: number
  level?: string
  phase?: string
  number: string
}

export interface OlympicRequirement {
  skill: string
  as: typeof REQUIREMENT_LEVELS[number]
  why: string
}

export interface OlympicProblemV2 {
  /** Estável: as tentativas continuam apontando para este mesmo id. */
  id: string
  source: OlympicSourceV2
  links: {
    statement: string
    solution?: string
    solutionKind: typeof SOLUTION_KINDS[number]
  }
  format: typeof PROBLEM_FORMATS[number]
  type: OlympicProblemType
  mainSkill: string
  alsoSkills: string[]
  requires: OlympicRequirement[]
  solutionTechniques: OlympicTechnique[]
  band: typeof OLYMPIC_BANDS[number]
  withinBand: typeof CLASSIFICATION_LEVELS[number]
  comparedTo: string[]
  confidence: typeof CLASSIFICATION_LEVELS[number]
  minutes: number
  /** Até duas frases próprias e distintas, de até 160 caracteres; nunca a resposta. */
  hints?: string[]
  review: {
    status: typeof REVIEW_STATUSES[number]
    from: typeof REVIEW_SOURCES[number]
    at: string
  }
  sameAs: string[]
  verifiedAt: string
  origin: OlympicOrigin
}

export type AttemptResult = 'sozinho' | 'com-dica' | 'nao-resolvi'

export interface Attempt {
  id: string
  problemId: string
  at: string
  result: AttemptResult
  minutes?: number
  notes?: string
}

export const ATTEMPT_LABEL: Record<AttemptResult, string> = {
  sozinho: 'Resolvi sozinho',
  'com-dica': 'Resolvi com dica',
  'nao-resolvi': 'Não resolvi',
}

export const DIFFICULTY_LABEL: Record<OlympicProblem['difficulty'], string> = {
  1: 'acessível',
  2: 'moderado',
  3: 'desafiador',
  4: 'difícil',
  5: 'muito difícil',
}

export function problemLabel(problem: OlympicProblem): string {
  const { competition, year, level, phase, number } = problem.source
  return [`${competition} ${year}`, level, phase, `Questão ${number}`].filter(Boolean).join(' · ')
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isHttpsUrl = (value: unknown): value is string => {
  if (typeof value !== 'string') return false
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

const strings = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && !!v.trim()) : [])

/**
 * Valida um problema. Devolve o problema ou o motivo da recusa. A seleção do
 * Atlas exige link conferido; o que você cadastra exige fonte, link e habilidade.
 */
export function validateProblem(raw: unknown, origin: OlympicOrigin, knownSkills: Set<string>): OlympicProblem | string {
  if (!isRecord(raw)) return 'formato inválido'
  if (['links', 'format', 'type', 'mainSkill', 'alsoSkills', 'solutionTechniques', 'band', 'withinBand', 'comparedTo', 'confidence', 'minutes', 'hints', 'sameAs'].some(key => key in raw)) return 'schema v2: use validateProblemV2 para preservar os metadados'
  const { id, source, url, solutionUrl, skills, requires, difficulty, techniques, verifiedAt } = raw
  if (typeof id !== 'string' || !id.trim()) return 'falta o id'
  // Tolera o marcador derivado de uma leitura anterior, mas não descarta uma revisão real.
  if (raw.review !== undefined && (!isRecord(raw.review) || raw.review.status !== 'a-reclassificar' || Object.keys(raw.review).some(key => key !== 'status'))) return `${id}: review incompatível com o legado: use validateProblemV2 para preservar os metadados v2`
  if (!isRecord(source)) return `${id}: falta a fonte`
  const competition = typeof source.competition === 'string' ? source.competition.trim() : ''
  const year = source.year
  const number = typeof source.number === 'string' || typeof source.number === 'number' ? String(source.number).trim() : ''
  if (!competition) return `${id}: falta a competição`
  if (typeof year !== 'number' || !Number.isInteger(year) || year < 1900 || year > 2100) return `${id}: ano inválido`
  if (!number) return `${id}: falta o número da questão`
  if (!isHttpsUrl(url)) return `${id}: o link precisa ser https`
  if (solutionUrl !== undefined && !isHttpsUrl(solutionUrl)) return `${id}: o link da solução precisa ser https`
  const trained = strings(skills)
  if (!trained.length) return `${id}: indique ao menos uma habilidade`
  const required = strings(requires)
  const unknown = [...trained, ...required].filter((s) => !knownSkills.has(s))
  if (unknown.length) return `${id}: habilidade desconhecida (${unknown.join(', ')})`
  if (![1, 2, 3, 4, 5].includes(difficulty as number)) return `${id}: dificuldade deve ser de 1 a 5`
  if (origin === 'atlas' && typeof verifiedAt !== 'string') return `${id}: link ainda não conferido (verifiedAt)`
  const level = typeof source.level === 'string' && source.level.trim() ? source.level.trim() : undefined
  const phase = typeof source.phase === 'string' && source.phase.trim() ? source.phase.trim() : undefined
  const tech = strings(techniques)
  return {
    id,
    source: { competition, year, number, ...(level && { level }), ...(phase && { phase }) },
    url,
    ...(typeof solutionUrl === 'string' && { solutionUrl }),
    skills: [...new Set(trained)],
    requires: [...new Set(required)].filter((s) => !trained.includes(s)),
    difficulty: difficulty as OlympicProblem['difficulty'],
    ...(tech.length && { techniques: tech }),
    ...(typeof verifiedAt === 'string' && { verifiedAt }),
    origin,
  }
}

const isText = (value: unknown): value is string => typeof value === 'string' && !!value && value === value.trim()
const isBankId = (value: unknown): value is string => isText(value) && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value)
// O spread materializa lacunas como undefined: every sozinho pula posições vazias.
const isStringList = (value: unknown): value is string[] => Array.isArray(value) && [...value].every(isText)
const isUnique = (values: string[]) => new Set(values).size === values.length
const oneOf = <T extends string>(value: unknown, values: readonly T[]): value is T =>
  typeof value === 'string' && values.includes(value as T)
const vocabularyKey = <T extends object>(value: unknown, vocabulary: T): value is Extract<keyof T, string> =>
  typeof value === 'string' && Object.hasOwn(vocabulary, value)
const extraField = (record: Record<string, unknown>, allowed: readonly string[]) => Object.keys(record).find(key => !allowed.includes(key))

/** ISO, com dia do calendário válido; Date.parse sozinho aceita 30 de fevereiro. */
const isBankDate = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?)?$/.test(value)) return false
  if (!Number.isFinite(Date.parse(value))) return false
  return new Date(`${value.slice(0, 10)}T00:00:00Z`).toISOString().slice(0, 10) === value.slice(0, 10)
}

/**
 * Valida C1/C2 sem converter o formato legado nem adivinhar classificação.
 * Campos extras são recusados, inclusive conteúdo de prova/solução. A validade
 * estrutural não certifica links ou a qualidade da curadoria (tarefa B2).
 */
export function validateProblemV2(raw: unknown, origin: OlympicOrigin, knownSkills: Set<string>): OlympicProblemV2 | string {
  if (!isRecord(raw)) return 'schema v2: formato inválido'
  const { id, source, links, review } = raw
  if (!isBankId(id)) return 'schema v2: id deve seguir o padrão [a-z0-9]+(-[a-z0-9]+)*'
  const fail = (reason: string) => `${id}: ${reason}`
  const extra = extraField(raw, ['id', 'source', 'links', 'format', 'type', 'mainSkill', 'alsoSkills', 'requires', 'solutionTechniques', 'band', 'withinBand', 'comparedTo', 'confidence', 'minutes', 'hints', 'review', 'sameAs', 'verifiedAt', 'origin'])
  if (extra) return fail(`campo não permitido (${extra})`)
  if (raw.origin !== undefined && raw.origin !== origin) return fail('origin não corresponde à origem informada')
  if (!isRecord(source)) return fail('falta source')
  const sourceExtra = extraField(source, ['contest', 'kind', 'year', 'level', 'phase', 'number'])
  if (sourceExtra) return fail(`source: campo não permitido (${sourceExtra})`)
  if (!isText(source.contest)) return fail('source.contest: falta a competição ou há espaços nas extremidades')
  if (!oneOf(source.kind, SOURCE_KINDS)) return fail('source.kind inválido')
  if (typeof source.year !== 'number' || !Number.isInteger(source.year) || source.year < 1900 || source.year > 2100) return fail('source.year inválido')
  if (!isText(source.number)) return fail('source.number: falta o número da questão ou há espaços nas extremidades')
  for (const key of ['level', 'phase'] as const) {
    if (source[key] !== undefined && !isText(source[key])) return fail(`source.${key} inválido`)
  }
  if (!isRecord(links)) return fail('falta links')
  const linksExtra = extraField(links, ['statement', 'solution', 'solutionKind'])
  if (linksExtra) return fail(`links: campo não permitido (${linksExtra})`)
  if (!isText(links.statement) || !isHttpsUrl(links.statement)) return fail('links.statement precisa ser https, sem espaços nas extremidades')
  if (!oneOf(links.solutionKind, SOLUTION_KINDS)) return fail('links.solutionKind inválido')
  if (links.solutionKind === 'nenhuma') {
    if (links.solution !== undefined) return fail('links.solution deve estar ausente quando solutionKind é nenhuma')
  } else if (!isText(links.solution) || !isHttpsUrl(links.solution)) return fail('links.solution precisa ser https para solução oficial ou gabarito, sem espaços nas extremidades')
  if (!oneOf(raw.format, PROBLEM_FORMATS)) return fail('format inválido')
  if (!vocabularyKey(raw.type, PROBLEM_TYPES)) return fail('type fora do vocabulário')
  if (!isText(raw.mainSkill) || !knownSkills.has(raw.mainSkill)) return fail('mainSkill desconhecida ou ausente')
  if (!isStringList(raw.alsoSkills) || !isUnique(raw.alsoSkills) || raw.alsoSkills.includes(raw.mainSkill) || raw.alsoSkills.some(skill => !knownSkills.has(skill))) return fail('alsoSkills inválidas, repetidas ou iguais à principal')
  if (!Array.isArray(raw.requires)) return fail('requires precisa ser uma lista')
  const requires: OlympicRequirement[] = []
  for (const [i, required] of raw.requires.entries()) {
    if (!isRecord(required)) return fail(`requires[${i}] precisa ter skill, as e why`)
    const requiredExtra = extraField(required, ['skill', 'as', 'why'])
    if (requiredExtra) return fail(`requires[${i}]: campo não permitido (${requiredExtra})`)
    if (!isText(required.skill) || !knownSkills.has(required.skill)) return fail(`requires[${i}].skill desconhecida ou ausente`)
    if (required.skill === raw.mainSkill || raw.alsoSkills.includes(required.skill)) return fail(`requires[${i}].skill repete a principal ou uma auxiliar`)
    if (!oneOf(required.as, REQUIREMENT_LEVELS)) return fail(`requires[${i}].as inválido`)
    if (!isText(required.why)) return fail(`requires[${i}].why: falta o motivo ou há espaços nas extremidades`)
    if (requires.some(r => r.skill === required.skill)) return fail(`requires[${i}]: habilidade repetida`)
    requires.push({ skill: required.skill, as: required.as, why: required.why })
  }
  if (!isStringList(raw.solutionTechniques) || !isUnique(raw.solutionTechniques) || !raw.solutionTechniques.every(t => vocabularyKey(t, SOLUTION_TECHNIQUES))) return fail('solutionTechniques fora do vocabulário ou repetidas')
  if (!oneOf(raw.band, OLYMPIC_BANDS)) return fail('band inválida')
  if (!oneOf(raw.withinBand, CLASSIFICATION_LEVELS)) return fail('withinBand inválida')
  if (!oneOf(raw.confidence, CLASSIFICATION_LEVELS)) return fail('confidence inválida')
  if (typeof raw.minutes !== 'number' || !Number.isFinite(raw.minutes) || raw.minutes <= 0) return fail('minutes deve ser um número positivo e finito')
  for (const key of ['comparedTo', 'sameAs'] as const) {
    const values = raw[key]
    if (!isStringList(values) || !values.every(isBankId) || !isUnique(values) || values.includes(id)) return fail(`${key} precisa ser uma lista de ids válidos e distintos, sem o próprio problema`)
    if (key === 'comparedTo' && !values.length) return fail('comparedTo precisa indicar ao menos uma âncora')
  }
  if (!isRecord(review)) return fail('falta review')
  const reviewExtra = extraField(review, ['status', 'from', 'at'])
  if (reviewExtra) return fail(`review: campo não permitido (${reviewExtra})`)
  if (!oneOf(review.status, REVIEW_STATUSES)) return fail('review.status inválido')
  if (!oneOf(review.from, REVIEW_SOURCES)) return fail('review.from inválido')
  if (review.from === 'solucao-oficial' && links.solutionKind !== 'oficial') return fail('review.from solucao-oficial exige links.solutionKind oficial')
  if (review.from === 'gabarito' && links.solutionKind === 'nenhuma') return fail('review.from gabarito exige links.solutionKind diferente de nenhuma')
  if (!isBankDate(review.at)) return fail('review.at: data inválida')
  if (!isBankDate(raw.verifiedAt)) return fail('verifiedAt: data inválida')
  if (raw.hints !== undefined) {
    if (!isStringList(raw.hints) || raw.hints.length > 2 || !isUnique(raw.hints) || raw.hints.some(hint => hint.length > 160)) return fail('hints deve conter até duas frases distintas de 1 a 160 caracteres, sem espaços nas extremidades')
    if (raw.hints.length && (review.status === 'ia' || raw.confidence === 'baixa' || review.from !== 'solucao-oficial' || links.solutionKind !== 'oficial')) return fail('hints exige solução oficial, revisão confirmada e confiança ao menos média')
  }
  if (review.status === 'ia' && raw.confidence !== 'baixa') return fail('confidence deve ser baixa com uma única passada (ia)')
  if (review.status === 'ia-dupla' && raw.confidence === 'baixa') return fail('confidence de ia-dupla exige passadas concordantes (ao menos média)')
  return {
    id,
    source: {
      contest: source.contest, kind: source.kind, year: source.year, number: source.number,
      ...(typeof source.level === 'string' && { level: source.level }),
      ...(typeof source.phase === 'string' && { phase: source.phase }),
    },
    links: { statement: links.statement, solutionKind: links.solutionKind, ...(typeof links.solution === 'string' && { solution: links.solution }) },
    format: raw.format,
    type: raw.type,
    mainSkill: raw.mainSkill,
    alsoSkills: [...raw.alsoSkills],
    requires,
    solutionTechniques: [...raw.solutionTechniques] as OlympicTechnique[],
    band: raw.band,
    withinBand: raw.withinBand,
    comparedTo: [...raw.comparedTo as string[]],
    confidence: raw.confidence,
    minutes: raw.minutes,
    ...(Array.isArray(raw.hints) && { hints: [...raw.hints] as string[] }),
    review: { status: review.status, from: review.from, at: review.at },
    sameAs: [...raw.sameAs as string[]],
    verifiedAt: raw.verifiedAt,
    origin,
  }
}

/** Lê o arquivo do banco. Itens inválidos ficam de fora, com o motivo. */
export function parseOlympicBank(raw: unknown, knownSkills: Set<string>): { problems: OlympicProblem[]; issues: string[] } {
  const list = isRecord(raw) && Array.isArray(raw.problems) ? raw.problems : undefined
  if (!list) return { problems: [], issues: ['O arquivo precisa ter uma lista "problems".'] }
  const problems: OlympicProblem[] = []
  const issues: string[] = []
  const ids = new Set<string>()
  for (const entry of list) {
    const result = validateProblem(entry, 'atlas', knownSkills)
    if (typeof result === 'string') issues.push(result)
    else if (ids.has(result.id)) issues.push(`${result.id}: id repetido`)
    else {
      ids.add(result.id)
      problems.push({ ...result, review: { status: 'a-reclassificar' } })
    }
  }
  return { problems, issues }
}

// ── Recomendação ─────────────────────────────────────────────────────────

/** Uma habilidade está pronta para desafios no nível 3 (ou dominada). */
export const readyForChallenges = (stage: SkillStage | undefined) => !!stage && stageIndex(stage) >= stageIndex('desafiar')

export interface ChallengeView {
  problem: OlympicProblem
  attempts: Attempt[]
  solved: boolean
  /** habilidades que ainda faltam para o desafio ser recomendado */
  missing: string[]
}

/**
 * Desafios de uma habilidade, em ordem de progressão: os acessíveis (todos os
 * pré-requisitos reais prontos) primeiro, do mais fácil ao mais difícil; os
 * resolvidos sozinho saem da frente.
 */
export function challengesFor(
  skillId: string,
  problems: OlympicProblem[],
  attempts: Attempt[],
  stageOf: (skillId: string) => SkillStage | undefined,
): ChallengeView[] {
  return problems
    .filter((p) => p.skills.includes(skillId))
    .map((problem) => {
      const mine = attempts.filter((a) => a.problemId === problem.id).sort((a, b) => a.at.localeCompare(b.at))
      return {
        problem,
        attempts: mine,
        solved: mine.some((a) => a.result === 'sozinho'),
        missing: [...problem.skills, ...problem.requires].filter((id) => !readyForChallenges(stageOf(id))),
      }
    })
    .sort(
      (a, b) =>
        Number(a.missing.length > 0) - Number(b.missing.length > 0) ||
        Number(a.solved) - Number(b.solved) ||
        a.problem.difficulty - b.problem.difficulty ||
        a.problem.id.localeCompare(b.problem.id),
    )
}

/** O próximo desafio recomendado: acessível, não resolvido sozinho, o mais fácil primeiro. */
export const nextChallenge = (views: ChallengeView[]) => views.find((v) => !v.missing.length && !v.solved)

/** Por que não há desafio para recomendar — dito, nunca preenchido com outra coisa. */
export function challengeGap(views: ChallengeView[]): 'none-registered' | 'blocked' | 'all-solved' | undefined {
  if (!views.length) return 'none-registered'
  if (nextChallenge(views)) return undefined
  if (views.some((v) => v.missing.length)) return 'blocked'
  return 'all-solved'
}
