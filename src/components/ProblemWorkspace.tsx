import { History } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { attemptLabel, type OlympicProblem } from '../curriculum/olympic'
import { roundOf, useDraftEpoch } from '../lib/answerDraft'
import { useOlympic } from '../state/olympic'
import { AnswerCheck } from './AnswerCheck'
import { AttemptButtons, AttemptFollowUp, ProblemLink, ProblemSolution, ProblemWarning } from './OlympicItems'
import { ProblemStatement } from './ProblemText'

const day = (iso: string) => {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short' }).format(date)
}

/** Título de bloco da tela do problema: o passo (ler, conferir, registrar) e uma linha curta, sempre a mesma forma. */
function BlockTitle({ id, step, children }: { id: string; step?: number; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      {step !== undefined && (
        <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full border border-violet-soft/60 font-mono text-label font-bold text-violet-soft">
          {step}
        </span>
      )}
      <h2 id={id} className="font-display text-heading-xs font-bold text-ink">
        {children}
      </h2>
    </div>
  )
}

/**
 * O espaço de resolução (PR4a): a mesma composição para o problema vindo de Hoje, de Treinar ou da Habilidade. Ler
 * (aviso oficial sempre à vista, enunciado e referência), conferir (`AnswerCheck`, com o rascunho da sessão), pedir ajuda e
 * registrar (`AttemptButtons`), o 2º toque (`AttemptFollowUp`), o histórico e os registros antigos excluídos.
 *
 * Nenhuma gravação nasce aqui: as únicas ações são as que os componentes de sempre já despacham.
 */
export function ProblemWorkspace({
  problem,
  registerId,
  extra,
}: {
  problem: OlympicProblem
  /** id do bloco de registro, para o atalho da barra fixa */
  registerId: string
  /** o que só a sessão de hoje oferece (trocar o problema), depois do registro */
  extra?: ReactNode
}) {
  const { attempts, excluded, inProgress } = useOlympic()
  // a época do progresso entra na rodada do rascunho: apagar ou restaurar o progresso (em qualquer aba) encerra a rodada
  const epoch = useDraftEpoch()
  const mine = attempts.filter((a) => a.problemId === problem.id).sort((a, b) => a.at.localeCompare(b.at))
  const old = excluded.filter((a) => a.problemId === problem.id).length
  const helpOpen = inProgress[problem.id]?.help === 'solucao'
  // D3: a conferência bateu em tudo; só destaca "Resolvi sozinho"
  const [allMatched, setAllMatched] = useState(false)
  const onAllMatched = useCallback((matched: boolean) => setAllMatched(matched), [])
  // múltipla escolha e problemas seus: a solução como conferência aparece depois de uma tentativa (como no Banco e em Hoje)
  // depois de registrar, o retorno e o 2º toque ficam à vista (sem rolagem animada), acima da barra fixa
  const followRef = useRef<HTMLDivElement>(null)
  const count = mine.length
  const seen = useRef(count)
  useEffect(() => {
    if (count > seen.current) followRef.current?.scrollIntoView({ block: 'nearest' })
    seen.current = count
  }, [count])
  const checking = problem.origin === 'atlas'
  const conferenceAfterAttempt =
    mine.length > 0 && (problem.origin === 'pessoal' || (problem.answer !== undefined && problem.format === 'multipla-escolha')) && !helpOpen

  return (
    <div className="space-y-8">
      <section aria-labelledby={`${registerId}-enunciado`} className="space-y-4">
        <BlockTitle id={`${registerId}-enunciado`} step={1}>Enunciado</BlockTitle>
        <ProblemWarning problem={problem} />
        {problem.content ? (
          <div className="rounded-card border border-line/60 bg-surface p-5 shadow-card">
            <ProblemStatement content={problem.content} />
          </div>
        ) : (
          <p className="text-body leading-relaxed text-mute">O enunciado deste problema fica na prova oficial.</p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <ProblemLink problem={problem} />
          {conferenceAfterAttempt && <ProblemSolution key={problem.id} problem={problem} />}
        </div>
      </section>

      {checking && (
        <section aria-labelledby={`${registerId}-conferir`} className="space-y-4">
          <BlockTitle id={`${registerId}-conferir`} step={2}>Sua resposta</BlockTitle>
          {/* a borda e o respiro da conferência viram o cartão, e o título dela fica só para leitores de tela (o bloco já tem
              o seu); nada muda dentro dela */}
          <div className="rounded-card border border-line/60 bg-surface p-5 shadow-card [&>div]:border-y-0 [&>div]:py-0 [&>div>h3]:sr-only">
            {/* `round` liga o rascunho da sessão (PR5a): a resposta volta ao reabrir a questão, até a rodada mudar (registro) */}
            <AnswerCheck key={problem.id} problem={problem} hadAttempt={mine.length > 0} helpOpen={helpOpen} onAllMatched={onAllMatched} round={roundOf(mine.map((a) => a.id), epoch)} />
          </div>
        </section>
      )}

      <section id={registerId} aria-labelledby={`${registerId}-titulo`} tabIndex={-1} className="scroll-mt-6 space-y-4 outline-none">
        <BlockTitle id={`${registerId}-titulo`} step={checking ? 3 : 2}>Como foi?</BlockTitle>
        <AttemptButtons problem={problem} highlightSolo={allMatched} />
        <div ref={followRef} className="scroll-mb-40">
          <AttemptFollowUp problemId={problem.id} />
        </div>
      </section>

      {extra}

      {(mine.length > 0 || old > 0) && (
        <section aria-labelledby={`${registerId}-historico`} className="space-y-2">
          <BlockTitle id={`${registerId}-historico`}>
            <span className="inline-flex items-center gap-2">
              <History size={18} className="text-faint" aria-hidden />
              Histórico
            </span>
          </BlockTitle>
          {mine.length > 0 && (
            <ul className="divide-y divide-line/60 rounded-2xl border border-line/60 px-4 text-body-sm">
              {mine.map((a) => (
                <li key={a.id} className="flex items-baseline gap-3 py-2.5 text-mute">
                  <span className="w-20 shrink-0 whitespace-nowrap font-mono text-label text-faint">{day(a.at)}</span>
                  <span className="min-w-0 text-ink"><span className="sr-only">· </span>{attemptLabel(a)}</span>
                </li>
              ))}
            </ul>
          )}
          {/* tentativas antigas salvas em questão anulada: guardadas, mas fora das contas (nada some em silêncio) */}
          {old > 0 && (
            <p className="text-label leading-relaxed text-faint">
              {old === 1
                ? '1 registro antigo desta questão continua guardado, mas não conta para nível, faixa, histórico nem plano.'
                : `${old} registros antigos desta questão continuam guardados, mas não contam para nível, faixa, histórico nem plano.`}
            </p>
          )}
        </section>
      )}
    </div>
  )
}
