import { addDaysToKey, weekStartOf, weekdayOfKey } from '../lib/dateKey'
import { listPt } from '../lib/text'
import { planSchool } from './school'
import {
  DEFAULT_PREFERENCES,
  type DoneDay,
  type MathSession,
  type PlanNote,
  type PlannedTask,
  type PlannerActivity,
  type PlannerInput,
  type PlannerPreferences,
  type SkillBlock,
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
 * Escola primeiro (ver school.ts): véspera de qualquer prova e dia de prova não
 * recebem matemática nova; a preparação escolar diária entra antes e a sessão
 * de matemática usa o que sobra da disponibilidade do dia.
 *
 * A sessão é COMPOSTA a partir da fila do roadmap, não preenchida:
 *   1. o que você já concluiu hoje (terminar rápido não traz tarefa nova);
 *   2. revisões vencidas, até maxReviewMinutes;
 *   3. até 2 habilidades, cada uma no seu passo:
 *        aprender   → um trecho de teoria (até ~45 min) e a Fixação desse trecho
 *        fixar      → Exercícios de Fixação (nível 1)
 *        consolidar → uma lista de Embasamento (nível 2)
 *        desafiar   → 1 ou 2 problemas olímpicos acessíveis (nível 3)
 *      no máximo um bloco de teoria nova por sessão; a segunda habilidade é
 *      prática.
 * Sem atividade adequada, a sessão fica menor e o plano diz por quê: o motor
 * não completa o tempo com as próximas aulas pendentes.
 */

const WEEK = 7
/** abaixo disto, não vale abrir mais uma habilidade na sessão */
const MIN_BLOCK_MINUTES = 15
/** sessão obrigatória abaixo desta fração do orçamento ganha um aviso */
const SHORT_SESSION = 0.6

const fmtDay = (key: string) => {
  const [, m, d] = key.split('-')
  return `${d}/${m}`
}

function minutesOf(item: PlannerActivity, prefs: PlannerPreferences): { minutes: number; estimated: boolean } {
  if (item.confirmedMinutes) return { minutes: item.confirmedMinutes, estimated: false }
  const fallback = item.kind === 'desafio' ? prefs.challengeMinutes : prefs.fallbackItemMinutes
  return { minutes: item.estimatedMinutes ?? fallback, estimated: true }
}

const isTheory = (a: { kind: PlannerActivity['kind'] }) => a.kind === 'aula' || a.kind === 'exemplo' || a.kind === 'resumo'

export function generateWeeklyPlan(input: PlannerInput): WeeklyPlan {
  const prefs: PlannerPreferences = { ...DEFAULT_PREFERENCES, ...input.preferences }
  const { today } = input
  const weekStart = weekStartOf(today)
  const weekEnd = addDaysToKey(weekStart, WEEK - 1)
  const week = Array.from({ length: WEEK }, (_, i) => addDaysToKey(weekStart, i))
  const unavailable = new Set(input.unavailable)
  const limitations: PlanNote[] = []
  const notes: PlanNote[] = []

  const known = new Map(input.activities.map((a, position) => [a.id, { activity: a, position }]))
  const statusOf = (id: string) => input.progress[id]?.status ?? 'pending'
  const minutes = (a: PlannerActivity) => minutesOf(a, prefs).minutes

  // ── Escola primeiro: preparação diária, vésperas e dias de prova ────────
  const school = planSchool({
    from: today,
    to: weekEnd,
    exams: input.exams,
    unavailable,
    done: input.schoolDone ?? [],
    scheduledBlocks: input.scheduledBlocks,
    prefs,
  })
  limitations.push(...school.limitations)
  notes.push(...school.notes)
  const blocked = new Set(school.blockedDays.map((d) => d.date))
  const schoolMinutes = (day: string) => school.minutesByDay.get(day) ?? 0
  /** disponibilidade geral do dia que sobra depois da escola: teto rígido */
  const dayRoom = (day: string) => prefs.dailyMinutes - schoolMinutes(day)
  /** tempo de matemática que cabe no dia, depois da escola */
  const mathRoom = (day: string) => Math.min(prefs.minutesPerSession, dayRoom(day))

  // ── O que já foi feito nesta semana ──────────────────────────────────────
  const doneMap = new Map<string, DoneDay>()
  const doneToday: PlannerActivity[] = []
  for (const [id, entry] of Object.entries(input.progress)) {
    const activity = known.get(id)?.activity
    if (!activity || entry.status !== 'done' || !entry.completedOn) continue
    if (entry.completedOn < weekStart || entry.completedOn > today) continue
    const day = doneMap.get(entry.completedOn) ?? { date: entry.completedOn, items: 0, minutes: 0 }
    day.items += 1
    day.minutes += minutes(activity)
    doneMap.set(entry.completedOn, day)
    if (entry.completedOn === today) doneToday.push(activity)
  }
  doneToday.sort((a, b) => known.get(a.id)!.position - known.get(b.id)!.position)
  const doneDays = [...doneMap.values()].filter((d) => d.date < today).sort((a, b) => a.date.localeCompare(b.date))
  const startedToday = doneToday.length > 0

  // ── Dias das sessões ─────────────────────────────────────────────────────
  // véspera e dia de prova estão fora: é bloqueio, não preferência
  const preferred = (day: string) => prefs.preferredWeekdays.includes(weekdayOfKey(day))
  const rank = (a: string, b: string) => Number(!preferred(a)) - Number(!preferred(b)) || a.localeCompare(b)

  const free = week.filter((day) => day >= today && !unavailable.has(day))
  const candidates = free.filter((day) => !blocked.has(day) && mathRoom(day) >= prefs.minSessionMinutes)
  const required = Math.max(0, prefs.sessionsPerWeek - doneDays.length)
  const chosen: Array<{ date: string; kind: MathSession['kind'] }> = []
  // a sessão de hoje já começou: ela conta, onde quer que caia (num dia bloqueado, sem nada novo)
  if (startedToday) chosen.push({ date: today, kind: required > 0 && !blocked.has(today) ? 'required' : 'optional' })
  // num dia bloqueado ela não se chama obrigatória, mas o que foi feito conta na meta da semana
  const frozenToday = startedToday && required > 0 && blocked.has(today) ? 1 : 0
  const requiredCount = () => chosen.filter((c) => c.kind === 'required').length + frozenToday
  const pool = candidates.filter((day) => !chosen.some((c) => c.date === day)).sort(rank)
  while (requiredCount() < required && pool.length) {
    chosen.push({ date: pool.shift()!, kind: 'required' })
  }

  const weekExams = input.exams.filter((e) => !e.done && e.date >= today && e.date <= addDaysToKey(weekEnd, 1))
  const heavyWeek = weekExams.some((e) => e.difficulty === 'dificil') || weekExams.length >= 2
  // a opcional também pode cair fora de quarta a sábado; a ordem já prefere esses dias
  if (prefs.optionalSessions > 0 && pool.length) {
    if (heavyWeek) {
      notes.push({ code: 'optional-suspended', message: 'Sessão opcional suspensa: semana com prova difícil ou várias provas.' })
    } else {
      // a sessão congelada de hoje conta na meta, não como a opcional
      const already = chosen.filter((c) => c.kind === 'optional').length - frozenToday
      for (const day of pool.slice(0, Math.max(0, prefs.optionalSessions - already))) chosen.push({ date: day, kind: 'optional' })
    }
  }

  const gotRequired = requiredCount()
  const blockedFree = free.filter((day) => blocked.has(day))
  if (blocked.has(today) && !startedToday) {
    const day = school.blockedDays.find((d) => d.date === today)!
    notes.push({
      code: 'blocked-today',
      message:
        day.kind === 'eve'
          ? `Véspera de prova (${listPt(day.subjects)}): hoje não entra matemática obrigatória.`
          : `Dia de prova (${listPt(day.subjects)}): hoje não entra matemática obrigatória.`,
    })
  }
  if (!free.length && !startedToday) {
    limitations.push({ code: 'no-days', message: 'Nenhum dia livre para matemática no resto desta semana.' })
  } else if (gotRequired < required) {
    // faltou dia por causa de prova: meta menor nesta semana, sem dívida
    if (free.length - blockedFree.length < required && blockedFree.length > 0 && free.length >= required) {
      notes.push({
        code: 'goal-reduced',
        message: `Semana de provas: ${gotRequired} de ${required} sessões de matemática. O treino continua na semana que vem, sem dívida.`,
      })
    } else {
      limitations.push({
        code: 'not-enough-days',
        message: `Só ${gotRequired} de ${required} sessões cabem nos dias livres desta semana. O que faltar não vira dívida.`,
      })
    }
  } else if (required === 0 && !startedToday) {
    notes.push({ code: 'goal-met', message: `Meta de ${prefs.sessionsPerWeek} sessões desta semana já cumprida.` })
  }
  chosen.sort((a, b) => a.date.localeCompare(b.date))

  // ── Matemática: blocos do roadmap ────────────────────────────────────────
  // O que foi planejado numa sessão anterior conta como feito para as seguintes
  // (inclusive para liberar habilidades que dependem dela). Se não for feito,
  // o próximo cálculo ajusta.
  const assigned = new Set<string>()
  const exhausted = new Set<string>()
  /** atividade que não coube em nenhum dia escolhido, nem sozinha */
  const tooLong = new Map<string, { title: string; minutes: number }>()
  const blocks = input.queue.map((block) => ({ block, pending: block.activities.filter((a) => statusOf(a.id) !== 'done') }))
  const open = (pending: PlannerActivity[], date: string) =>
    pending.filter((a) => !assigned.has(a.id) && !(input.postponed[a.id] && input.postponed[a.id] > date))

  /** Quanto de uma habilidade já entrou hoje (o que foi concluído conta nos limites dela). */
  interface Spent {
    theory: number
    follow: number
    practice: number
    challenges: number
    /** trechos cuja teoria foi estudada hoje: a Fixação deles pode vir em seguida */
    units: number[]
  }
  const noSpent: Spent = { theory: 0, follow: 0, practice: 0, challenges: 0, units: [] }

  /**
   * O que uma habilidade põe nesta sessão, pelo passo em que ela está.
   * `alone`: numa sessão ainda vazia, até quantos minutos uma atividade (ou um
   * trecho de teoria) maior que o espaço pode entrar sozinha — o que sobra do
   * dia depois da escola; 0 quando a sessão já tem algo.
   */
  const pick = (block: SkillBlock, available: PlannerActivity[], room: number, alone: number, spent: Spent): PlannerActivity[] => {
    const out: PlannerActivity[] = []
    let used = 0
    const fitsRoom = (m: number) => used + m <= room + prefs.toleranceMinutes
    /** maior que o espaço: só sozinha, sem ser cortada, e sem passar do dia */
    const fitsAlone = (first: PlannerActivity, m: number) => {
      if (alone <= 0) return false
      if (m <= alone + prefs.toleranceMinutes) return true
      tooLong.set(first.id, { title: first.title, minutes: m })
      return false
    }
    const underCap = (already: number, m: number, cap: number) => already + m <= cap + prefs.toleranceMinutes

    // teoria vista em outro dia: o que sobra do bloco é prática (hoje, a Fixação segue o trecho estudado)
    if (block.step === 'aprender' && (available.some(isTheory) || spent.theory > 0)) {
      // teoria por trecho, e logo depois a Fixação do mesmo trecho
      const theory = available.filter(isTheory)
      const units = [...new Set(theory.map((a) => a.unit ?? 0))]
      const taken = new Set<number>()
      let theoryUsed = spent.theory
      for (const unit of units) {
        const items = theory.filter((a) => (a.unit ?? 0) === unit)
        const m = items.reduce((sum, a) => sum + minutes(a), 0)
        if (!taken.size && !spent.theory) {
          // trecho maior que o espaço só entra sozinho numa sessão vazia, sem ser cortado
          if (!fitsRoom(m) && !fitsAlone(items[0], m)) return []
        } else if (!fitsRoom(m) || !underCap(theoryUsed, m, prefs.theoryMinutes)) break
        out.push(...items)
        used += m
        theoryUsed += m
        taken.add(unit)
        if (theoryUsed >= prefs.theoryMinutes) break
      }
      // a Fixação dos trechos de hoje (inclusive os já estudados hoje)
      let follow = spent.follow
      for (const a of available.filter((x) => x.kind === 'fixacao' && (taken.has(x.unit ?? -1) || spent.units.includes(x.unit ?? -1)))) {
        const m = minutes(a)
        if (!fitsRoom(m) || !underCap(follow, m, prefs.followUpMinutes)) break
        out.push(a)
        used += m
        follow += m
      }
      return out
    }

    if (block.step === 'desafiar' && !block.substitute) {
      for (const a of available) {
        if (spent.challenges + out.length >= prefs.challengesPerSession || !fitsRoom(minutes(a))) break
        out.push(a)
        used += minutes(a)
      }
      return out
    }

    // Fixação, Embasamento, ou prática do curso no lugar de desafios
    let practice = spent.practice
    for (const a of available) {
      const m = minutes(a)
      if (!out.length && !practice) {
        if (!fitsRoom(m) && !fitsAlone(a, m)) break
      } else if (!fitsRoom(m) || !underCap(practice, m, prefs.practiceMinutes)) break
      out.push(a)
      used += m
      practice += m
      // uma lista de Embasamento por vez
      if (a.kind === 'embasamento' || practice >= prefs.practiceMinutes) break
    }
    return out
  }

  const task = (activity: PlannerActivity, block: SkillBlock | undefined, source: PlannedTask['source'], done = false): PlannedTask => {
    const { minutes: m, estimated } = source === 'review' ? { minutes: prefs.reviewMinutes, estimated: true } : minutesOf(activity, prefs)
    return {
      itemId: activity.id,
      title: activity.title,
      kind: activity.kind,
      ...(activity.practiceLevel && { practiceLevel: activity.practiceLevel }),
      ...(activity.moduleId && { moduleId: activity.moduleId, moduleCode: activity.moduleCode }),
      ...(activity.url && { url: activity.url }),
      minutes: m,
      estimated,
      source,
      ...(block
        ? {
            skillId: block.skillId,
            skillName: block.skillName,
            step: block.step,
            reason: block.reason,
            olympic: block.olympic,
            ...(block.substitute && { substitute: true }),
          }
        : activity.skillId
          ? { skillId: activity.skillId }
          : {}),
      done,
    }
  }
  const blockOf = (activityId: string) => input.queue.find((b) => b.activities.some((a) => a.id === activityId))

  const dueReviews = input.reviews
    .filter((r) => known.has(r.itemId))
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.itemId.localeCompare(b.itemId))
  const reviewed = new Set<string>()
  // revisão respondida hoje já saiu da fila (a próxima ficou para depois), mas o tempo dela
  // conta na sessão de hoje: responder não abre espaço para tarefa nova
  const reviewedToday = input.reviews.filter((r) => r.reviewedOn === today && known.has(r.itemId))

  const sessions: MathSession[] = []
  let short = false
  for (const { date, kind } of chosen) {
    const budget = Math.max(0, mathRoom(date))
    // dia bloqueado em que você já estudou: fica o que foi feito, nada novo
    const frozen = blocked.has(date)
    if (budget < prefs.minutesPerSession && !frozen) {
      notes.push({
        code: 'session-reduced',
        message: `Sessão de ${fmtDay(date)} com ${budget} min: ${schoolMinutes(date)} min do dia vão para a escola.`,
      })
    }
    let used = 0
    const doneTasks: PlannedTask[] = []
    if (date === today) {
      for (const activity of doneToday) {
        const t = task(activity, blockOf(activity.id), 'skill', true)
        doneTasks.push(t)
        used += t.minutes
      }
    }
    const fits = (m: number) => !frozen && used + m <= budget + prefs.toleranceMinutes

    const reviews: PlannedTask[] = []
    let reviewUsed = 0
    if (date === today) {
      for (const review of reviewedToday) {
        reviews.push(task(known.get(review.itemId)!.activity, undefined, 'review', true))
        reviewed.add(review.itemId)
        reviewUsed += prefs.reviewMinutes
        used += prefs.reviewMinutes
      }
    }
    for (const review of dueReviews) {
      // revisão de algo ainda não concluído não faz sentido: a atividade entra pelo caminho
      if (review.dueOn > date || reviewed.has(review.itemId) || statusOf(review.itemId) !== 'done') continue
      if (reviewUsed + prefs.reviewMinutes > prefs.maxReviewMinutes || !fits(prefs.reviewMinutes)) break
      reviews.push(task(known.get(review.itemId)!.activity, undefined, 'review'))
      reviewed.add(review.itemId)
      assigned.add(review.itemId)
      reviewUsed += prefs.reviewMinutes
      used += prefs.reviewMinutes
    }

    const skillTasks: PlannedTask[] = []
    // o que você já concluiu hoje conta: habilidades presentes, teoria e limites de cada uma
    const spentBy = new Map<string, Spent>()
    for (const t of doneTasks) {
      if (!t.skillId) continue
      const spent = { ...(spentBy.get(t.skillId) ?? noSpent) }
      const unit = known.get(t.itemId)?.activity.unit
      if (t.kind === 'desafio') spent.challenges += 1
      else if (t.step === 'aprender' && isTheory(t)) {
        spent.theory += t.minutes
        if (unit !== undefined) spent.units = [...spent.units, unit]
      } else if (t.step === 'aprender') spent.follow += t.minutes
      else spent.practice += t.minutes
      spentBy.set(t.skillId, spent)
    }
    const here = new Set(spentBy.keys())
    const picked = new Set<string>()
    let theoryHere = doneTasks.some((t) => t.step === 'aprender')
    const exhaustedBefore = new Set(exhausted)
    for (const entry of frozen ? [] : blocks) {
      const { block } = entry
      const continuing = here.has(block.skillId) && !picked.has(block.skillId)
      if (!continuing && here.size >= prefs.maxSkillsPerSession) continue
      if (picked.has(block.skillId) || exhausted.has(block.skillId)) continue
      // pré-requisito só vale se o bloco dele foi todo planejado numa sessão anterior
      if (!block.requires.every((id) => exhaustedBefore.has(id))) continue
      if (block.step === 'aprender' && theoryHere && !continuing) continue
      const room = budget - used
      if (room < MIN_BLOCK_MINUTES && (here.size || skillTasks.length)) break
      const empty = !doneTasks.length && !reviews.length && !skillTasks.length
      const alone = empty ? Math.max(0, dayRoom(date)) : 0
      const chosenNow = pick(block, open(entry.pending, date), room, alone, spentBy.get(block.skillId) ?? noSpent)
      if (!chosenNow.length) continue
      for (const a of chosenNow) {
        const t = task(a, block, 'skill')
        skillTasks.push(t)
        assigned.add(a.id)
        used += t.minutes
      }
      here.add(block.skillId)
      picked.add(block.skillId)
      if (block.step === 'aprender') theoryHere = true
      if (entry.pending.every((a) => assigned.has(a.id))) exhausted.add(block.skillId)
    }

    const tasks = [...doneTasks, ...reviews, ...skillTasks]
    if (!tasks.length) continue // sem tarefa real, não há sessão
    const plannedMinutes = tasks.reduce((sum, t) => sum + t.minutes, 0)
    if (kind === 'required' && !frozen && plannedMinutes < budget * SHORT_SESSION) short = true
    sessions.push({ date, kind, tasks, plannedMinutes, budgetMinutes: budget })
  }

  // ── O que o plano não consegue fazer, dito como é ────────────────────────
  const gaps = input.gaps ?? []
  const noChallenges = gaps.filter((g) => g.kind === 'no-challenges')
  if (noChallenges.length) {
    const substituted = input.queue.some((b) => b.substitute)
    limitations.push({
      code: 'no-challenges',
      message: `Sem desafio olímpico cadastrado para ${listPt(noChallenges.map((g) => g.skillName))}. O Atlas não inventa problemas: cadastre no Banco olímpico.${
        substituted ? ' Enquanto isso, entra prática do curso, como você pediu.' : ''
      }`,
    })
  }
  const nothingPending = gaps.filter((g) => g.kind === 'nothing-pending')
  if (nothingPending.length) {
    notes.push({
      code: 'nothing-pending',
      message: `${listPt(nothingPending.map((g) => g.skillName))}: nada pendente no material do curso para o passo atual. Reveja pela Revisão ou ajuste a avaliação.`,
    })
  }
  const noMaterial = gaps.filter((g) => g.kind === 'no-material')
  if (noMaterial.length) {
    notes.push({
      code: 'no-material',
      message: `${listPt(noMaterial.map((g) => g.skillName))}: sem material no curso. O treino depende de desafios no Banco olímpico.`,
    })
  }
  const unmapped = input.unmapped ?? []
  if (unmapped.length) {
    notes.push({
      code: 'custom-unplanned',
      message: `${unmapped.length === 1 ? 'Seu módulo' : 'Seus módulos'} ${listPt(unmapped.map((m) => m.code))} não ${
        unmapped.length === 1 ? 'está ligado' : 'estão ligados'
      } a uma habilidade do Atlas: o plano não ${unmapped.length === 1 ? 'o agenda' : 'os agenda'}. Estude pela Trilha, em Materiais do curso.`,
    })
  }
  if (!sessions.length && chosen.length) {
    if (!blocks.some((b) => b.pending.length) && !dueReviews.length) {
      limitations.push({
        code: 'nothing-eligible',
        message: 'Nada a planejar no seu caminho agora: as habilidades dele estão prontas, dominadas ou sem atividade disponível.',
      })
    } else {
      limitations.push({ code: 'nothing-eligible', message: 'Nada a planejar nesta semana: o que falta está adiado para depois.' })
    }
  }
  if (short) {
    notes.push({
      code: 'session-short',
      message: 'Algumas sessões ficaram mais curtas: o Atlas não completa o tempo com aulas que não são o seu passo agora.',
    })
  }
  for (const [id, { title, minutes }] of tooLong) {
    if (assigned.has(id)) continue
    limitations.push({
      code: 'too-long',
      message: `${title} (${minutes} min) não cabe no tempo livre dos dias de matemática desta semana, depois da escola. Ajuste a duração ou a disponibilidade.`,
    })
  }
  if (sessions.some((s) => s.tasks.some((t) => t.estimated && !t.done))) {
    notes.push({ code: 'estimates', message: 'Tempos são estimativas nominais, não a duração real das aulas.' })
  }

  const schoolBlocks = school.blocks
  const blockedDays = school.blockedDays
  return { today, weekStart, weekEnd, sessions, schoolBlocks, blockedDays, doneDays, limitations, notes }
}
