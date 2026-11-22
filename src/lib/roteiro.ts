import type { PlannedTask } from '../planner/types'

/** Uma etapa do roteiro dentro de uma habilidade: atividades seguidas do mesmo tipo, na ordem do plano. */
export interface Etapa {
  /** único dentro da habilidade (o mesmo tipo pode voltar mais adiante) */
  key: string
  /** o tipo da atividade (`aula`, `exemplo`, `fixacao`…) ou `review` */
  kind: string
  tasks: PlannedTask[]
}

/**
 * Etapas na ordem do plano: só atividades seguidas do mesmo tipo se juntam. Assim cada aula fica com os exemplos dela
 * (aula 1, exemplos da 1, aula 2, exemplo da 2), como o motor ordenou, e nada muda de lugar.
 */
export function etapasOf(tasks: PlannedTask[]): Etapa[] {
  const etapas: Etapa[] = []
  const seen = new Map<string, number>()
  for (const task of tasks) {
    const kind = task.source === 'review' ? 'review' : task.kind
    const last = etapas.at(-1)
    if (last && last.kind === kind) {
      last.tasks.push(task)
      continue
    }
    // a chave é o tipo e a vez em que ele aparece ("exemplo#0", "exemplo#1"), e não a posição: concluir uma atividade
    // de outra etapa não muda a chave, e uma etapa aberta continua aberta
    const nth = seen.get(kind) ?? 0
    seen.set(kind, nth + 1)
    etapas.push({ key: `${kind}#${nth}`, kind, tasks: [task] })
  }
  return etapas
}
