// Modelo de dados (ATLAS_SPEC.md §7). Mantido enxuto de propósito.

export interface Area {
  id: string
  name: string
  order: number
}

/**
 * course        → confirmado no curso
 * complement → complemento proposto (adicionado depois)
 * catalog    → confirmado no catálogo atual do curso
 */
export type ModuleOrigin = 'course' | 'complement' | 'catalog'

export interface Module {
  id: string
  code: string
  title: string
  areaId: string
  originalCourseOrder?: number
  origin: ModuleOrigin
  prerequisites: string[]
  /** link da página de materiais do módulo, só quando veio de fonte confiável (ex.: o material do curso) */
  url?: string
  /** criado pelo usuário neste navegador */
  custom?: boolean
}

export type StudyItemType = 'lesson' | 'example' | 'exercise' | 'review'

export interface StudyItem {
  id: string
  moduleId: string
  title: string
  type: StudyItemType
  originalCourseOrder?: number
  /** onde a atividade acontece; nunca um link inventado */
  reference?: string
  url?: string
  custom?: boolean
}

export type StudyStatus = 'pending' | 'in_progress' | 'done'

export interface StudyRecord {
  itemId: string
  status: StudyStatus
  completedAt?: string
  notes?: string
  comparedWithTeacher?: boolean
  updatedAt: string
}

export type ReviewResult = 'solo' | 'helped'

export interface Review {
  id: string
  itemId: string
  dueAt: string
  result?: ReviewResult
  reviewedAt?: string
  solutionViewed?: boolean
  /** criado pelo botão de exemplos de demonstração */
  demo?: boolean
}

export interface Settings {
  weeklyGoalMinutes?: number
  availableDays?: number[]
}
