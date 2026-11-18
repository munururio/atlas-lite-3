import katex from 'katex'
import 'katex/dist/katex.min.css'
import { Fragment, useMemo, type ReactNode } from 'react'
import { ANSWER_CHOICES } from '../curriculum/answer'
import type { OlympicProblem } from '../curriculum/olympic'

/** Peça do enunciado: texto, fórmula em linha ou fórmula em destaque. */
type Piece = { kind: 'text'; value: string } | { kind: 'math'; value: string; display: boolean }

/** Separa `$$...$$` e `$...$` do texto. Um `$` sem par fica como texto. */
export function splitMath(source: string): Piece[] {
  const pieces: Piece[] = []
  const pattern = /\$\$([\s\S]+?)\$\$|\$([^$]+?)\$/g
  let last = 0
  for (const match of source.matchAll(pattern)) {
    if (match.index > last) pieces.push({ kind: 'text', value: source.slice(last, match.index) })
    pieces.push({ kind: 'math', value: (match[1] ?? match[2]).trim(), display: match[1] !== undefined })
    last = match.index + match[0].length
  }
  if (last < source.length) pieces.push({ kind: 'text', value: source.slice(last) })
  return pieces
}

function Formula({ tex, display }: { tex: string; display: boolean }) {
  const html = useMemo(() => katex.renderToString(tex, { displayMode: display, throwOnError: false, output: 'htmlAndMathml' }), [tex, display])
  const Tag = display ? 'div' : 'span'
  return <Tag className={display ? 'my-2 overflow-x-auto overflow-y-hidden' : undefined} dangerouslySetInnerHTML={{ __html: html }} />
}

/** Texto simples: `*itálico*` e quebra de linha. */
function Plain({ value }: { value: string }) {
  const lines = value.split('\n')
  return (
    <>
      {lines.map((line, i) => (
        <Fragment key={i}>
          {i > 0 && <br />}
          {line.split(/(\*[^*]+\*)/).map((part, j) => (part.length > 2 && part.startsWith('*') && part.endsWith('*') ? <em key={j}>{part.slice(1, -1)}</em> : part))}
        </Fragment>
      ))}
    </>
  )
}

/** Um trecho com fórmulas em linha, ou em destaque quando há `$$...$$`. */
export function RichText({ text }: { text: string }): ReactNode {
  return (
    <>
      {splitMath(text).map((piece, i) =>
        piece.kind === 'math' ? <Formula key={i} tex={piece.value} display={piece.display} /> : <Plain key={i} value={piece.value} />,
      )}
    </>
  )
}

/** Enunciado completo: texto com LaTeX, figuras e alternativas. */
export default function Statement({ problem }: { problem: Pick<OlympicProblem, 'id' | 'statement' | 'choices' | 'figures'> }) {
  if (!problem.statement) return null
  // `$$...$$` ocupa um parágrafo próprio; o resto se divide nas linhas em branco
  const paragraphs = problem.statement.split(/\n{2,}/)
  return (
    <div data-testid="enunciado" className="space-y-3 text-[14px] leading-relaxed text-ink">
      {paragraphs.map((paragraph, i) => (
        <p key={i}>
          <RichText text={paragraph} />
        </p>
      ))}
      {problem.figures?.map((figure) => (
        <figure key={figure.src} className="flex justify-center">
          <img src={`${import.meta.env.BASE_URL}${figure.src}`} alt={figure.alt} loading="lazy" className="max-h-72 max-w-full rounded-lg bg-white p-2" />
        </figure>
      ))}
      {problem.choices && (
        <ol aria-label="Alternativas" className="space-y-1.5">
          {problem.choices.map((choice, i) => (
            <li key={i} className="flex gap-2">
              <span className="w-5 shrink-0 font-medium text-violet-soft">{ANSWER_CHOICES[i]})</span>
              <span className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden">
                <RichText text={choice} />
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
