import { addDaysToKey, daysBetween } from '../lib/dateKey'
import { listPt } from '../lib/text'
import type { BlockedDay, PlanNote, PlannerExam, PlannerPreferences, SchoolBlock } from './types'

/*
 * Escola em primeiro lugar — regras de bloqueio, não preferências.
 *
 *  • Véspera de QUALQUER prova: nenhuma matemática nova. O dia vai para a
 *    preparação de TODAS as provas do dia seguinte (uma para cada, pelo tempo
 *    da dificuldade), dentro da disponibilidade do dia.
 *  • Dia da prova: nenhuma matemática nova — mesmo depois de marcar a prova
 *    como realizada (ela só deixa de pedir preparação).
 *  • Dias comuns: 30 min (configurável) para a próxima avaliação que estiver
 *    dentro da janela de preparação. Com várias provas perto, vai para a que tem
 *    mais preparação faltando por dia que resta: isso junta urgência, dificuldade
 *    (cada dificuldade pede um número de preparações) e distribuição entre
 *    matérias (o que já foi feito conta).
 *  • Preparação concluída não se repete: o dia em que você já fez a sua fica com
 *    ela, sem outra automática.
 *  • Tempo que não dá: o plano diz, em vez de esconder ou acumular.
 * Só o nome da matéria aparece ("Estudar Química"): o Atlas não inventa conteúdo.
 */

const fmtDay = (key: string) => {
  const [, m, d] = key.split('-')
  return `${d}/${m}`
}


const DIFFICULTY_ORDER = { dificil: 0, normal: 1, leve: 2 } as const

/** Bloco menor que isto não ajuda a estudar; abaixo dele, o aviso de pouco tempo basta. */
const MIN_BLOCK_MINUTES = 15

const sum = (values: number[]) => values.reduce((total, m) => total + m, 0)

/**
 * Minutos de cada preparação da véspera (a mais difícil primeiro) dentro da
 * disponibilidade do dia. Sem tempo para todas, cada uma encolhe na proporção,
 * sem ficar abaixo de MIN_BLOCK_MINUTES; se nem assim cabem, as últimas (as mais
 * leves) ficam de fora e o tempo vai para as outras — a soma nunca passa do dia.
 */
export function fitEve(wanted: number[], available: number): number[] {
  for (let n = wanted.length; n > 0; n--) {
    const some = wanted.slice(0, n)
    if (sum(some) <= available) return some
    const scale = available / sum(some)
    const minutes = some.map((m) => Math.max(MIN_BLOCK_MINUTES, Math.floor((m * scale) / 5) * 5))
    // o mínimo por bloco pode passar do dia: tira dos maiores, de 5 em 5
    while (sum(minutes) > available) {
      const largest = minutes.indexOf(Math.max(...minutes))
      if (minutes[largest] <= MIN_BLOCK_MINUTES) break
      minutes[largest] = Math.max(MIN_BLOCK_MINUTES, minutes[largest] - 5)
    }
    if (sum(minutes) <= available) return minutes
  }
  return []
}

export interface SchoolPlan {
  /** preparações de `from` até `to`, em ordem de data */
  blocks: SchoolBlock[]
  /** dias de `from` até `to` sem matemática nova */
  blockedDays: BlockedDay[]
  /** minutos escolares de cada dia (para a disponibilidade geral) */
  minutesByDay: Map<string, number>
  limitations: PlanNote[]
  notes: PlanNote[]
}

