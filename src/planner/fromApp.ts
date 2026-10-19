import type { ExamView } from '../data/exams'
import { toDateKey } from '../lib/dateKey'
import type { Catalog } from '../state/catalog'
import type { AtlasState } from '../state/store'
import type { PlannerInput, PlannerPreferences } from './types'

/** Converte o estado do app na entrada do motor. Datas viram dias no fuso local aqui, não no motor. */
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
  return {
    today: args.today,
    modules: catalog.modules.map((module) => ({
      id: module.id,
      code: module.code,
      family: module.family,
      prerequisites: module.prerequisites,
      items: (catalog.itemsByModule.get(module.id) ?? []).map((item) => ({
        id: item.id,
        title: item.title,
        type: item.type,
        estimatedMinutes: item.estimatedMinutes,
        confirmedMinutes: item.durationMinutes,
      })),
    })),
    focusModuleId: state.focusModuleId,
    progress: Object.fromEntries(
      Object.entries(state.records).map(([id, record]) => [id, { status: record.status, completedOn: day(record.completedAt) }]),
    ),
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
