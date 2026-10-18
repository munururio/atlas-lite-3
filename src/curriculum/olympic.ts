import { stageIndex, type SkillStage } from './knowledge'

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
  const { id, source, url, solutionUrl, skills, requires, difficulty, techniques, verifiedAt } = raw
  if (typeof id !== 'string' || !id.trim()) return 'falta o id'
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
      problems.push(result)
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
