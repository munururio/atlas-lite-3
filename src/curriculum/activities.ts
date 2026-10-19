import type { StudyItem, StudyItemType } from '../data/types'
import type { SkillMaterials } from './materials'

/*
 * Classificação pedagógica das atividades — campos separados, nunca um só:
 *   kind          o que é (aula, exemplo, fixação, embasamento, resumo, desafio)
 *   source        de onde vem (Curso, banco do Atlas, criada por você)
 *   practiceLevel nível de prática: 1 Fixação, 2 Embasamento, 3 desafio olímpico
 *   difficulty    dificuldade dentro do nível, só quando conhecida
 *   skillIds      habilidades que a atividade treina
 * Os níveis são a classificação PADRÃO: nem toda questão de Embasamento tem a
 * mesma dificuldade, e `difficulty` existe para refinar isso.
 */

export type ActivityKind = 'aula' | 'exemplo' | 'fixacao' | 'embasamento' | 'resumo' | 'desafio'
export type ActivitySource = 'curso' | 'atlas' | 'pessoal'
export type PracticeLevel = 1 | 2 | 3

export interface Activity {
  id: string
  title: string
  kind: ActivityKind
  source: ActivitySource
  practiceLevel?: PracticeLevel
  /** 1–5 dentro do nível, quando conhecida */
  difficulty?: number
  skillIds: string[]
}

export const KIND_BY_TYPE: Record<StudyItemType, ActivityKind> = {
  lesson: 'aula',
  example: 'exemplo',
  exercise: 'fixacao',
  list: 'embasamento',
  review: 'resumo',
}

export const PRACTICE_LEVEL: Partial<Record<ActivityKind, PracticeLevel>> = { fixacao: 1, embasamento: 2, desafio: 3 }

export const LEVEL_LABEL: Record<PracticeLevel, string> = {
  1: 'nível 1 · fácil',
  2: 'nível 2 · médio',
  3: 'nível 3 · olímpico',
}

/** Para que serve cada nível (o que a prática verifica). */
export const LEVEL_PURPOSE: Record<PracticeLevel, string> = {
  1: 'Aplicação direta dos conceitos: verifica a compreensão básica.',
  2: 'Aplicação mais elaborada, combinando ferramentas: consolida e dá fluência.',
  3: 'Problemas inéditos de olimpíada: estratégia e criatividade.',
}

/** Habilidades que cada atividade do curso treina (pelo vínculo habilidade → material). */
export function skillsByItem(materials: Map<string, SkillMaterials>): Map<string, string[]> {
  const index = new Map<string, string[]>()
  for (const [skillId, m] of materials) {
    for (const item of [...m.theory, ...m.fixacao, ...m.embasamento, ...m.summaries]) {
      index.set(item.id, [...(index.get(item.id) ?? []), skillId])
    }
  }
  return index
}

export function activityOf(item: StudyItem, skills: Map<string, string[]>): Activity {
  const kind = KIND_BY_TYPE[item.type]
  // o que você criou não recebe nível padrão: o Atlas não sabe o que é
  const source: ActivitySource = item.custom ? 'pessoal' : 'curso'
  return {
    id: item.id,
    title: item.title,
    kind,
    source,
    ...(source === 'curso' && PRACTICE_LEVEL[kind] && { practiceLevel: PRACTICE_LEVEL[kind] }),
    skillIds: skills.get(item.id) ?? [],
  }
}
