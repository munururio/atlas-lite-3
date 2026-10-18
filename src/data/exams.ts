// Agenda escolar (v0.2): avaliações de todas as matérias, não só matemática.

export type ExamType = 'trimestral' | 'semestral' | 'simulado' | 'formativa' | 'outro'
export type ExamDifficulty = 'leve' | 'normal' | 'dificil'

export const EXAM_TYPES: ExamType[] = ['trimestral', 'semestral', 'simulado', 'formativa', 'outro']
export const EXAM_DIFFICULTIES: ExamDifficulty[] = ['leve', 'normal', 'dificil']

export const EXAM_TYPE_LABEL: Record<ExamType, string> = {
  trimestral: 'Trimestral',
  semestral: 'Semestral',
  simulado: 'Simulado',
  formativa: 'Formativa',
  outro: 'Outro',
}

export const DIFFICULTY_LABEL: Record<ExamDifficulty, string> = {
  leve: 'Leve',
  normal: 'Normal',
  dificil: 'Difícil',
}

/** Campos editáveis de uma avaliação. */
export interface ExamFields {
  subject: string
  /** data local, AAAA-MM-DD */
  date: string
  type: ExamType
  difficulty: ExamDifficulty
  notes?: string
}

/** Avaliação com id estável, como vem do JSON. */
export interface SchoolExam extends ExamFields {
  id: string
}

/** Avaliação criada no próprio app. */
export interface CreatedExam extends SchoolExam {
  done: boolean
}

/** Alterações pessoais sobre uma avaliação importada do JSON, guardadas pelo id dela. */
export interface ImportedChange {
  /** só os campos que você mudou; os demais continuam seguindo o JSON */
  edits?: Partial<ExamFields>
  done?: boolean
  deleted?: boolean
  /** última versão vista no JSON: mantém a prova visível se ela sair do arquivo */
  snapshot?: ExamFields
}

/** Avaliação pronta para exibir: JSON + alterações locais, ou criada no app. */
export interface ExamView extends SchoolExam {
  done: boolean
  source: 'imported' | 'created'
  /** saiu do JSON, mas continua visível porque você a tinha alterado ou marcado */
  orphan: boolean
}
