import type { ActivityKind, PracticeLevel } from '../curriculum/activities'
import type { Band } from '../curriculum/evidence'
import type { SkillStage } from '../curriculum/knowledge'
import type { HelpLevel } from '../curriculum/olympic'
import type { Nudge, ProblemRole, SelectorState, SessionProblem, UnReason } from '../curriculum/select'
import type { ExamDifficulty } from '../data/exams'
import type { StudyStatus } from '../data/types'

/** Preferências do planejamento (ATLAS_PLANEJADOR_V02.md, "Preferências iniciais confirmadas"). */
export interface PlannerPreferences {
  /** sessões de matemática obrigatórias por semana */
  sessionsPerWeek: number
  /** sessões extras, opcionais e separadas */
  optionalSessions: number
  /** carga nominal TOTAL da sessão (problemas, aulas, listas e revisões) */
  minutesPerSession: number
  /** tempo olímpico mínimo da sessão (plano D7): é um piso, e pode ocupar a sessão inteira */
  olympicMinutes: number
  /** quanto uma sessão pode passar do limite para não deixar uma atividade inteira de fora */
  toleranceMinutes: number
  /** dias preferidos (0 = domingo … 6 = sábado); preferência, não obrigação */
  preferredWeekdays: number[]
  /** teto de revisões por sessão, para não sufocar o conteúdo novo */
  maxReviewMinutes: number
  /** carga nominal de uma revisão (nova tentativa de um problema ou ideia) */
  reviewMinutes: number
  /** habilidades trabalhadas numa mesma sessão */
  maxSkillsPerSession: number
  /** teoria nova (aulas e exemplos) por sessão, sempre seguida de prática */
  theoryMinutes: number
  /** Fixação logo depois da teoria do mesmo trecho */
  followUpMinutes: number
  /** prática (Fixação ou Embasamento) de uma habilidade por sessão */
  practiceMinutes: number
  /** desafios olímpicos por sessão e o tempo nominal de cada um */
  challengesPerSession: number
  challengeMinutes: number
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
  olympicMinutes: 50,
  toleranceMinutes: 5,
  preferredWeekdays: [3, 4, 5, 6],
  maxReviewMinutes: 30,
  reviewMinutes: 10,
  maxSkillsPerSession: 2,
  theoryMinutes: 45,
  followUpMinutes: 20,
  practiceMinutes: 40,
  challengesPerSession: 2,
  challengeMinutes: 25,
  fallbackItemMinutes: 15,
  dailyMinutes: 150,
  minSessionMinutes: 45,
  schoolDailyMinutes: 30,
  schoolWindowDays: 7,
  eveMinutesByDifficulty: { leve: 30, normal: 45, dificil: 60 },
  prepTargetByDifficulty: { leve: 2, normal: 3, dificil: 5 },
}

// ── Entrada ──────────────────────────────────────────────────────────────

/** Uma atividade que pode entrar numa sessão (do curso ou um desafio do banco). */
export interface PlannerActivity {
  /** id do item do curso, ou "ob:<id do problema>" para desafios */
  id: string
  title: string
  kind: ActivityKind
  practiceLevel?: PracticeLevel
  /** estimativa nominal (ex.: derivada do curso) */
  estimatedMinutes?: number
  /** duração conferida; tem precedência e não é marcada como estimativa */
  confirmedMinutes?: number
  moduleId?: string
  moduleCode?: string
  /** desafio: link da prova */
  url?: string
  /** aprender: trecho (aula) a que a atividade pertence, para a prática seguir a teoria */
  unit?: number
  /** habilidade principal (para o que já foi feito hoje e para revisões) */
  skillId?: string
  /** Retorno por "faltou teoria": conclusão anterior à tentativa não dispensa a revisita. */
  revisit?: boolean
}

/**
 * Fila pedagógica: uma habilidade no passo em que você está, com as
 * atividades desse passo. A ordem é a do roadmap (o Atlas já decidiu o quê e
 * por quê); o motor decide quando, sem passar do tempo disponível.
 */
export interface SkillBlock {
  skillId: string
  skillName: string
  step: SkillStage
  activities: PlannerActivity[]
  /** por que esta habilidade agora */
  reason: string
  /** rumo ao olímpico: por que a habilidade importa em problemas */
  olympic: string
  unlocks: string[]
  /** pré-requisitos que só ficam prontos quando os blocos deles forem planejados antes */
  requires: string[]
  /** prática do curso no lugar de desafios que faltam (você pediu para continuar com o curso) */
  substitute?: boolean
  /**
   * Com o seletor (`PlannerInput.olympic`): o motivo concreto para este bloco do curso entrar
   * numa sessão (plano D10). Bloco sem motivo não entra: o curso nunca completa carga horária.
   */
  unReason?: UnReason
}

