import { useMemo } from 'react'
import { knowledgeFrom, skillStatus, type KnowledgeState, type SkillStatus } from '../curriculum/knowledge'
import { materialsBySkill, type SkillMaterials } from '../curriculum/materials'
import { SKILLS } from '../curriculum/skills'
import type { Skill } from '../curriculum/types'
import { useCatalog, type Catalog } from './catalog'
import { useAtlasState, type AtlasState } from './store'

export interface SkillsView {
  skills: Skill[]
  materials: Map<string, SkillMaterials>
  status: Map<string, SkillStatus>
  knowledge: KnowledgeState
  /** habilidade → habilidades que dependem dela */
  dependents: Map<string, string[]>
}

const dependents = new Map<string, string[]>()
for (const skill of SKILLS) {
  for (const p of skill.prerequisites) dependents.set(p.skillId, [...(dependents.get(p.skillId) ?? []), skill.id])
}

export function buildSkillsView(state: Pick<AtlasState, 'records' | 'knowledge'>, catalog: Catalog): SkillsView {
  const materials = materialsBySkill(SKILLS, catalog.itemsByModule)
  const knowledge = knowledgeFrom(state.knowledge)
  const status = new Map(SKILLS.map((skill) => [skill.id, skillStatus(skill, materials.get(skill.id)!, state.records, knowledge)]))
  return { skills: SKILLS, materials, status, knowledge, dependents }
}

/** Habilidades com estágio e evidências, recalculadas a cada mudança de progresso. */
export function useSkills(): SkillsView {
  const { records, knowledge } = useAtlasState()
  const catalog = useCatalog()
  return useMemo(() => buildSkillsView({ records, knowledge }, catalog), [records, knowledge, catalog])
}
