import type { PlanNote } from '../planner/types'

/**
 * Texto de um aviso do planejador como a interface mostra. O motor (src/planner) não muda: aqui só se troca o que
 * apontava para um lugar que deixou de existir na navegação, sem tirar informação.
 *
 * - `custom-unplanned`: "Estude pela Trilha, em Materiais do curso." virou "Estude pela Biblioteca." (PR2 tirou a
 *   Trilha e a subaba Materiais do curso; o conteúdo é a Biblioteca, em Aprender). Decisão de produto.
 */
export function presentPlannerMessage(note: Pick<PlanNote, 'code' | 'message'>): string {
  if (note.code === 'custom-unplanned') return note.message.replace('Estude pela Trilha, em Materiais do curso.', 'Estude pela Biblioteca.')
  return note.message
}
