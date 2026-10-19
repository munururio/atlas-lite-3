import { useMemo } from 'react'
import type { ExamView } from '../data/exams'
import { addDaysToKey, toDateKey } from '../lib/dateKey'
import { useCatalog, type Catalog } from '../state/catalog'
import { useExams } from '../state/examStore'
import { emptyPlanner, useAtlasState, type AtlasState } from '../state/store'
import { plannerInputFrom } from './fromApp'
import { generateWeeklyPlan } from './plan'
import type { MathSession, WeeklyPlan } from './types'

export interface Plans {
  today: string
  current: WeeklyPlan
  /** semana seguinte, supondo feito o que está planejado nesta */
  next: WeeklyPlan
  /** sessão de hoje, se houver */
  todaySession?: MathSession
  /** próxima sessão a partir de amanhã, nesta semana ou na seguinte */
  upcoming?: MathSession
}

export function buildPlans(args: { today: string; catalog: Catalog; state: AtlasState; exams: ExamView[] }): Plans {
  const planner = args.state.planner ?? emptyPlanner
  const base = plannerInputFrom({ ...args, unavailable: planner.unavailable, postponed: planner.postponed })
  const current = generateWeeklyPlan(base)

  const plannedNow = current.sessions.flatMap((s) => s.tasks.filter((t) => t.source !== 'review' && !t.done).map((t) => t.itemId))
  const reviewedNow = new Set(current.sessions.flatMap((s) => s.tasks.filter((t) => t.source === 'review').map((t) => t.itemId)))
  const scheduledBlocks: Record<string, number> = {}
  for (const block of current.schoolBlocks) scheduledBlocks[block.examId] = (scheduledBlocks[block.examId] ?? 0) + 1
  const next = generateWeeklyPlan({
    ...base,
    today: addDaysToKey(current.weekStart, 7),
    scheduledBlocks,
    progress: { ...base.progress, ...Object.fromEntries(plannedNow.map((id) => [id, { status: 'done' as const }])) },
    reviews: base.reviews.filter((r) => !reviewedNow.has(r.itemId)),
  })

  const sessions = [...current.sessions, ...next.sessions]
  return {
    today: args.today,
    current,
    next,
    todaySession: sessions.find((s) => s.date === args.today),
    upcoming: sessions.find((s) => s.date > args.today),
  }
}

/** Planos recalculados a cada mudança de progresso, provas ou ajustes. */
export function usePlans(): Plans {
  const state = useAtlasState()
  const catalog = useCatalog()
  const exams = useExams()
  const today = toDateKey()
  return useMemo(() => buildPlans({ today, catalog, state, exams }), [today, catalog, state, exams])
}
