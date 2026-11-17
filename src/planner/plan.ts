import { planSession, type Gap, type SessionPlan, type UnNeed } from '../curriculum/select'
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
 *
 * Com o seletor (`input.olympic`, plano D7 a D10), o passo 3 muda: os problemas vêm de
 * `planSession` e o curso só entra pelos blocos com motivo, na ordem de D7:
 *   problema em andamento → problemas da frente, até o tempo olímpico (um mínimo, não um
 *   teto) → Curso com motivo, no que resta → mais problemas, se ainda sobra tempo.
 * Sem motivo para o curso, ou com "só problemas hoje", a sessão inteira é de problemas. Os
 * dias continuam escolhidos do mesmo jeito: véspera e dia de prova bloqueiam, e a escola
 * vem antes. A sessão de hoje é calculada com o que estava feito até ontem, e o que você
 * fez hoje entra nela como feito: terminar rápido não traz tarefa nova.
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

/** quantas habilidades sem problema o aviso cita pelo nome */
const MAX_GAPS_NAMED = 3
const PROBLEM_PREFIX = 'ob:'
const problemIdOf = (activityId: string) => (activityId.startsWith(PROBLEM_PREFIX) ? activityId.slice(PROBLEM_PREFIX.length) : undefined)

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
  const blocks = input.queue.map((block) => ({ block, pending: block.activities.filter((a) => a.revisit || statusOf(a.id) !== 'done') }))
  const open = (pending: PlannerActivity[], date: string) =>
    pending.filter((a) => !assigned.has(a.id) && !(input.postponed[a.id] && input.postponed[a.id] > date))
  const olympic = input.olympic
  /** feita hoje: com o seletor, a sessão de hoje é planejada como se ainda estivesse pendente, e entra como feita */
  const doneOnToday = (id: string) => input.progress[id]?.status === 'done' && input.progress[id]?.completedOn === today
  /** problemas que já estão numa sessão deste plano (ou foram planejados antes dele): não se repetem */
  const plannedProblems = new Set<string>()
  if (olympic) {
    // "feito" sem dia é o que uma semana anterior do plano já reservou; o que tem dia foi tentado
    // ou pausado de verdade, e isso o seletor lê do histórico (um problema pausado continua)
    for (const [id, entry] of Object.entries(input.progress)) {
      const problemId = problemIdOf(id)
      if (problemId && entry.status === 'done' && !entry.completedOn) plannedProblems.add(problemId)
    }
  }
  const olympicGaps: Gap[] = []
  const sayGaps = (gaps: Gap[]) => {
    for (const gap of gaps) if (!olympicGaps.some((g) => g.skillId === gap.skillId && g.kind === gap.kind && g.band === gap.band)) olympicGaps.push(gap)
  }
  /** Curso com motivo que ficou de fora da primeira sessão do plano, e por quê */
  let leftOut: { date: string; why: 'so-problemas' | 'nao-coube'; titles: string[] } | undefined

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

  /**
   * A parte de matemática de uma sessão, com o seletor (D7): os problemas vêm de
   * `planSession`; do curso, só os blocos com motivo, com os mesmos limites de antes (um
   * trecho de teoria com a Fixação dele, uma lista por vez, até 2 habilidades).
   */
  const composeWithSelector = (date: string, room: number, empty: boolean): PlannedTask[] => {
    const o = olympic!
    const isToday = date === today
    const pendingOf = (entry: (typeof blocks)[number]) =>
      isToday ? entry.block.activities.filter((a) => a.revisit || statusOf(a.id) !== 'done' || doneOnToday(a.id)) : entry.pending

    // 1. o curso que pode entrar: bloco com motivo, na ordem da fila
    const candidates: Array<{ activity: PlannerActivity; entry: (typeof blocks)[number] }> = []
    const skillsHere = new Set<string>()
    const exhaustedBefore = new Set(exhausted)
    let theoryHere = false
    let unUsed = 0
    for (const entry of blocks) {
      const { block } = entry
      if (!block.unReason || skillsHere.has(block.skillId) || exhausted.has(block.skillId)) continue
      if (skillsHere.size >= prefs.maxSkillsPerSession) break
      if (!block.requires.every((id) => exhaustedBefore.has(id))) continue
      if (block.step === 'aprender' && theoryHere) continue
      const left = room - unUsed
      if (left < MIN_BLOCK_MINUTES && candidates.length) break
      const alone = empty && !candidates.length ? Math.max(0, dayRoom(date)) : 0
      const chosenNow = pick(block, open(pendingOf(entry), date), left, alone, noSpent)
      if (!chosenNow.length) continue
      for (const activity of chosenNow) {
        candidates.push({ activity, entry })
        unUsed += minutes(activity)
      }
      skillsHere.add(block.skillId)
      if (block.step === 'aprender') theoryHere = true
    }

    // 2. a sessão, na ordem de D7. O que foi feito hoje fora do plano consome o tempo dela
    const run = (sessionMinutes: number, olympicMinutes: number, list: typeof candidates, waiting: ReadonlySet<string>): SessionPlan => {
      const plan = planSession({
        ...o.selector,
        focus: o.focus,
        sessionMinutes,
        olympicMinutes,
        exclude: plannedProblems,
        un: list.map(({ activity, entry }): UnNeed => ({
          id: activity.id,
          skillId: entry.block.skillId,
          // dentro de um bloco de teoria, a Fixação do trecho é a Fixação sugerida
          reason: entry.block.unReason === 'teoria' && !isTheory(activity) ? 'fixacao' : entry.block.unReason!,
          // a aula de "faltou teoria" que não coube continua pedida: o problema da habilidade espera por ela
          minutes: waiting.has(activity.id) ? Infinity : minutes(activity),
        })),
        ...(isToday && o.onlyProblemsToday && { onlyProblems: true }),
        ...(isToday && o.nudge && { nudge: o.nudge }),
      })
      // O seletor admite um primeiro problema longo (para pausar depois). Aqui o tempo
      // disponível já descontou escola, revisões e tarefas feitas fora do plano: é teto.
      // Problemas podem continuar noutra sessão; materiais do curso entram inteiros.
      const items: SessionPlan['items'] = []
      let left = Math.max(0, sessionMinutes)
      for (const item of plan.items) {
        if (left <= 0 || (item.kind === 'un' && item.minutes > left)) break
        const minutes = Math.min(item.minutes, left)
        items.push({ ...item, minutes })
        left -= minutes
      }
      const keptUn = new Set(items.flatMap((item) => item.kind === 'un' ? [item.id] : []))
      const unLeftOut = [...plan.unLeftOut]
      for (const item of plan.items) {
        if (item.kind === 'un' && !keptUn.has(item.id)) unLeftOut.push({ id: item.id, why: 'nao-coube' })
      }
      const sum = (kind: 'problema' | 'un') => items.reduce((n, item) => n + (item.kind === kind ? item.minutes : 0), 0)
      return { ...plan, items, unLeftOut, plannedMinutes: sessionMinutes - left, problemMinutes: sum('problema'), unMinutes: sum('un') }
    }
    /** A Fixação só entra com a teoria do trecho dela; sem um trecho, os seguintes também esperam. */
    const settle = (sessionMinutes: number, olympicMinutes: number) => {
      let list = candidates
      const waiting = new Set<string>()
      /** tudo o que saiu por não caber, em qualquer passada */
      const dropped = new Set<string>()
      for (;;) {
        const plan = run(sessionMinutes, olympicMinutes, list, waiting)
        const out = new Set(plan.unLeftOut.filter((l) => l.why === 'nao-coube').map((l) => l.id))
        const cut = new Set<string>()
        for (const entry of new Set(list.map((c) => c.entry))) {
          if (entry.block.step !== 'aprender') continue
          const mine = list.filter((c) => c.entry === entry).map((c) => c.activity)
          const firstOut = mine.find((a) => isTheory(a) && out.has(a.id))
          if (!firstOut) continue
          const theory = mine.filter(isTheory)
          const from = theory.findIndex((a) => (a.unit ?? 0) === (firstOut.unit ?? 0))
          const kept = new Set(theory.slice(0, from).map((a) => a.unit ?? 0))
          for (const a of mine) if (isTheory(a) ? !kept.has(a.unit ?? 0) : !kept.has(a.unit ?? -1)) cut.add(a.id)
        }
        for (const id of [...out, ...cut]) dropped.add(id)
        // só saiu o que já não tinha cabido: o plano é este
        if ([...cut].every((id) => out.has(id))) return { plan, dropped }
        for (const c of list) if (cut.has(c.activity.id) && c.entry.block.unReason === 'faltou-teoria') waiting.add(c.activity.id)
        list = list.filter((c) => !cut.has(c.activity.id) || waiting.has(c.activity.id))
      }
    }

    const doneNow = isToday ? doneToday : []
    const idOf = (item: SessionPlan['items'][number]) => (item.kind === 'problema' ? `${PROBLEM_PREFIX}${item.problemId}` : item.id)
    const outside = (plan: SessionPlan) => {
      const ids = new Set(plan.items.map(idOf))
      return doneNow.filter((a) => !ids.has(a.id))
    }
    const target = Math.min(prefs.olympicMinutes, room)
    let settled = settle(room, target)
    let extra = outside(settled.plan)
    if (extra.length) {
      const spent = extra.reduce((sum, a) => sum + minutes(a), 0)
      const spentOnProblems = extra.filter((a) => a.kind === 'desafio').reduce((sum, a) => sum + minutes(a), 0)
      const rest = room - spent
      if (rest < MIN_BLOCK_MINUTES) {
        // o dia já foi tomado pelo que você fez por conta própria: nada novo entra
        for (const a of doneNow) {
          assigned.add(a.id)
          const problemId = problemIdOf(a.id)
          if (problemId) plannedProblems.add(problemId)
        }
        return doneNow.map((a) => task(a, blockOf(a.id), 'skill', true))
      }
      settled = settle(rest, Math.max(0, Math.min(target - spentOnProblems, rest)))
      extra = outside(settled.plan)
    }
    const { plan } = settled
    sayGaps(plan.gaps)

    // 3. as tarefas, na ordem da sessão
    const out: PlannedTask[] = extra.map((a) => task(a, blockOf(a.id), 'skill', true))
    const entryOf = new Map(candidates.map((c) => [c.activity.id, c.entry]))
    for (const item of plan.items) {
      const id = idOf(item)
      const activity = known.get(id)?.activity
      const done = isToday && doneOnToday(id)
      if (item.kind === 'un') {
        if (!activity) continue
        out.push({ ...task(activity, entryOf.get(id)?.block, 'skill', done), unReason: item.reason })
      } else {
        out.push({
          itemId: id,
          title: activity?.title ?? item.problemId,
          kind: 'desafio',
          practiceLevel: 3,
          ...(activity?.url && { url: activity.url }),
          minutes: item.minutes,
          estimated: true,
          source: 'skill',
          ...(item.skillId && { skillId: item.skillId }),
          problem: {
            problemId: item.problemId,
            role: item.role,
            ...(item.band && { band: item.band }),
            mode: item.mode,
            why: item.why,
            ...(item.offerHelp && { offerHelp: item.offerHelp }),
          },
          done,
        })
        plannedProblems.add(item.problemId)
      }
      assigned.add(id)
    }
    for (const a of extra) {
      assigned.add(a.id)
      const problemId = problemIdOf(a.id)
      if (problemId) plannedProblems.add(problemId)
    }
    for (const entry of new Set(candidates.map((c) => c.entry))) {
      if (entry.pending.every((a) => assigned.has(a.id))) exhausted.add(entry.block.skillId)
    }
    // o curso com motivo que ficou de fora da primeira sessão do plano é dito, não escondido
    if (!leftOut) {
      const title = (id: string) => known.get(id)?.activity.title ?? id
      const skipped = plan.unLeftOut.filter((l) => l.why === 'so-problemas').map((l) => title(l.id))
      // uma Fixação que só passou para a sessão seguinte não é notícia; uma aula que não coube, é
      const matters = (id: string) => {
        const activity = known.get(id)?.activity
        return (!!activity && isTheory(activity)) || entryOf.get(id)?.block.unReason === 'faltou-teoria'
      }
      const noRoom = [...settled.dropped].filter(matters).map(title)
      if (skipped.length) leftOut = { date, why: 'so-problemas', titles: skipped }
      else if (noRoom.length && plan.items.some((i) => i.kind === 'problema')) leftOut = { date, why: 'nao-coube', titles: noRoom }
      else leftOut = { date, why: 'nao-coube', titles: [] }
    }
    return out
  }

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
    // com o seletor, o que foi feito hoje entra pelo próprio plano da sessão (calculado até ontem)
    const viaSelector = !!olympic && !frozen
    if (date === today && !viaSelector) {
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
    if (viaSelector) {
      const composed = composeWithSelector(date, Math.max(0, budget - used), !reviews.length)
      skillTasks.push(...composed)
    }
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
    for (const entry of frozen || viaSelector ? [] : blocks) {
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
  // o seletor diz por que faltou problema (D8): nada entra no lugar
  const missing = olympicGaps.filter((g) => g.kind === 'falta-problema')
  if (missing.length) {
    // o motivo do seletor começa por "Habilidade em Faixa: "
    const subjects = missing.map((g) => g.message.split(': ')[0])
    const shown = subjects.length > MAX_GAPS_NAMED + 1 ? [...subjects.slice(0, MAX_GAPS_NAMED), `mais ${subjects.length - MAX_GAPS_NAMED} habilidades`] : subjects
    limitations.push({
      code: 'no-challenges',
      message: `Sem problema no banco para ${listPt(shown)}. O Atlas não inventa problemas nem põe outra coisa no lugar.`,
    })
  }
  for (const gap of olympicGaps) {
    if (gap.kind === 'falta-problema') continue
    notes.push({ code: gap.kind === 'sem-alternativa' ? 'nudge-unmet' : 'olympic-gap', message: gap.message })
  }
  if (leftOut?.titles.length) {
    const { titles, why, date } = leftOut
    const what = titles.length === 1 ? titles[0] : `${titles.length} atividades do curso`
    notes.push(
      why === 'so-problemas'
        ? { code: 'only-problems', message: `Só problemas hoje: ${what} ${titles.length === 1 ? 'fica' : 'ficam'} para a próxima sessão.` }
        : { code: 'un-left-out', message: `Sessão de ${fmtDay(date)}: ${what} não ${titles.length === 1 ? 'coube' : 'couberam'} depois do tempo olímpico. O curso não toma o tempo dos problemas.` },
    )
  }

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
