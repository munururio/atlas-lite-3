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

/**
 * Pré-requisito de um módulo.
 * course      → escrito no guia (com a página)
 * inferred → dependência pedagógica deduzida pelo Atlas, com o motivo
 */
export interface Prerequisite {
  moduleId: string
  source: 'course' | 'inferred'
  reason: string
}

export interface Module {
  id: string
  code: string
  title: string
  areaId: string
  originalCourseOrder?: number
  origin: ModuleOrigin
  /** ids dos módulos que vêm antes (detalhes em prerequisiteInfo) */
  prerequisites: string[]
  prerequisiteInfo?: Prerequisite[]
  /** frente do currículo (prefixo do código, ex.: CB) */
  family?: string
  /** página do curso onde o módulo começa */
  coursePage?: number
  /** link da página de materiais do módulo, só quando veio de fonte confiável (ex.: o material do curso) */
  url?: string
  /** criado pelo usuário neste navegador */
  custom?: boolean
}

export type StudyItemType = 'lesson' | 'example' | 'exercise' | 'list' | 'review'

export interface StudyItem {
  id: string
  moduleId: string
  title: string
  type: StudyItemType
  originalCourseOrder?: number
  /** onde a atividade acontece; nunca um link inventado */
  reference?: string
  url?: string
  /** data no cronograma original do curso — referência, não obrigação */
  courseDate?: string
  coursePage?: number
  /** listas: números das questões, como aparecem no curso */
  questions?: string[]
  /** estimativa nominal (não é a duração real); ver src/data/courseCatalog.ts */
  estimatedMinutes?: number
  /** duração conferida pelo usuário, quando houver */
  durationMinutes?: number
  custom?: boolean
}

export type StudyStatus = 'pending' | 'in_progress' | 'done'

/** "Como foi?" numa atividade de prática (Fixação, Embasamento). */
export type PracticeResult = 'bem' | 'parcial' | 'dificil'

export interface StudyRecord {
  itemId: string
  status: StudyStatus
  completedAt?: string
  /** como foi, quando você contou */
  result?: PracticeResult
  resultAt?: string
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
