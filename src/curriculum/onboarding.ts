import type { KnowledgeState } from './knowledge'
import { AREAS, SKILLS } from './skills'
import type { Skill } from './types'

export interface OnboardingGroup {
  id: string
  name: string
  priority?: boolean
  skills: Skill[]
}

/** Áreas do caminho olímpico; o que é só escolar fica junto, no fim. */
export const ONBOARDING_GROUPS: OnboardingGroup[] = [
  ...AREAS.map((area) => ({
    id: area.id,
    name: area.name,
    priority: area.priority,
    skills: SKILLS.filter((s) => s.area === area.id && s.weight >= 2),
  })),
  { id: 'complementares', name: 'Complementares (escola)', skills: SKILLS.filter((s) => s.weight === 1) },
]

/**
 * Áreas com alguma habilidade ainda sem resposta. O ponto de partida só se
 * conclui com todas respondidas ("Não estudei" é resposta): concluído não pode
 * esconder habilidades "Não avaliada".
 */
export const unansweredGroups = (knowledge: KnowledgeState): OnboardingGroup[] =>
  ONBOARDING_GROUPS.filter((group) => group.skills.some((s) => !knowledge.declared[s.id]))
