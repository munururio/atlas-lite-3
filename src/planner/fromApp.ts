import type { ExamView } from '../data/exams'
import { toDateKey } from '../lib/dateKey'
import type { Catalog } from '../state/catalog'
import { olympicOf } from '../state/olympic'
import { buildSkillsView, roadmapFor } from '../state/skills'
import type { AtlasState } from '../state/store'
import { buildQueue, challengeActivityId, unmappedModules } from './compose'
import type { PlannerInput, PlannerPreferences, PlannerProgress } from './types'

/**
 * Converte o estado do app na entrada do motor: habilidades, roadmap e banco
 * olímpico viram a fila pedagógica. Datas viram dias no fuso local aqui, não no motor.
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
  const { queue, activities, gaps } = buildQueue({
    view,
    roadmap: roadmapFor(view),
    catalog,
    records: before.records,
    problems: olympic.problems,
    attempts: olympicOf(before).attempts,
  })

  const progress: Record<string, PlannerProgress> = Object.fromEntries(
    Object.entries(state.records).map(([id, record]) => [id, { status: record.status, completedOn: day(record.completedAt) }]),
  )
  // desafio tentado hoje conta como feito na sessão de hoje; pausado hoje também
  // (bater o tempo não é falha, plano D7: ele continua na próxima sessão)
  const touchedToday = [
    ...olympic.attempts.filter((attempt) => day(attempt.at) === args.today).map((attempt) => attempt.problemId),
    ...Object.entries(olympic.inProgress).filter(([, open]) => open.pauses.some((at) => day(at) === args.today)).map(([problemId]) => problemId),
  ]
  for (const problemId of touchedToday) progress[challengeActivityId(problemId)] = { status: 'done', completedOn: args.today }

  return {
    today: args.today,
    queue,
    activities,
    gaps,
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
