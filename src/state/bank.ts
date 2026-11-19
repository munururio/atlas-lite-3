import { useEffect, useSyncExternalStore } from 'react'
import { OLYMPIC_BANDS, validateProblemV2, type OlympicProblem, type OlympicProblemV2 } from '../curriculum/olympic'
import { SKILLS } from '../curriculum/skills'

// Cada import dinâmico produz um chunk por fonte. Vocabulários não são fontes.
export const sources = import.meta.glob<{ default: { problems: unknown[] } }>(['../data/bank/*.json', '!../data/bank/vocab.json'])
const knownSkills = new Set(SKILLS.map(s => s.id))
export interface BankSnapshot {
  status: 'idle' | 'loading' | 'ready' | 'error'
  problems: OlympicProblem[]
  classifications: OlympicProblemV2[]
  issues: string[]
}
let snapshot: BankSnapshot = { status: 'idle', problems: [], classifications: [], issues: [] }
const listeners = new Set<() => void>()
const publish = (next: BankSnapshot) => { snapshot = next; listeners.forEach(listener => listener()) }
export const getBankSnapshot = () => snapshot
let pending: Promise<void> | undefined

/** Adapta o schema v2 às telas e ao motor atuais, preservando a classificação à parte. */
export function bankProblem(problem: OlympicProblemV2): OlympicProblem {
  return {
    id: problem.id, origin: problem.origin,
    source: { competition: problem.source.contest, year: problem.source.year, level: problem.source.level, phase: problem.source.phase, number: problem.source.number },
    url: problem.links.statement, solutionUrl: problem.links.solution,
    ...(problem.content && { content: problem.content }),
    format: problem.format,
    ...(problem.answer !== undefined && { answer: problem.answer }),
    ...(problem.answerItems && { answerItems: problem.answerItems }),
    ...(problem.warning !== undefined && { warning: problem.warning }),
    solutionKind: problem.links.solutionKind,
    skills: [problem.mainSkill, ...problem.alsoSkills], requires: problem.requires.map(r => r.skill),
    difficulty: (OLYMPIC_BANDS.indexOf(problem.band) + 1) as OlympicProblem['difficulty'],
    techniques: [...problem.solutionTechniques], verifiedAt: problem.verifiedAt,
    ...(problem.hints && { hints: [...problem.hints] }),
  }
}

export function loadBank(): Promise<void> {
  if (pending) return pending
  publish({ ...snapshot, status: 'loading' })
  pending = (async () => {
    try {
      const files = await Promise.all(Object.values(sources).map(load => load()))
      const classifications: OlympicProblemV2[] = []
      const issues: string[] = []
      const ids = new Set<string>()
      for (const file of files) for (const raw of file.default.problems) {
        const problem = validateProblemV2(raw, 'atlas', knownSkills)
        if (typeof problem === 'string') issues.push(problem)
        else if (ids.has(problem.id)) issues.push(`${problem.id}: id repetido`)
        else { ids.add(problem.id); classifications.push(problem) }
      }
      publish({ status: 'ready', classifications, problems: classifications.map(bankProblem), issues })
    } catch (error) {
      console.error('Falha ao carregar o banco de problemas', error)
      pending = undefined
      publish({ ...snapshot, status: 'error' })
    }
  })()
  return pending
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export function useBank(): BankSnapshot {
  const bank = useSyncExternalStore(subscribe, getBankSnapshot)
  useEffect(() => { if (bank.status === 'idle') void loadBank() }, [bank.status])
  return bank
}
