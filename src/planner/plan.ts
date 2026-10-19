import { addDaysToKey, daysBetween, weekStartOf, weekdayOfKey } from '../lib/dateKey'
import {
  DEFAULT_PREFERENCES,
  type DoneDay,
  type MathSession,
  type PlanNote,
  type PlannedTask,
  type PlannerInput,
  type PlannerItem,
  type PlannerModule,
  type PlannerPreferences,
  type SchoolBlock,
  type TaskSource,
  type WeeklyPlan,
} from './types'

/*
 * Motor de planejamento semanal — puro e determinístico.
 *
 * Mesmo input, mesmo plano: nada aqui lê o relógio, o armazenamento ou a tela.
 * O plano é recalculado a partir do progresso real, então uma sessão perdida
 * não vira dívida: o que não foi feito simplesmente volta para a fila, e cada
 * semana tem no máximo as sessões que cabem nela.
 *
 * Ordem de uma sessão (orçamento nominal, atividades inteiras):
 *   1. o que você já concluiu hoje (consome o orçamento: terminar rápido não
 *      traz tarefa nova)
 *   2. revisões vencidas, até maxReviewMinutes
 *   3. frente prioritária (combinatória) elegível, até priorityMinutes
 *   4. a sequência da trilha (módulo em foco, depois a ordem do curso)
 * Um módulo só entra quando as AULAS dos pré-requisitos estão concluídas.
 */

const WEEK = 7

const fmtDay = (key: string) => {
  const [, m, d] = key.split('-')
  return `${d}/${m}`
}

function minutesOf(item: PlannerItem, prefs: PlannerPreferences): { minutes: number; estimated: boolean } {
  if (item.confirmedMinutes) return { minutes: item.confirmedMinutes, estimated: false }
  return { minutes: item.estimatedMinutes ?? prefs.fallbackItemMinutes, estimated: true }
}

