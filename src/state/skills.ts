import { useMemo } from 'react'
import { skillsByItem } from '../curriculum/activities'
import { buildEvidence, type SkillEvidence } from '../curriculum/evidence'
import { knowledgeFrom, skillStatus, type ChallengeEvidence, type KnowledgeState, type SkillStatus } from '../curriculum/knowledge'
import { materialsBySkill, type SkillMaterials } from '../curriculum/materials'
import { legacyChallengeResult, problemLabel } from '../curriculum/olympic'
import { buildRoadmap, type Roadmap } from '../curriculum/roadmap'
import { AREAS, SKILLS } from '../curriculum/skills'
import type { Skill } from '../curriculum/types'
import { DEFAULT_PREFERENCES } from '../planner/types'
import { useCatalog, type Catalog } from './catalog'
import { getBankSnapshot, useBank } from './bank'
import { olympicOf } from './olympic'
import { useAtlasState, type AtlasState } from './store'

export interface SkillsView {
  skills: Skill[]
  materials: Map<string, SkillMaterials>
  status: Map<string, SkillStatus>
  /** evidência por faixa de cada habilidade (plano D3): conquista, declarada, a revalidar */
  evidence: Map<string, SkillEvidence>
  knowledge: KnowledgeState
  /** habilidade → habilidades que dependem dela */
  dependents: Map<string, string[]>
  /** atividade do curso → habilidades que ela treina */
  skillsByItem: Map<string, string[]>
  /** atividades concluídas, mais as aulas de módulos marcados como feitos no curso */
  completed: Set<string>
}

const dependents = new Map<string, string[]>()
for (const skill of SKILLS) {
  for (const p of skill.prerequisites) dependents.set(p.skillId, [...(dependents.get(p.skillId) ?? []), skill.id])
}

export function buildSkillsView(state: Pick<AtlasState, 'records' | 'knowledge' | 'olympic'>, catalog: Catalog, now = new Date()): SkillsView {
  const materials = materialsBySkill(SKILLS, catalog.itemsByModule)
  const knowledge = knowledgeFrom(state.knowledge)
  // tentativas de desafios viram evidência das habilidades que o problema treina
  // (pausar não é tentativa: o andamento não entra aqui)
  const olympic = olympicOf(state)
  const problemById = new Map(olympic.problems.map((p) => [p.id, p]))
  const challenges = new Map<string, ChallengeEvidence[]>()
  for (const attempt of olympic.attempts) {
    const problem = problemById.get(attempt.problemId)
    if (!problem) continue
    for (const id of problem.skills) {
      challenges.set(id, [...(challenges.get(id) ?? []), { problemId: problem.id, at: attempt.at, result: legacyChallengeResult(attempt), label: problemLabel(problem) }])
    }
  }
  const status = new Map(
    SKILLS.map((skill) => [skill.id, skillStatus(skill, materials.get(skill.id)!, state.records, knowledge, challenges.get(skill.id))]),
  )
  // por faixa, a classificação do banco decide a faixa e a habilidade principal
  const evidence = buildEvidence({
    skillIds: SKILLS.map((skill) => skill.id),
    problems: olympic.problems,
    classifications: getBankSnapshot().classifications,
    attempts: olympic.attempts,
    declared: knowledge.declared,
    now,
  })
  const completed = new Set(Object.values(state.records).filter((r) => r.status === 'done').map((r) => r.itemId))
  for (const moduleId of Object.keys(knowledge.watchedModules)) {
    for (const item of catalog.itemsByModule.get(moduleId) ?? []) if (item.type === 'lesson') completed.add(item.id)
  }
  return { skills: SKILLS, materials, status, evidence, knowledge, dependents, skillsByItem: skillsByItem(materials), completed }
}

/** Habilidades com estágio e evidências, recalculadas a cada mudança de progresso. */
export function useSkills(): SkillsView {
  const { records, knowledge, olympic } = useAtlasState()
  const catalog = useCatalog()
  const bank = useBank()
  return useMemo(() => buildSkillsView({ records, knowledge, olympic }, catalog), [records, knowledge, olympic, catalog, bank])
}

/** Caminho de habilidades proposto pelo Atlas (ver curriculum/roadmap.ts). */
export function roadmapFor(view: SkillsView): Roadmap {
  return buildRoadmap({
    skills: view.skills,
    areas: AREAS,
    status: view.status,
    materials: view.materials,
    sessionsPerWeek: DEFAULT_PREFERENCES.sessionsPerWeek,
    done: (itemId) => view.completed.has(itemId),
  })
}

export function useRoadmap(): Roadmap {
  const view = useSkills()
  return useMemo(() => roadmapFor(view), [view])
}
