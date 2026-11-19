import type { ReactNode } from 'react'
import { PROBLEM_FIGURE_MARKER, type ProblemContent, type ProblemFigure } from '../curriculum/olympic'
import ProblemFormula from './ProblemFormula'

const inlineMath = String.raw`(?<!\\)\$((?!\s)(?:\\.|[^$\\\n])+?)(?<!\s)\$`
const tokens = new RegExp(`${inlineMath}|${PROBLEM_FIGURE_MARKER}`, 'g')
const figureMarker = new RegExp(PROBLEM_FIGURE_MARKER, 'g')
// ProblemFormula é importado de forma estática, de propósito. Quando ele era um chunk preguiçoso, o Suspense mostrava o
// LaTeX cru (`\displaystyle \begin{array}...`) enquanto o chunk não chegava, e para sempre se o pedido atrasasse ou
// travasse (visto no preview da Vercel, E2d). Sem carga assíncrona, a fórmula nunca existe em estado intermediário.

function Figure({ figure }: { figure: ProblemFigure }) {
  return (
    <img
      src={`${import.meta.env.BASE_URL}${figure.src.slice(1)}`}
      alt={figure.alt}
      loading="lazy"
      decoding="async"
      className="my-2 block h-auto max-w-full rounded-lg bg-white"
    />
  )
}

function renderLine(text: string, figures: ProblemFigure[]): ReactNode[] {
  const children: ReactNode[] = []
  let end = 0
  for (const match of text.matchAll(tokens)) {
    const [token, math, figureIndex] = match
    const start = match.index!
    children.push(text.slice(end, start).replaceAll('\\$', '$'))
    if (math !== undefined) {
      children.push(<ProblemFormula key={start} latex={math} />)
    } else {
      const figure = figures[Number(figureIndex) - 1]
      if (figure) children.push(<Figure key={start} figure={figure} />)
    }
    end = start + token.length
  }
  children.push(text.slice(end).replaceAll('\\$', '$'))
  return children
}

export function ProblemText({ text, figures = [] }: { text: string; figures?: ProblemFigure[] }) {
  return (
    <div className="min-w-0 space-y-3 text-[14px] leading-relaxed text-ink">
      {text.split(/\n\s*\n/).map((paragraph, i) => (
        <p key={i} className="whitespace-pre-line wrap-anywhere">{renderLine(paragraph, figures)}</p>
      ))}
    </div>
  )
}

export function ProblemStatement({ content }: { content?: ProblemContent }) {
  if (!content) return null
  const { statement, choices, figures, solution } = content
  const inlineFigures = new Set([statement, ...(choices ?? []), ...(solution ? [solution] : [])].flatMap(text =>
    [...text.matchAll(figureMarker)].map(match => Number(match[1])),
  ))
  return (
    <div role="group" aria-label="Enunciado" className="min-w-0 space-y-3">
      <ProblemText text={statement} figures={figures} />
      {figures?.map((figure, i) => inlineFigures.has(i + 1) ? null : <Figure key={figure.src} figure={figure} />)}
      {choices && (
        <ol aria-label="Alternativas" className="list-[upper-alpha] space-y-1.5 pl-6">
          {choices.map((choice, i) => (
            <li key={i} className="pl-1 text-[14px] text-ink"><ProblemText text={choice} figures={figures} /></li>
          ))}
        </ol>
      )}
    </div>
  )
}
