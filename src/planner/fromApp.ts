import { isAvailable } from '../curriculum/knowledge'
import type { InProgress } from '../curriculum/olympic'
import type { Nudge, SelectorState } from '../curriculum/select'
import type { ExamView } from '../data/exams'
import { toDateKey } from '../lib/dateKey'
import { getBankSnapshot } from '../state/bank'
import type { Catalog } from '../state/catalog'
import { olympicOf } from '../state/olympic'
import { buildSkillsView, roadmapFor } from '../state/skills'
import type { AtlasState } from '../state/store'
import { buildQueue, challengeActivityId, unmappedModules } from './compose'
import type { PlannerInput, PlannerPreferences, PlannerProgress } from './types'

/** Escolhas que valem só para a sessão de hoje (plano D7 e D8), feitas na tela Hoje. */
export interface TodayChoices {
  /** "só problemas hoje": o curso fica de fora, mesmo com motivo */
  onlyProblems?: boolean
  /** "mais fácil", "mais difícil" ou "outro": só para a próxima escolha da habilidade */
  nudge?: Nudge
}

/**
 * Converte o estado do app na entrada do motor: habilidades e roadmap viram a fila do curso
 * com motivo; o banco classificado, o histórico e a evidência por faixa vão para o seletor,
 * que escolhe os problemas de cada sessão. Datas viram dias no fuso local aqui, não no motor.
 */
export function plannerInputFrom(args: {
  today: string
  catalog: Catalog
  state: AtlasState
  exams: ExamView[]
  unavailable?: string[]
  postponed?: Record<string, string>
  schoolDone?: Array<{ date: string; examId: string }>
  preferences?: Partial<PlannerPreferences>
  choices?: TodayChoices
}): PlannerInput {
  const { catalog, state } = args
  const day = (iso: string | undefined) => (iso ? toDateKey(new Date(iso)) : undefined)
  // a sessão de hoje não muda de forma porque você terminou algo hoje: o caminho
  // é calculado com o que estava feito até ontem (o que foi feito hoje entra como feito)
  const before = {
    ...state,
    records: Object.fromEntries(Object.entries(state.records).filter(([, r]) => !(r.status === 'done' && day(r.completedAt) === args.today))),
    olympic: state.olympic && { ...state.olympic, attempts: state.olympic.attempts.filter((a) => day(a.at) !== args.today) },
  }
  const view = buildSkillsView(before, catalog)
  const olympic = olympicOf(state)
  const attemptsBefore = olympicOf(before).attempts
  // em andamento até ontem: o que foi pausado só hoje ainda não estava em andamento (hoje ele
  // entra como feito). Andamento só com ajuda pedida não tem data: continua em andamento
  const inProgress: Record<string, InProgress> = {}
  for (const [problemId, open] of Object.entries(olympic.inProgress)) {
    const pauses = open.pauses.filter((at) => day(at) !== args.today)
    if (pauses.length || !open.pauses.length) inProgress[problemId] = { ...open, pauses }
  }
  const selector: SelectorState = {
    problems: getBankSnapshot().classifications,
    attempts: attemptsBefore,
    inProgress,
    evidence: view.evidence,
    theoryKnown: new Set(view.skills.filter((skill) => isAvailable(view.status.get(skill.id)?.stage ?? 'aprender')).map((skill) => skill.id)),
  }
  const { queue, activities, gaps, focus } = buildQueue({
    view,
    roadmap: roadmapFor(view),
    catalog,
    records: before.records,
    problems: olympic.problems,
    attempts: attemptsBefore,
    selector,
  })

  const progress: Record<string, PlannerProgress> = Object.fromEntries(
    Object.entries(state.records).map(([id, record]) => [id, { status: record.status, completedOn: day(record.completedAt) }]),
  )
  // desafio tentado hoje conta como feito na sessão de hoje; pausado hoje também
  // (bater o tempo não é falha, plano D7: ele continua na próxima sessão). O de um dia
  // anterior conta naquele dia: uma sessão só de problemas também é uma sessão feita na
  // semana. O dia mais recente fica; nada disso tira um problema em andamento do plano
  const touched = [
    ...olympic.attempts.map((attempt) => ({ problemId: attempt.problemId, on: day(attempt.at)! })),
    ...Object.entries(olympic.inProgress).flatMap(([problemId, open]) => open.pauses.map((at) => ({ problemId, on: day(at)! }))),
  ]
  for (const { problemId, on } of touched) {
    const id = challengeActivityId(problemId)
    if (on <= args.today && !(progress[id]?.completedOn && progress[id].completedOn! >= on)) progress[id] = { status: 'done', completedOn: on }
  }

  return {
    today: args.today,
    queue,
    activities,
    gaps,
    olympic: {
      selector,
      focus,
      ...(args.choices?.onlyProblems && { onlyProblemsToday: true }),
      ...(args.choices?.nudge && { nudge: args.choices.nudge }),
    },
    unmapped: unmappedModules(catalog, view, state.records),
    progress,
    reviews: state.reviews.map((review) => ({
      itemId: review.itemId,
      dueOn: day(review.dueAt)!,
      ...(review.reviewedAt && { reviewedOn: day(review.reviewedAt) }),
    })),
    exams: args.exams.map((exam) => ({ id: exam.id, subject: exam.subject, date: exam.date, difficulty: exam.difficulty, done: exam.done })),
    unavailable: args.unavailable ?? [],
    postponed: args.postponed ?? {},
    schoolDone: args.schoolDone ?? [],
    preferences: args.preferences,
  }
}
