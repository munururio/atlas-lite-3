import type { Plans } from '../planner/plans'
import type { BlockedDay, MathSession, PlanNote, PlannedTask } from '../planner/types'

/**
 * O que Hoje põe no bloco "Agora", a partir do que o planejador já decidiu. Nada aqui escolhe tarefa:
 * só lê `Plans` (a sessão de hoje ou a próxima, os dias de prova e os motivos do motor).
 */
export type NextAction =
  | { kind: 'blocked'; blocked: BlockedDay; upcoming?: MathSession }
  | { kind: 'empty'; reasons: PlanNote[] }
  | {
      kind: 'session'
      session: MathSession
      isToday: boolean
      pending: PlannedTask[]
      done: PlannedTask[]
      /** a próxima tarefa; ausente quando a sessão de hoje já foi toda feita */
      first?: PlannedTask
      label: 'Começar' | 'Continuar' | 'Adiantar'
    }

/** Motivos que explicam, por si, uma semana sem sessão de matemática. */
const MAIN_REASONS: PlanNote['code'][] = ['no-days', 'nothing-eligible', 'not-enough-days']

export function nextAction(plans: Plans): NextAction {
  const session = plans.todaySession ?? plans.upcoming
  const isToday = !!plans.todaySession
  const blocked = plans.current.blockedDays.find((d) => d.date === plans.today)
  // véspera ou dia de prova: hoje a escola vem primeiro, sem matemática nova
  if (!isToday && blocked) return { kind: 'blocked', blocked, upcoming: plans.upcoming }
  if (!session) {
    // os motivos das duas semanas, sem repetir o mesmo texto
    const seen = new Set<string>()
    const reasons = [...plans.current.limitations, ...plans.next.limitations].filter((l) => !seen.has(l.message) && !!seen.add(l.message))
    // o motivo principal é o que explica a falta de sessão; os outros vêm depois, na ordem do motor
    const rank = (code: PlanNote['code']) => (MAIN_REASONS.includes(code) ? MAIN_REASONS.indexOf(code) : MAIN_REASONS.length)
    return { kind: 'empty', reasons: reasons.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r.code) - rank(b.r.code) || a.i - b.i).map(({ r }) => r) }
  }
  const pending = session.tasks.filter((t) => !t.done)
  const done = session.tasks.filter((t) => t.done)
  const first = pending[0]
  // um problema em andamento (pausado antes) vem primeiro: a sessão continua de onde parou
  const label = !isToday ? 'Adiantar' : done.length || first?.problem?.role === 'andamento' ? 'Continuar' : 'Começar'
  return { kind: 'session', session, isToday, pending, done, first, label }
}

/** Começo do texto do motor para "nada a planejar porque o que falta foi adiado" (src/planner/plan.ts). */
export const POSTPONED = 'Nada a planejar nesta semana: o que falta está adiado'

/** A ação do estado vazio segue o primeiro motivo do motor (seção 7 de 02-arquitetura-proposta.md). */
export function emptyStateAction(reasons: PlanNote[], onboarded: boolean): { to: string; label: string } {
  switch (reasons[0]?.code) {
    case 'nothing-eligible':
      // o mesmo código cobre dois motivos: "o que falta está adiado" (a Semana é onde se vê e se ajusta o adiado) e
      // "nada a planejar no caminho" (aí a ação é avaliar o ponto de partida ou treinar). O texto do motor diz qual é.
      if (reasons[0].message.startsWith(POSTPONED)) return { to: '/semana', label: 'Ajustar a semana' }
      return onboarded ? { to: '/treinar', label: 'Abrir Treinar' } : { to: '/ponto-de-partida', label: 'Definir o ponto de partida' }
    case 'no-challenges':
      return { to: '/treinar', label: 'Abrir Treinar' }
    default:
      return { to: '/semana', label: 'Ajustar a semana' }
  }
}
