import { useMemo } from 'react'
import { useBank } from '../state/bank'
import type { ExamView } from '../data/exams'
import { addDaysToKey, dateFromKey, toDateKey } from '../lib/dateKey'
import { useCatalog, type Catalog } from '../state/catalog'
import type { PrepRecord } from '../state/agenda'
import { useExams, usePrep } from '../state/examStore'
import { usePlannerPreferences } from '../state/settingsStore'
import { emptyPlanner, useAtlasState, type AtlasState } from '../state/store'
import { useTodayChoices } from '../state/today'
import { plannerInputFrom, type TodayChoices } from './fromApp'
import { generateWeeklyPlan } from './plan'
import type { MathSession, PlannerPreferences, WeeklyPlan } from './types'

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

export function buildPlans(args: {
  today: string
  catalog: Catalog
  state: AtlasState
  exams: ExamView[]
  schoolDone?: PrepRecord[]
  preferences?: Partial<PlannerPreferences>
  /** "só problemas hoje" e os botões: valem só para a sessão de hoje, nunca para a prévia */
  choices?: TodayChoices
}): Plans {
  const planner = args.state.planner ?? emptyPlanner
  const base = plannerInputFrom({ ...args, unavailable: planner.unavailable, postponed: planner.postponed })
  const current = generateWeeklyPlan(base)

  const plannedNow = current.sessions.flatMap((s) => s.tasks.filter((t) => t.source !== 'review' && !t.done).map((t) => t.itemId))
  const reviewedNow = new Set(current.sessions.flatMap((s) => s.tasks.filter((t) => t.source === 'review').map((t) => t.itemId)))
  // preparações diárias planejadas nesta semana e ainda não feitas contam na distribuição da seguinte
  const scheduledBlocks: Record<string, number> = {}
  for (const block of current.schoolBlocks) {
    if (block.kind === 'daily' && !block.done) scheduledBlocks[block.examId] = (scheduledBlocks[block.examId] ?? 0) + 1
  }
  // a semana seguinte parte do que esta deixa feito: estágios, roadmap e fila são
  // refeitos supondo concluídas as atividades planejadas (no fim do dia de cada
  // sessão), para a habilidade avançar de passo em vez de repetir um bloco vazio.
  // Desafio planejado não vira resultado inventado: só deixa de ser repetido.
  const simulated: AtlasState = { ...args.state, records: { ...args.state.records } }
  for (const session of current.sessions) {
    const end = dateFromKey(session.date)
    end.setHours(23, 59)
    for (const task of session.tasks) {
      if (task.source === 'review' || task.done || !args.catalog.itemById.has(task.itemId)) continue
      simulated.records[task.itemId] = { itemId: task.itemId, status: 'done', completedAt: end.toISOString(), updatedAt: end.toISOString() }
    }
  }
  const nextMonday = addDaysToKey(current.weekStart, 7)
  const ahead = plannerInputFrom({ ...args, choices: undefined, today: nextMonday, state: simulated, unavailable: planner.unavailable, postponed: planner.postponed })
  const next = generateWeeklyPlan({
    ...ahead,
    scheduledBlocks,
    progress: { ...ahead.progress, ...Object.fromEntries(plannedNow.map((id) => [id, { status: 'done' as const }])) },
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
  const bank = useBank()
  const state = useAtlasState()
  const catalog = useCatalog()
  const exams = useExams()
  const schoolDone = usePrep()
  const preferences = usePlannerPreferences()
  const choices = useTodayChoices()
  const today = toDateKey()
  return useMemo(
    () => buildPlans({ today, catalog, state, exams, schoolDone, preferences, choices }),
    [today, catalog, state, exams, schoolDone, preferences, choices, bank],
  )
}
