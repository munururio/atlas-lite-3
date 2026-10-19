import { COURSE_HOME_URL } from '../config'
import type { Module, StudyItem } from '../data/types'

export interface CourseLink {
  url: string
  /** o quão específico é o link, para o texto do botão não prometer demais */
  scope: 'item' | 'module' | 'general'
  label: string
}

/** Link mais específico disponível: atividade, módulo (Curso) ou geral configurado. Nunca inventa. */
export function courseLinkFor(
  item: Pick<StudyItem, 'url'> | undefined,
  module: Pick<Module, 'url'> | undefined,
  generalUrl: string | undefined = COURSE_HOME_URL,
): CourseLink | undefined {
  if (item?.url) return { url: item.url, scope: 'item', label: 'Abrir a aula no curso' }
  if (module?.url) return { url: module.url, scope: 'module', label: 'Materiais do módulo no curso' }
  if (generalUrl) return { url: generalUrl, scope: 'general', label: 'Abrir o curso' }
  return undefined
}
