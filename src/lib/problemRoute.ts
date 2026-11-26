/**
 * O espaço de resolução (PR4a, decisão D2): o problema abre numa tela própria, a mesma vinda de Hoje, Treinar ou da
 * Habilidade. O contexto vai na URL (sobrevive a recarregar a página) e decide o "Voltar" e o "Próximo da sessão".
 */
export type ProblemContext = { from: 'hoje' } | { from: 'treinar' } | { from: 'habilidade'; skillId: string }

export function problemHref(problemId: string, context: ProblemContext): string {
  const path = `/treinar/${encodeURIComponent(problemId)}`
  if (context.from === 'hoje') return `${path}?de=hoje`
  if (context.from === 'habilidade') return `${path}?de=habilidade&habilidade=${encodeURIComponent(context.skillId)}`
  return path
}

export function contextOf(params: URLSearchParams): ProblemContext {
  const from = params.get('de')
  const skillId = params.get('habilidade')
  if (from === 'hoje') return { from: 'hoje' }
  if (from === 'habilidade' && skillId) return { from: 'habilidade', skillId }
  return { from: 'treinar' }
}

/** Para onde o "Voltar" leva quando não há uma tela do app antes desta no histórico. */
export function contextPath(context: ProblemContext): string {
  if (context.from === 'hoje') return '/'
  if (context.from === 'habilidade') return `/habilidade/${encodeURIComponent(context.skillId)}`
  return '/treinar'
}

export const BACK_LABEL: Record<ProblemContext['from'], string> = {
  hoje: 'Voltar à sessão',
  treinar: 'Voltar a Treinar',
  habilidade: 'Voltar à habilidade',
}
