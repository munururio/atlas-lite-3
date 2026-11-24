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

/**
 * De qual aula é uma etapa, para o nome acessível distinguir duas etapas do mesmo tipo na mesma habilidade
 * ("Exemplos da Aula A" × "Exemplos da Aula B"). Primeiro, o começo comum dos títulos
 * ("Aula B - Exemplo 01" → "Aula B"); senão, a aula que vem antes no plano da habilidade
 * (`all`: as atividades da habilidade na sessão, inclusive as já feitas); senão, nada.
 */
export function etapaContext(etapa: Etapa, all: PlannedTask[]): string | undefined {
  const heads = etapa.tasks.map((t) => (t.title.includes(' - ') ? t.title.split(' - ')[0].trim() : undefined))
  if (heads[0] && heads.every((h) => h === heads[0])) return heads[0]
  const start = all.findIndex((t) => t.itemId === etapa.tasks[0].itemId)
  for (let i = start - 1; i >= 0; i--) if (all[i].kind === 'aula') return all[i].title
  return undefined
}
