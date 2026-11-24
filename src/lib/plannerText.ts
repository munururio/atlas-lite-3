import type { PlanNote } from '../planner/types'
import { weekdayOfKey } from './dateKey'

const WEEKDAY = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado']

/** Contexto de Hoje para dizer de que sessão um aviso fala. */
export interface NoteContext {
  /** hoje, AAAA-MM-DD */
  today: string
  /** datas (AAAA-MM-DD) das sessões que o aviso pode citar */
  sessionDates: string[]
}

/**
 * Texto de um aviso do planejador como a interface mostra. O motor (src/planner) não muda: aqui só se troca o que
 * apontava para um lugar que deixou de existir na navegação, ou o que fica ambíguo fora do dia da sessão, sem tirar
 * informação.
 *
 * - `custom-unplanned`: "Estude pela Trilha, em Materiais do curso." virou "Estude pela Biblioteca." (PR2 tirou a
 *   Trilha e a subaba Materiais do curso; o conteúdo é a Biblioteca, em Aprender). Decisão de produto.
 * - `un-left-out` ("Sessão de 21/10: …"): em Hoje, num dia sem sessão, "21/10" lia como se fosse hoje. Com o contexto,
 *   vira "Sessão de hoje: …" no próprio dia ou "Próxima sessão, quarta-feira (21/10): …" nos outros (PR3b, ponto 2).
 */
export function presentPlannerMessage(note: Pick<PlanNote, 'code' | 'message'>, context?: NoteContext): string {
  if (note.code === 'custom-unplanned') return note.message.replace('Estude pela Trilha, em Materiais do curso.', 'Estude pela Biblioteca.')
  if (note.code === 'un-left-out' && context) {
    const match = note.message.match(/^Sessão de (\d{2})\/(\d{2}): /)
    if (!match) return note.message
    const [prefix, day, month] = match
    const date = [context.today, ...context.sessionDates].find((key) => key.slice(5) === `${month}-${day}`)
    if (!date) return note.message
    const rest = note.message.slice(prefix.length)
    return date === context.today ? `Sessão de hoje: ${rest}` : `Próxima sessão, ${WEEKDAY[weekdayOfKey(date)]} (${day}/${month}): ${rest}`
  }
  return note.message
}
