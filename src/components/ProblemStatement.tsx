import { lazy, Suspense } from 'react'
import type { OlympicProblem } from '../curriculum/olympic'

// KaTeX e suas fontes ficam num pedaço próprio, baixado só quando uma questão tem enunciado.
const Statement = lazy(() => import('./Statement'))

type Props = { problem: Pick<OlympicProblem, 'id' | 'statement' | 'choices' | 'figures'>; collapsible?: boolean }

/**
 * Enunciado da questão dentro do app (fórmulas em LaTeX, figuras e alternativas), quando o
 * banco o traz. Sem enunciado, não mostra nada: o link da prova continua sendo o caminho.
 * `collapsible` esconde o texto atrás de "Ver enunciado" (listas longas).
 */
export function ProblemStatement({ problem, collapsible = false }: Props) {
  if (!problem.statement) return null
  const body = (
    <Suspense fallback={<p className="text-[13px] text-faint">Carregando o enunciado…</p>}>
      <Statement problem={problem} />
    </Suspense>
  )
  if (!collapsible) return <section aria-label="Enunciado">{body}</section>
  return (
    <details className="group rounded-xl border border-line/70 px-3 py-2">
      <summary className="cursor-pointer text-[13px] text-mute marker:text-faint hover:text-ink">Ver enunciado</summary>
      <div className="mt-2">{body}</div>
    </details>
  )
}
