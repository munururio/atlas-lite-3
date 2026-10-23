import { useMemo } from 'react'
import { isTimestamp } from '../curriculum/knowledge'
import { parseOlympicBank, validateProblem, type Attempt, type AttemptResult, type OlympicProblem } from '../curriculum/olympic'
import { SKILLS } from '../curriculum/skills'
import bankFile from '../data/olympicBank.json'
import { useAtlasState, type AtlasState } from './store'

const KNOWN_SKILLS = new Set(SKILLS.map((s) => s.id))
const RESULTS: AttemptResult[] = ['sozinho', 'com-dica', 'nao-resolvi']

/** Seleção do Atlas, lida de src/data/olympicBank.json (só entra o que passa na validação). */
export const olympicBank = parseOlympicBank(bankFile, KNOWN_SKILLS)

export interface OlympicView {
  /** seleção do Atlas + os seus */
  problems: OlympicProblem[]
  attempts: Attempt[]
  bankSize: number
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Problemas e tentativas salvos, aproveitando só o que é válido. */
export function olympicOf(state: Pick<AtlasState, 'olympic'>): OlympicView {
  const saved: Record<string, unknown> = isRecord(state.olympic) ? state.olympic : {}
  const personal: OlympicProblem[] = []
  const ids = new Set(olympicBank.problems.map((p) => p.id))
  for (const entry of Array.isArray(saved.problems) ? saved.problems : []) {
    const problem = validateProblem(entry, 'pessoal', KNOWN_SKILLS)
    if (typeof problem !== 'string' && !ids.has(problem.id)) {
      ids.add(problem.id)
      personal.push({ ...problem, review: { status: 'a-reclassificar' } })
    }
  }
  const attempts: Attempt[] = []
  for (const a of Array.isArray(saved.attempts) ? saved.attempts : []) {
    if (!isRecord(a) || typeof a.id !== 'string' || typeof a.problemId !== 'string' || !isTimestamp(a.at)) continue
    if (!RESULTS.includes(a.result as AttemptResult) || !ids.has(a.problemId)) continue
    attempts.push({
      id: a.id,
      problemId: a.problemId,
      at: a.at,
      result: a.result as AttemptResult,
      ...(typeof a.minutes === 'number' && a.minutes > 0 && { minutes: a.minutes }),
      ...(typeof a.notes === 'string' && a.notes.trim() && { notes: a.notes }),
    })
  }
  return { problems: [...olympicBank.problems, ...personal], attempts, bankSize: olympicBank.problems.length }
}

export function useOlympic(): OlympicView {
  const { olympic } = useAtlasState()
  return useMemo(() => olympicOf({ olympic }), [olympic])
}
