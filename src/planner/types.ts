import type { ExamDifficulty } from '../data/exams'
import type { StudyItemType, StudyStatus } from '../data/types'

/** Preferências do planejamento (ATLAS_PLANEJADOR_V02.md, "Preferências iniciais confirmadas"). */
export interface PlannerPreferences {
  /** sessões de matemática obrigatórias por semana */
  sessionsPerWeek: number
  /** sessões extras, opcionais e separadas */
  optionalSessions: number
  /** carga nominal TOTAL da sessão (aulas, listas e revisões) */
  minutesPerSession: number
  /** quanto uma sessão pode passar do limite para não deixar uma atividade inteira de fora */
  toleranceMinutes: number
  /** dias preferidos (0 = domingo … 6 = sábado); preferência, não obrigação */
  preferredWeekdays: number[]
  /** teto de revisões por sessão, para não sufocar o conteúdo novo */
  maxReviewMinutes: number
  /** carga nominal de uma revisão (nova tentativa de um problema ou ideia) */
  reviewMinutes: number
  /** frentes prioritárias (combinatória) e o espaço reservado a elas por sessão */
  priorityFamilies: string[]
  priorityMinutes: number
  /** atividade sem tempo conhecido conta como esta estimativa */
  fallbackItemMinutes: number
  /** disponibilidade geral de estudo por dia: matemática e escola cabem aqui dentro */
  dailyMinutes: number
  /** sessão de matemática que ficaria menor que isto não é marcada naquele dia */
  minSessionMinutes: number
  /** preparação escolar diária, separada da matemática, quando há prova na janela */
  schoolDailyMinutes: number
  /** a preparação diária começa quando a prova está a até tantos dias */
  schoolWindowDays: number
  /** véspera: tempo para CADA prova do dia seguinte, pela dificuldade */
  eveMinutesByDifficulty: Record<ExamDifficulty, number>
  /** preparações diárias desejadas por prova dentro da janela (para distribuir entre matérias) */
  prepTargetByDifficulty: Record<ExamDifficulty, number>
}

export const DEFAULT_PREFERENCES: PlannerPreferences = {
  sessionsPerWeek: 2,
  optionalSessions: 1,
  minutesPerSession: 90,
  toleranceMinutes: 5,
  preferredWeekdays: [3, 4, 5, 6],
  maxReviewMinutes: 30,
  reviewMinutes: 10,
  priorityFamilies: ['CB', 'PB'],
  priorityMinutes: 30,
  fallbackItemMinutes: 15,
  dailyMinutes: 150,
  minSessionMinutes: 45,
  schoolDailyMinutes: 30,
  schoolWindowDays: 7,
  eveMinutesByDifficulty: { leve: 30, normal: 45, dificil: 60 },
  prepTargetByDifficulty: { leve: 2, normal: 3, dificil: 5 },
}

// ── Entrada ──────────────────────────────────────────────────────────────

export interface PlannerItem {
  id: string
  title: string
  type: StudyItemType
  /** estimativa nominal (ex.: derivada do curso) */
  estimatedMinutes?: number
  /** duração conferida; tem precedência e não é marcada como estimativa */
  confirmedMinutes?: number
}

export interface PlannerModule {
  id: string
  code: string
  family?: string
  /** ids de módulos cujas AULAS precisam estar concluídas */
  prerequisites: string[]
  /** atividades na ordem de estudo */
  items: PlannerItem[]
}

export interface PlannerProgress {
  status: StudyStatus
  /** dia (AAAA-MM-DD, fuso local) em que foi concluída */
  completedOn?: string
}

export interface PlannerExam {
  id: string
  subject: string
  date: string
  difficulty: ExamDifficulty
  done: boolean
}

export interface PlannerInput {
  /** hoje, AAAA-MM-DD no fuso local. O motor não lê o relógio. */
  today: string
  /** módulos na ordem do currículo (Curso) */
  modules: PlannerModule[]
  /** módulo em andamento: vem antes dos demais na sequência */
  focusModuleId?: string
  progress: Record<string, PlannerProgress>
  /** revisões marcadas; `reviewedOn` = dia em que foi respondida pela última vez */
  reviews: Array<{ itemId: string; dueOn: string; reviewedOn?: string }>
  exams: PlannerExam[]
  /** dias que você marcou como indisponíveis */
  unavailable: string[]
  /** atividade → primeiro dia em que pode voltar ao plano */
  postponed: Record<string, string>
  /** preparações escolares já concluídas (dia + prova) */
  schoolDone?: Array<{ date: string; examId: string }>
  /** prova → preparações diárias já planejadas antes do primeiro dia deste plano e ainda não feitas */
  scheduledBlocks?: Record<string, number>
  preferences?: Partial<PlannerPreferences>
}

// ── Saída ────────────────────────────────────────────────────────────────

/** review = revisão espaçada; priority = frente prioritária; sequence = próxima da trilha */
export type TaskSource = 'review' | 'priority' | 'sequence'

export interface PlannedTask {
  itemId: string
  moduleId: string
  moduleCode: string
  title: string
  type: StudyItemType
  minutes: number
  /** true quando o tempo não foi conferido */
  estimated: boolean
  source: TaskSource
  /** concluída hoje (aparece na sessão de hoje e consome o orçamento dela) */
  done: boolean
}

export interface MathSession {
  date: string
  kind: 'required' | 'optional'
  tasks: PlannedTask[]
  /** soma nominal das tarefas, inclusive as já concluídas */
  plannedMinutes: number
  budgetMinutes: number
}

export interface SchoolBlock {
  id: string
  date: string
  examId: string
  subject: string
  examDate: string
  difficulty: ExamDifficulty
  /** daily = preparação gradual; eve = véspera, uma para cada prova do dia seguinte */
  kind: 'daily' | 'eve'
  minutes: number
  /** só o nome da matéria: o Atlas não inventa conteúdo escolar */
  label: string
  done: boolean
}

/** Dia sem matemática nova: véspera de qualquer prova ou o próprio dia da prova. */
export interface BlockedDay {
  date: string
  kind: 'eve' | 'exam'
  subjects: string[]
}

export interface DoneDay {
  date: string
  items: number
  minutes: number
}

export interface PlanNote {
  code:
    | 'no-days'
    | 'not-enough-days'
    | 'goal-reduced'
    | 'blocked-today'
    | 'session-reduced'
    | 'too-long'
    | 'nothing-eligible'
    | 'blocked-by-prerequisites'
    | 'eve-unavailable'
    | 'school-tight'
    | 'prep-short'
    | 'exam-today'
    | 'optional-suspended'
    | 'goal-met'
    | 'estimates'
  message: string
}

export interface WeeklyPlan {
  today: string
  weekStart: string
  weekEnd: string
  /** sessões de hoje em diante (inclusive a de hoje, com o que já foi feito) */
  sessions: MathSession[]
  schoolBlocks: SchoolBlock[]
  /** dias desta semana (de hoje em diante) sem matemática nova por causa de prova */
  blockedDays: BlockedDay[]
  /** dias desta semana, antes de hoje, em que houve matemática concluída */
  doneDays: DoneDay[]
  /** o que impede um plano completo — mostrado como está, sem esconder */
  limitations: PlanNote[]
  /** decisões tomadas pelo motor */
  notes: PlanNote[]
}