export function generateWeeklyPlan(input: PlannerInput): WeeklyPlan {
  const prefs: PlannerPreferences = { ...DEFAULT_PREFERENCES, ...input.preferences }
  const { today } = input
  const weekStart = weekStartOf(today)
  const weekEnd = addDaysToKey(weekStart, WEEK - 1)
  const week = Array.from({ length: WEEK }, (_, i) => addDaysToKey(weekStart, i))
  const unavailable = new Set(input.unavailable)
  const limitations: PlanNote[] = []
  const notes: PlanNote[] = []

  const itemIndex = new Map<string, { item: PlannerItem; module: PlannerModule; position: number }>()
  for (const module of input.modules) {
    for (const item of module.items) itemIndex.set(item.id, { item, module, position: itemIndex.size })
  }
  const statusOf = (id: string) => input.progress[id]?.status ?? 'pending'

  // ── Provas e blocos escolares ────────────────────────────────────────────
  const exams = input.exams
    .filter((e) => !e.done && e.date >= today && daysBetween(today, e.date) <= prefs.examLookaheadDays)
    .sort((a, b) => a.date.localeCompare(b.date) || a.subject.localeCompare(b.subject) || a.id.localeCompare(b.id))

  const blocks: SchoolBlock[] = []
  const blocksPerDay = new Map<string, number>()
  for (const exam of exams) {
    if (exam.date === today) {
      notes.push({ code: 'exam-today', message: `Prova de ${exam.subject} hoje.` })
      continue
    }
    const wanted = Math.max(0, prefs.blocksByDifficulty[exam.difficulty] - (input.scheduledBlocks?.[exam.id] ?? 0))
    if (!wanted) continue
    let placed = 0
    for (let day = addDaysToKey(exam.date, -1); day >= today && placed < wanted; day = addDaysToKey(day, -1)) {
      if (unavailable.has(day) || (blocksPerDay.get(day) ?? 0) >= prefs.maxSchoolBlocksPerDay) continue
      blocks.push({
        id: `${exam.id}@${day}`,
        date: day,
        examId: exam.id,
        subject: exam.subject,
        examDate: exam.date,
        difficulty: exam.difficulty,
        minutes: prefs.schoolBlockMinutes,
        label: `Estudar ${exam.subject}`,
      })
      blocksPerDay.set(day, (blocksPerDay.get(day) ?? 0) + 1)
      placed++
    }
    if (placed === 0) {
      limitations.push({ code: 'exam-no-day', message: `Sem dia livre para estudar ${exam.subject} antes da prova de ${fmtDay(exam.date)}.` })
    } else if (placed < wanted) {
      notes.push({ code: 'exam-partial', message: `${exam.subject}: só ${placed} de ${wanted} blocos cabem antes da prova de ${fmtDay(exam.date)}.` })
    }
  }
  const schoolBlocks = blocks.filter((b) => b.date <= weekEnd).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))

  // ── O que já foi feito nesta semana ──────────────────────────────────────
  const doneMap = new Map<string, DoneDay>()
  const doneToday: PlannerItem[] = []
  for (const [id, entry] of Object.entries(input.progress)) {
    const known = itemIndex.get(id)
    if (!known || entry.status !== 'done' || !entry.completedOn) continue
    if (entry.completedOn < weekStart || entry.completedOn > today) continue
    const day = doneMap.get(entry.completedOn) ?? { date: entry.completedOn, items: 0, minutes: 0 }
    day.items += 1
    day.minutes += minutesOf(known.item, prefs).minutes
    doneMap.set(entry.completedOn, day)
    if (entry.completedOn === today) doneToday.push(known.item)
  }
  doneToday.sort((a, b) => itemIndex.get(a.id)!.position - itemIndex.get(b.id)!.position)
  const doneDays = [...doneMap.values()].filter((d) => d.date < today).sort((a, b) => a.date.localeCompare(b.date))
  const startedToday = doneToday.length > 0

  // ── Dias das sessões ─────────────────────────────────────────────────────
  const examDays = new Set(exams.map((e) => e.date))
  const hardEveDays = new Set(exams.filter((e) => e.difficulty === 'dificil').map((e) => addDaysToKey(e.date, -1)))
  const penalty = (day: string) => (examDays.has(day) ? 2 : 0) + (hardEveDays.has(day) ? 1 : 0)
  const preferred = (day: string) => prefs.preferredWeekdays.includes(weekdayOfKey(day))
  // evitar dia de prova (e véspera de prova difícil) vem antes da preferência de dia da semana
  const rank = (a: string, b: string) =>
    penalty(a) - penalty(b) || Number(!preferred(a)) - Number(!preferred(b)) || a.localeCompare(b)

  const candidates = week.filter((day) => day >= today && !unavailable.has(day))
  const required = Math.max(0, prefs.sessionsPerWeek - doneDays.length)
  const chosen: Array<{ date: string; kind: MathSession['kind'] }> = []
  // a sessão de hoje já começou: ela conta, onde quer que caia
  if (startedToday) chosen.push({ date: today, kind: required > 0 ? 'required' : 'optional' })
  const pool = candidates.filter((day) => !chosen.some((c) => c.date === day)).sort(rank)
  while (chosen.filter((c) => c.kind === 'required').length < required && pool.length) {
    chosen.push({ date: pool.shift()!, kind: 'required' })
  }

  const weekExams = exams.filter((e) => e.date <= addDaysToKey(weekEnd, 1))
  const heavyWeek = weekExams.some((e) => e.difficulty === 'dificil') || weekExams.length >= 2
  // a opcional também pode cair fora de quarta a sábado; a ordem já prefere esses dias
  if (prefs.optionalSessions > 0 && pool.length) {
    if (heavyWeek) {
      notes.push({ code: 'optional-suspended', message: 'Sessão opcional suspensa: semana com prova difícil ou várias provas.' })
    } else {
      const already = chosen.filter((c) => c.kind === 'optional').length
      for (const day of pool.slice(0, Math.max(0, prefs.optionalSessions - already))) chosen.push({ date: day, kind: 'optional' })
    }
  }

  if (!candidates.length && !startedToday) {
    limitations.push({ code: 'no-days', message: 'Nenhum dia livre para matemática no resto desta semana.' })
  } else if (chosen.filter((c) => c.kind === 'required').length < required) {
    const got = chosen.filter((c) => c.kind === 'required').length
    limitations.push({
      code: 'not-enough-days',
      message: `Só ${got} de ${required} sessões cabem nos dias livres desta semana. O que faltar não vira dívida.`,
    })
  } else if (required === 0 && !startedToday) {
    notes.push({ code: 'goal-met', message: `Meta de ${prefs.sessionsPerWeek} sessões desta semana já cumprida.` })
  }
  chosen.sort((a, b) => a.date.localeCompare(b.date))

  // ── Fila de matemática ───────────────────────────────────────────────────
  // O que foi planejado para uma sessão anterior conta como feito ao liberar
  // pré-requisitos das seguintes. Se não for feito, o próximo cálculo ajusta.
  const plannedBefore = new Set<string>()
  const settled = (id: string) => statusOf(id) === 'done' || plannedBefore.has(id)
  const moduleById = new Map(input.modules.map((m) => [m.id, m]))
  const lessonsSettled = (moduleId: string) => {
    const module = moduleById.get(moduleId)
    // pré-requisito fora do catálogo (ex.: módulo seu que foi excluído) não bloqueia para sempre
    return !module || module.items.filter((i) => i.type === 'lesson').every((i) => settled(i.id))
  }
  const eligible = (module: PlannerModule) => module.prerequisites.every(lessonsSettled)

  const focusIndex = Math.max(0, input.modules.findIndex((m) => m.id === input.focusModuleId))
  const ordered = [...input.modules.slice(focusIndex), ...input.modules.slice(0, focusIndex)]
  const isPriority = (m: PlannerModule) => !!m.family && prefs.priorityFamilies.includes(m.family)
  const assigned = new Set<string>()
  const pendingOf = (modules: PlannerModule[]) =>
    modules.filter(eligible).flatMap((module) =>
      module.items.filter((i) => statusOf(i.id) !== 'done' && !assigned.has(i.id)).map((item) => ({ item, module })),
    )
  // fila no estado atual, sem simular nada: base das limitações
  const initialSequence = pendingOf(ordered)
  const blockedModules = ordered.filter((m) => !eligible(m) && m.items.some((i) => statusOf(i.id) !== 'done'))

  const postponedUntil = (id: string) => input.postponed[id]
  const available = (id: string, date: string) => !assigned.has(id) && !(postponedUntil(id) && postponedUntil(id) > date)

  const dueReviews = input.reviews
    .filter((r) => itemIndex.has(r.itemId))
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.itemId.localeCompare(b.itemId))
  const reviewed = new Set<string>()
  // revisão respondida hoje já saiu da fila (a próxima ficou para depois), mas o tempo dela
  // conta na sessão de hoje: responder não abre espaço para tarefa nova
  const reviewedToday = input.reviews.filter((r) => r.reviewedOn === today && itemIndex.has(r.itemId))

  const task = (item: PlannerItem, module: PlannerModule, source: TaskSource, done = false): PlannedTask => {
    const { minutes, estimated } =
      source === 'review' ? { minutes: prefs.reviewMinutes, estimated: true } : minutesOf(item, prefs)
    return { itemId: item.id, moduleId: module.id, moduleCode: module.code, title: item.title, type: item.type, minutes, estimated, source, done }
  }

  const sessions: MathSession[] = []
  for (const { date, kind } of chosen) {
    const budget = prefs.minutesPerSession
    let used = 0
    const doneTasks: PlannedTask[] = []
    if (date === today) {
      for (const item of doneToday) {
        const t = task(item, itemIndex.get(item.id)!.module, 'sequence', true)
        doneTasks.push(t)
        used += t.minutes
      }
    }
    const fits = (minutes: number) => used + minutes <= budget + prefs.toleranceMinutes

    const reviews: PlannedTask[] = []
    let reviewUsed = 0
    if (date === today) {
      for (const review of reviewedToday) {
        const { item, module } = itemIndex.get(review.itemId)!
        reviews.push(task(item, module, 'review', true))
        reviewed.add(review.itemId)
        reviewUsed += prefs.reviewMinutes
        used += prefs.reviewMinutes
      }
    }
    for (const review of dueReviews) {
      // revisão de algo ainda não concluído não faz sentido: a atividade entra pela trilha
      if (review.dueOn > date || reviewed.has(review.itemId) || statusOf(review.itemId) !== 'done') continue
      if (reviewUsed + prefs.reviewMinutes > prefs.maxReviewMinutes || !fits(prefs.reviewMinutes)) break
      const { item, module } = itemIndex.get(review.itemId)!
      reviews.push(task(item, module, 'review'))
      reviewed.add(review.itemId)
      assigned.add(review.itemId)
      reviewUsed += prefs.reviewMinutes
      used += prefs.reviewMinutes
    }

    const prioritized: PlannedTask[] = []
    let priorityUsed = 0
    for (const { item, module } of pendingOf(ordered.filter(isPriority))) {
      if (!available(item.id, date)) continue
      const { minutes } = minutesOf(item, prefs)
      if (priorityUsed + minutes > prefs.priorityMinutes || !fits(minutes)) break
      prioritized.push(task(item, module, 'priority'))
      assigned.add(item.id)
      priorityUsed += minutes
      used += minutes
    }

    const sequenced: PlannedTask[] = []
    for (const { item, module } of pendingOf(ordered)) {
      if (!available(item.id, date)) continue
      const { minutes } = minutesOf(item, prefs)
      const empty = !reviews.length && !prioritized.length && !sequenced.length && !doneTasks.length
      // atividade maior que a sessão inteira entra sozinha, sem ser cortada
      if (!fits(minutes) && !empty) break
      sequenced.push(task(item, module, 'sequence'))
      assigned.add(item.id)
      used += minutes
      if (empty && used > budget) break
    }

    const tasks = [...doneTasks, ...reviews, ...sequenced, ...prioritized]
    for (const t of [...sequenced, ...prioritized]) plannedBefore.add(t.itemId)
    if (!tasks.length) continue // sem tarefa real, não há sessão
    sessions.push({ date, kind, tasks, plannedMinutes: tasks.reduce((sum, t) => sum + t.minutes, 0), budgetMinutes: budget })
  }

  if (!sessions.length && chosen.length && (initialSequence.length || dueReviews.length)) {
    limitations.push({ code: 'nothing-eligible', message: 'Nada a planejar nesta semana: o que falta está adiado para depois.' })
  }
  if (!initialSequence.length && !dueReviews.length) {
    limitations.push({
      code: blockedModules.length ? 'blocked-by-prerequisites' : 'nothing-eligible',
      message: blockedModules.length
        ? `Nada liberado agora: ${blockedModules.map((m) => m.code).slice(0, 3).join(', ')} esperam pré-requisitos.`
        : 'Nenhuma atividade de matemática pendente no catálogo.',
    })
  }
  if (sessions.some((s) => s.tasks.some((t) => t.estimated && !t.done))) {
    notes.push({ code: 'estimates', message: 'Tempos são estimativas nominais, não a duração real das aulas.' })
  }

  return { today, weekStart, weekEnd, sessions, schoolBlocks, doneDays, limitations, notes }
}