/**
 * O treino olímpico da sessão, pelo seletor (plano D7 e D8). Tudo aqui já vem calculado
 * de fora (o motor continua sem ler relógio, armazenamento ou tela).
 */
export interface OlympicPlanInput {
  /**
   * Banco classificado, histórico, andamento e evidência como estavam até ontem: a sessão
   * de hoje não muda de forma porque você tentou ou pausou algo hoje (isso entra como feito).
   */
  selector: SelectorState
  /** habilidades da frente (teoria conhecida), na ordem do caminho */
  focus: string[]
  /** "só problemas hoje": vale só para a sessão de hoje */
  onlyProblemsToday?: boolean
  /** botão "mais fácil", "mais difícil" ou "outro": vale só para a sessão de hoje */
  nudge?: Nudge
}

/** Habilidade sem atividade adequada: vira aviso, nunca outra atividade no lugar. */
export interface PlanGap {
  skillId: string
  skillName: string
  /** no-material: o curso não tem material desta habilidade (o treino depende do banco olímpico) */
  kind: 'no-challenges' | 'nothing-pending' | 'no-material'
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

export interface UnmappedModule {
  moduleId: string
  code: string
  pending: number
}

export interface PlannerInput {
  /** hoje, AAAA-MM-DD no fuso local. O motor não lê o relógio. */
  today: string
  /** fila pedagógica, na ordem do roadmap */
  queue: SkillBlock[]
  /** todas as atividades conhecidas (para o que já foi feito hoje e para revisões) */
  activities: PlannerActivity[]
  /** habilidades sem atividade adequada */
  gaps?: PlanGap[]
  /** módulos criados por você, sem habilidade ligada, com atividades pendentes (não entram no plano) */
  unmapped?: UnmappedModule[]
  progress: Record<string, PlannerProgress>
  /** revisões marcadas; `reviewedOn` = dia em que foi respondida pela última vez */
  reviews: Array<{ itemId: string; dueOn: string; reviewedOn?: string }>
  exams: PlannerExam[]
  /** dias que você marcou como indisponíveis */
  unavailable: string[]
  /** atividade → primeiro dia em que pode voltar ao plano */
  postponed: Record<string, string>
  /**
   * Com isto, o tempo olímpico de cada sessão vem do seletor, e o curso só entra pelos blocos
   * com motivo (`SkillBlock.unReason`). Sem isto, o motor compõe só com a fila, como antes.
   */
  olympic?: OlympicPlanInput
  /** preparações escolares já concluídas (dia + prova) */
  schoolDone?: Array<{ date: string; examId: string }>
  /** prova → preparações diárias já planejadas antes do primeiro dia deste plano e ainda não feitas */
  scheduledBlocks?: Record<string, number>
  preferences?: Partial<PlannerPreferences>
}

// ── Saída ────────────────────────────────────────────────────────────────

/** review = revisão espaçada; skill = passo de uma habilidade do roadmap */
export type TaskSource = 'review' | 'skill'

/** Um problema escolhido pelo seletor para a sessão (plano D7 e D8). */
export interface PlannedProblem {
  problemId: string
  /** em andamento, manutenção, frente ou o que entrou no tempo que sobrou */
  role: ProblemRole
  /** ausente num problema sem classificação (pessoal) */
  band?: Band
  mode: SessionProblem['mode']
  /** por que este problema, em uma frase */
  why: string
  /** depois de 3 sessões em andamento: a próxima ajuda a oferecer */
  offerHelp?: HelpLevel
}

export interface PlannedTask {
  itemId: string
  title: string
  kind: ActivityKind
  practiceLevel?: PracticeLevel
  moduleId?: string
  moduleCode?: string
  url?: string
  minutes: number
  /** true quando o tempo não foi conferido */
  estimated: boolean
  source: TaskSource
  /** habilidade que a tarefa desenvolve, o passo e o porquê */
  skillId?: string
  skillName?: string
  step?: SkillStage
  reason?: string
  olympic?: string
  substitute?: boolean
  /** problema escolhido pelo seletor (só em tarefas `desafio` do plano com o seletor) */
  problem?: PlannedProblem
  /** atividade do curso: o motivo concreto de ela estar na sessão (plano D10) */
  unReason?: UnReason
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
    | 'no-challenges'
    | 'nothing-pending'
    | 'no-material'
    | 'custom-unplanned'
    | 'session-short'
    | 'eve-unavailable'
    | 'school-tight'
    | 'prep-short'
    | 'exam-today'
    | 'optional-suspended'
    | 'goal-met'
    | 'estimates'
    | 'olympic-gap'
    | 'un-left-out'
    | 'only-problems'
    | 'nudge-unmet'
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