export function planSchool(args: {
  /** primeiro dia planejado (hoje, ou a segunda da semana seguinte na prévia) */
  from: string
  to: string
  exams: PlannerExam[]
  unavailable: Set<string>
  done: Array<{ date: string; examId: string }>
  /** preparações diárias já planejadas antes de `from` e ainda não feitas */
  scheduledBlocks?: Record<string, number>
  prefs: PlannerPreferences
}): SchoolPlan {
  const { from, to, unavailable, prefs } = args
  const ahead = args.exams
    .filter((e) => e.date >= from)
    .sort((a, b) => a.date.localeCompare(b.date) || a.subject.localeCompare(b.subject) || a.id.localeCompare(b.id))
  // prova realizada não pede preparação, mas o dia dela continua sendo dia de prova
  const open = ahead.filter((e) => !e.done)
  const byId = new Map(args.exams.map((e) => [e.id, e]))

  // o que já foi feito: por dia, e por prova (antes de `from`) para a distribuição
  const doneOn = new Map<string, string[]>()
  const prepCount = new Map<string, number>()
  for (const { date, examId } of args.done) {
    if (date >= from) doneOn.set(date, [...(doneOn.get(date) ?? []), examId])
    else prepCount.set(examId, (prepCount.get(examId) ?? 0) + 1)
  }
  for (const [examId, n] of Object.entries(args.scheduledBlocks ?? {})) prepCount.set(examId, (prepCount.get(examId) ?? 0) + n)

  const blocks: SchoolBlock[] = []
  const blockedDays: BlockedDay[] = []
  const minutesByDay = new Map<string, number>()
  const limitations: PlanNote[] = []
  const notes: PlanNote[] = []

  const block = (exam: PlannerExam, date: string, kind: SchoolBlock['kind'], minutes: number, done: boolean): SchoolBlock => ({
    id: `${exam.id}@${date}`,
    date,
    examId: exam.id,
    subject: exam.subject,
    examDate: exam.date,
    difficulty: exam.difficulty,
    kind,
    minutes,
    label: `Estudar ${exam.subject}`,
    done,
  })
  const place = (b: SchoolBlock) => {
    blocks.push(b)
    minutesByDay.set(b.date, (minutesByDay.get(b.date) ?? 0) + b.minutes)
    if (b.kind === 'daily') prepCount.set(b.examId, (prepCount.get(b.examId) ?? 0) + 1)
  }

  for (let day = from; day <= to; day = addDaysToKey(day, 1)) {
    const tomorrow = addDaysToKey(day, 1)
    const examsToday = ahead.filter((e) => e.date === day)
    const examsTomorrow = open.filter((e) => e.date === tomorrow)
    const doneToday = doneOn.get(day) ?? []

    if (examsTomorrow.length) blockedDays.push({ date: day, kind: 'eve', subjects: examsTomorrow.map((e) => e.subject) })
    else if (examsToday.length) blockedDays.push({ date: day, kind: 'exam', subjects: examsToday.map((e) => e.subject) })
    if (examsToday.length && day === from) {
      notes.push({ code: 'exam-today', message: `Prova de ${listPt(examsToday.map((e) => e.subject))} hoje.` })
    }

    if (unavailable.has(day)) {
      if (examsTomorrow.length) {
        limitations.push({
          code: 'eve-unavailable',
          message: `Véspera de ${listPt(examsTomorrow.map((e) => e.subject))} (${fmtDay(tomorrow)}) marcada como indisponível: sem preparação nesse dia.`,
        })
      }
      continue
    }

    if (examsTomorrow.length) {
      // véspera: uma preparação para cada prova de amanhã, a mais difícil primeiro
      const eve = [...examsTomorrow].sort(
        (a, b) => DIFFICULTY_ORDER[a.difficulty] - DIFFICULTY_ORDER[b.difficulty] || a.subject.localeCompare(b.subject),
      )
      const wanted = eve.map((e) => prefs.eveMinutesByDifficulty[e.difficulty])
      const total = sum(wanted)
      // preparação de outra prova já feita hoje fica como feita e ocupa o seu tempo no dia
      const doneOther = doneToday.map((id) => byId.get(id)).filter((e): e is PlannerExam => !!e && !examsTomorrow.includes(e))
      const usedToday = doneOther.length * prefs.schoolDailyMinutes
      const available = Math.max(0, prefs.dailyMinutes - usedToday)
      const minutes = fitEve(wanted, available)
      if (total > available) {
        const left = eve.slice(minutes.length).map((e) => e.subject)
        const what = eve.length === 1 ? `Véspera de ${eve[0].subject}` : `Véspera de ${eve.length} provas`
        limitations.push({
          code: 'school-tight',
          message: `${what} (${fmtDay(tomorrow)}): ${total} min de preparação pedidos, ${available} min disponíveis${
            usedToday ? ` (${usedToday} min do dia já foram para outra matéria)` : ''
          }. ${left.length ? `Sem tempo para ${listPt(left)} nesse dia.` : 'Cada matéria ficou com menos tempo.'}`,
        })
      }
      minutes.forEach((m, i) => place(block(eve[i], day, 'eve', m, doneToday.includes(eve[i].id))))
      for (const exam of doneOther) place(block(exam, day, 'daily', prefs.schoolDailyMinutes, true))
      continue
    }

    if (prefs.schoolDailyMinutes <= 0) continue

    // já fez a preparação de hoje: ela fica, sem outra automática
    if (doneToday.length) {
      for (const examId of doneToday) {
        const exam = byId.get(examId)
        if (exam) place(block(exam, day, 'daily', prefs.schoolDailyMinutes, true))
      }
      continue
    }

    // dia comum: provas depois de amanhã, dentro da janela
    const candidates = open.filter((e) => e.date > tomorrow && daysBetween(day, e.date) <= prefs.schoolWindowDays)
    if (!candidates.length) continue
    const pressure = (e: PlannerExam) => {
      const missing = prefs.prepTargetByDifficulty[e.difficulty] - (prepCount.get(e.id) ?? 0)
      // dias comuns que restam até a véspera, contando hoje
      return missing / Math.max(1, daysBetween(day, e.date) - 1)
    }
    const [pick] = [...candidates].sort(
      (a, b) => pressure(b) - pressure(a) || a.date.localeCompare(b.date) || a.subject.localeCompare(b.subject) || a.id.localeCompare(b.id),
    )
    place(block(pick, day, 'daily', prefs.schoolDailyMinutes, false))
  }

  // prova cuja véspera está no plano: as preparações diárias couberam?
  for (const exam of open) {
    const eve = addDaysToKey(exam.date, -1)
    if (eve < from || eve > to || daysBetween(from, exam.date) <= 1) continue
    const target = prefs.prepTargetByDifficulty[exam.difficulty]
    const got = prepCount.get(exam.id) ?? 0
    if (got < target) {
      notes.push({
        code: 'prep-short',
        message: `${exam.subject} (${fmtDay(exam.date)}): ${got} de ${target} preparações diárias cabem antes da véspera.`,
      })
    }
  }

  return { blocks, blockedDays, minutesByDay, limitations, notes }
}
