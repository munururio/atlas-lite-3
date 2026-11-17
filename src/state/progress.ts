import { useMemo } from 'react'
import { buildProgress, type Progress } from '../curriculum/progress'
import { getBankSnapshot, useBank } from './bank'
import type { Catalog } from './catalog'
import { olympicOf, useOlympic } from './olympic'
import { buildSkillsView, useSkills, type SkillsView } from './skills'
import type { AtlasState } from './store'

/** O progresso a partir do que já está calculado: tentativas válidas, banco e evidência por faixa. */
export function progressFrom(olympic: Pick<ReturnType<typeof olympicOf>, 'attempts' | 'problems'>, view: Pick<SkillsView, 'skills' | 'evidence'>, now = new Date()): Progress {
  return buildProgress({
    attempts: olympic.attempts,
    problems: olympic.problems,
    classifications: getBankSnapshot().classifications,
    evidence: view.evidence,
    skillIds: view.skills.map((skill) => skill.id),
    now,
  })
}

/** O mesmo, direto do estado salvo (testes e leitura de backup). */
export function buildProgressView(state: Pick<AtlasState, 'records' | 'knowledge' | 'olympic'>, catalog: Catalog, now = new Date()): Progress {
  return progressFrom(olympicOf(state), buildSkillsView(state, catalog, now), now)
}

/** Progresso do treino olímpico, recalculado a cada tentativa registrada. */
export function useProgress(): Progress {
  const olympic = useOlympic()
  const view = useSkills()
  const bank = useBank()
  return useMemo(() => progressFrom(olympic, view), [olympic, view, bank])
}
