import { ExternalLink } from 'lucide-react'
import { useId, useState } from 'react'
import { ANSWER_CHOICES, matchesAnswer } from '../curriculum/answer'
import type { OlympicProblem } from '../curriculum/olympic'
import { dispatch } from '../state/store'
import { Field, inputClass } from './ModuleForms'
import { ProblemSolution } from './OlympicItems'
import { Button } from './ui'

export function AnswerCheck({ problem }: { problem: OlympicProblem }) {
  const headingId = useId()
  const answerId = useId()
  const [value, setValue] = useState('')
  const [feedback, setFeedback] = useState('')
  const [revealed, setRevealed] = useState(false)
  const { answer, format } = problem
  const multipleChoice = format === 'multipla-escolha'
  const expected = multipleChoice ? answer?.toUpperCase() : answer

  return (
    <div role="group" aria-labelledby={headingId} className="space-y-2 border-y border-line/70 py-3">
      <h3 id={headingId} className="text-[14px] font-medium text-ink">Conferir resposta</h3>
      {expected === undefined && problem.warning ? (
        // com aviso e sem resposta (ex.: questão anulada): nada é conferido nem tratado como demonstração
        <div className="space-y-2">
          <p className="text-[13px] leading-relaxed text-mute">
            Não há resposta para conferir nesta questão: veja o aviso acima. Sem conferência automática.
          </p>
          {/* só consulta: o gabarito mostra a anulação, não uma resolução. Não grava ajuda nem põe o problema em andamento. */}
          {problem.solutionUrl && (
            <a
              href={problem.solutionUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-10 items-center gap-1.5 text-[13px] text-mute underline underline-offset-2 hover:text-ink"
            >
              Ver a anulação no gabarito oficial
              <ExternalLink size={14} aria-hidden />
              <span className="sr-only"> (abre em nova aba)</span>
            </a>
          )}
        </div>
      ) : expected === undefined ? (
        <>
          <p className="text-[13px] text-mute">{problem.content?.solution
            ? 'Compare sua resolução com a solução da questão.'
            : 'Essa questão é de demonstração - compara com a solução oficial'}</p>
          {/* revelar a solução é a ajuda `solucao` de D9: a tentativa seguinte deixa de poder ser "sozinho" */}
          <ProblemSolution problem={problem} recordHelp quiet />
        </>
      ) : (
        <>
          {multipleChoice ? (
            <div className="flex flex-wrap gap-1.5">
              {ANSWER_CHOICES.map(choice => (
                <Button
                  key={choice}
                  aria-pressed={choice === value}
                  className="min-w-11 aria-pressed:border-violet aria-pressed:bg-violet/15"
                  onClick={() => {
                    setValue(choice)
                    setFeedback(choice === expected ? 'Acertou!' : 'Errou.')
                  }}
                >
                  {choice}
                </Button>
              ))}
            </div>
          ) : (
            <form className="space-y-2" onSubmit={event => {
              event.preventDefault()
              setFeedback(matchesAnswer(value, expected) ? 'Bateu!' : 'Não bateu.')
            }}>
              <Field label="Sua resposta">
                <input
                  className={inputClass}
                  value={value}
                  onChange={event => {
                    setValue(event.target.value)
                    setFeedback('')
                  }}
                />
              </Field>
              <Button type="submit" disabled={!value.trim()}>Conferir</Button>
            </form>
          )}
          <Button
            variant="ghost"
            aria-expanded={revealed}
            aria-controls={answerId}
            onClick={() => {
              setRevealed(true)
              // ver a resposta é ver a solução: a regra de ajuda de D9 vale (some "Resolvi sozinho", o problema fica em andamento)
              dispatch({ type: 'useHelp', problemId: problem.id, help: 'solucao' })
            }}
          >
            Ver resposta
          </Button>
          <div role="status" className="space-y-1 text-[13px] text-ink">
            {feedback && <p>{feedback}</p>}
            <p id={answerId} hidden={!revealed} className="wrap-anywhere">{revealed && <>Resposta: {expected}</>}</p>
          </div>
        </>
      )}
    </div>
  )
}
