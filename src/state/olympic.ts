import { useMemo } from 'react'
import {
  cleanTechniques,
  finalizeAttempt,
  isHelpLevel,
  isMissingPiece,
  parseOlympicBank,
  validateAttempt,
  validateInProgress,
  validateProblem,
  type Attempt,
  type InProgress,
  type OlympicProblem,
} from '../curriculum/olympic'
import { SKILLS } from '../curriculum/skills'
import bankFile from '../data/olympicBank.json'
import { useAtlasState, type AtlasState } from './store'

const KNOWN_SKILLS = new Set(SKILLS.map((s) => s.id))

/** Seleção do Atlas, lida de src/data/olympicBank.json (só entra o que passa na validação). */
export const olympicBank = parseOlympicBank(bankFile, KNOWN_SKILLS)

export interface OlympicView {
  /** seleção do Atlas + os seus */
  problems: OlympicProblem[]
  attempts: Attempt[]
  /** problemas em andamento (pausados ou com ajuda pedida), por id do problema */
  inProgress: Record<string, InProgress>
  bankSize: number
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Problemas, tentativas e andamentos salvos, aproveitando só o que é válido. Nada é
 * regravado: as tentativas antigas (sozinho, com dica, não resolvi) são lidas como
 * estão, e o novo sentido vem de `attemptMeaning` (plano D2).
 */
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
  for (const raw of Array.isArray(saved.attempts) ? saved.attempts : []) {
    if (!isRecord(raw)) continue
    // o essencial precisa estar certo; um campo opcional estragado fica de fora, a tentativa não
    const { id, problemId, at, result, help, missing, techniques, minutes, notes } = raw
    const attempt = validateAttempt({ id, problemId, at, result })
    if (typeof attempt === 'string' || !ids.has(attempt.problemId)) continue
    const tech = Array.isArray(techniques) ? cleanTechniques(techniques.filter((t): t is string => typeof t === 'string')) : []
    attempts.push(
      finalizeAttempt({
        ...attempt,
        ...(isHelpLevel(help) && { help }),
        ...(isMissingPiece(missing) && { missing }),
        ...(tech.length && { techniques: tech }),
        ...(typeof minutes === 'number' && minutes > 0 && { minutes }),
        ...(typeof notes === 'string' && notes.trim() && { notes }),
      }),
    )
  }
  const inProgress: Record<string, InProgress> = {}
  for (const [problemId, raw] of Object.entries(isRecord(saved.inProgress) ? saved.inProgress : {})) {
    const entry = validateInProgress(raw)
    if (typeof entry !== 'string' && ids.has(problemId)) inProgress[problemId] = entry
  }
  return { problems: [...olympicBank.problems, ...personal], attempts, inProgress, bankSize: olympicBank.problems.length }
}

export function useOlympic(): OlympicView {
  const { olympic } = useAtlasState()
  return useMemo(() => olympicOf({ olympic }), [olympic])
}
