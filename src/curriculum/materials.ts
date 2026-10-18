import type { StudyItem } from '../data/types'
import type { Skill } from './types'

/** Material do curso para uma habilidade, já separado por papel pedagógico. */
export interface SkillMaterials {
  /** aulas e exemplos, na ordem do curso */
  theory: StudyItem[]
  /** nível 1: Exercícios de Fixação */
  fixacao: StudyItem[]
  /** nível 2: listas de Embasamento (do módulo inteiro) */
  embasamento: StudyItem[]
  /** resumos do módulo */
  summaries: StudyItem[]
  moduleIds: string[]
}

export const emptyMaterials: SkillMaterials = { theory: [], fixacao: [], embasamento: [], summaries: [], moduleIds: [] }

/**
 * Trecho de cada aula: a aula e o que vem depois dela até a próxima aula
 * (exemplos e exercícios). Listas e resumos são do módulo inteiro.
 */
function segmentOf(items: StudyItem[]): Map<string, string | undefined> {
  const firstLesson = items.find((i) => i.type === 'lesson')?.title
  const segment = new Map<string, string | undefined>()
  let current = firstLesson
  for (const item of items) {
    if (item.type === 'lesson') current = item.title
    if (item.type !== 'list' && item.type !== 'review') segment.set(item.id, current)
  }
  return segment
}

export function materialsOf(skill: Skill, itemsByModule: Map<string, StudyItem[]>): SkillMaterials {
  const result: SkillMaterials = { theory: [], fixacao: [], embasamento: [], summaries: [], moduleIds: [] }
  const seen = new Set<string>()
  for (const resource of skill.resources) {
    const items = itemsByModule.get(resource.moduleId) ?? []
    if (!items.length) continue
    result.moduleIds.push(resource.moduleId)
    const segment = segmentOf(items)
    const wanted = resource.lessons ? new Set(resource.lessons) : undefined
    for (const item of items) {
      if (seen.has(item.id)) continue
      const moduleWide = item.type === 'list' || item.type === 'review'
      if (!moduleWide && wanted && !wanted.has(segment.get(item.id) ?? '')) continue
      seen.add(item.id)
      if (item.type === 'lesson' || item.type === 'example') result.theory.push(item)
      else if (item.type === 'exercise') result.fixacao.push(item)
      else if (item.type === 'list') result.embasamento.push(item)
      else result.summaries.push(item)
    }
  }
  return result
}

/** Materiais de todas as habilidades (calculado uma vez por catálogo). */
export function materialsBySkill(skills: Skill[], itemsByModule: Map<string, StudyItem[]>): Map<string, SkillMaterials> {
  return new Map(skills.map((skill) => [skill.id, materialsOf(skill, itemsByModule)]))
}
