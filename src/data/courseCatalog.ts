import type { Area, Module, StudyItem } from './types'

/*
 * Atlas Lite: nenhum catálogo de curso vem embutido. Módulos e atividades são
 * só os que você cria no app; as áreas abaixo apenas organizam as telas.
 */

export const COURSE_REFERENCE = 'Curso'

export const areas: Area[] = [
  { id: 'mb', name: 'Matemática Básica', order: 1 },
  { id: 'ar', name: 'Aritmética', order: 2 },
  { id: 'al', name: 'Álgebra', order: 3 },
  { id: 'ge', name: 'Geometria', order: 4 },
  { id: 'cp', name: 'Complementos', order: 5 },
]

export const catalogModules: Module[] = []
export const catalogItems: StudyItem[] = []

/** Sem catálogo, não há atividades de exemplo para revisar. */
export const demoReviewItemIds: string[] = []
