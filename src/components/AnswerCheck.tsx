import { Collapse } from './Collapse'
import { ExternalLink } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { ANSWER_CHOICES } from '../curriculum/answer'
import { checkItem, formatItemAnswer, isFilled, itemsOf, type AnswerItem, type ItemCheck } from '../curriculum/answerItems'
import type { OlympicProblem } from '../curriculum/olympic'
import { recallDraft, saveDraft, type AnswerDraft } from '../lib/answerDraft'
import { cn } from '../lib/cn'
import { ProblemSolution } from './OlympicItems'
import { Button, inputClass } from './ui'

/** Rótulo do botão de marcação manual de equivalência conforme a origem da solução. */
export function claimButtonLabel(solutionKind?: OlympicProblem['solutionKind']): string {
  return solutionKind === 'atlas'
    ? 'Minha resposta equivale à solução produzida pelo Atlas'
    : 'Minha resposta equivale à oficial'
}

/** O que cada item mostra depois de conferido. "Bateu" e "Não bateu" só saem de uma leitura segura; o resto é manual. */
export function feedbackOf(check: ItemCheck | undefined, claimed: boolean, solutionKind?: OlympicProblem['solutionKind']): string {
  if (claimed) {
    return solutionKind === 'atlas'
      ? 'Você marcou: sua resposta equivale à solução produzida pelo Atlas.'
      : 'Você marcou: sua resposta equivale à oficial.'
  }
  switch (check?.status) {
    case 'bateu': return 'Bateu!'
    case 'nao-bateu': return 'Não bateu.'
    case 'manual': return `Conferência manual. ${check.reason}`
    default: return ''
  }
}

const itemName = (item: AnswerItem) => (item.label ? `${item.label})` : '')

/** O que foi feito na rodada em curso, depois de a rodada mudar com a questão aberta (ver `current`). */
interface Fresh {
  /** itens editados desde a troca de rodada */
  items: boolean[]
  /** alternativa marcada desde a troca */
  choice: boolean
  /** solução aberta desde a troca, com a conferência só desta rodada */
  opened: boolean
}

/**
 * `hadAttempt`: já existe tentativa registrada deste problema. A solução aberta como conferência continua disponível
 * para quem já respondeu antes, como era quando o controle ficava ao lado do enunciado. `helpOpen`: a solução já está aberta
 * como ajuda neste problema (andamento com ajuda `solucao`).
 */
export function AnswerCheck({ problem, hadAttempt = false, helpOpen = false, onAllMatched, round }: {
  problem: OlympicProblem
  hadAttempt?: boolean
  helpOpen?: boolean
  /**
   * Só uma saída (PR4a, decisão D3): avisa quando TODA a conferência deu "Bateu!" (ou "Acertou!"), para a tela destacar
   * "Resolvi sozinho". Não grava, não seleciona nada e não muda nenhuma regra desta conferência.
   */
  onAllMatched?: (matched: boolean) => void
  /**
   * A rodada do problema (`roundOf` dos ids das tentativas). Informada, liga o rascunho da sessão (PR5a, lib/answerDraft):
   * o que foi digitado e marcado volta ao reabrir a questão, e some quando a rodada muda (tentativa registrada aqui,
   * desfeita ou chegada de outro aparelho).
   */
  round?: string
}) {
  const headingId = useId()
  const answerId = useId()
  const items = itemsOf(problem)
  const multipleChoice = problem.format === 'multipla-escolha'
  const expectedChoice = problem.answer?.toUpperCase()
  const keepsDraft = round !== undefined
  const shape = multipleChoice ? 'multipla-escolha' : `itens:${items.map((item) => `${item.label ?? ''}${item.proof ? '*' : ''}`).join('|')}`
  // o rascunho desta questão, nesta rodada: o texto e a alternativa voltam como estavam; a conferência de cada item é
  // refeita a partir do texto (só nos itens em que você usou "Conferir"), nunca copiada de outra questão ou rodada
  const [draft] = useState(() => (keepsDraft ? recallDraft(problem.id, shape, round) : undefined))
  const [choice, setChoice] = useState(draft?.choice ?? '')
  const [choiceFeedback, setChoiceFeedback] = useState(() => (draft?.choice ? (draft.choice === expectedChoice ? 'Acertou!' : 'Errou.') : ''))
  const [values, setValues] = useState<string[]>(() => (draft ? draft.values.slice(0, items.length) : []))
  const [checks, setChecks] = useState<Array<ItemCheck | undefined>>(() => {
    const list: Array<ItemCheck | undefined> = []
    for (const i of draft?.checked ?? []) {
      if (!items[i] || items[i].proof) continue
      const check = checkItem(draft!.values[i] ?? '', items[i])
      if (check.status !== 'vazio') list[i] = check
    }
    return list
  })
  const [claimed, setClaimed] = useState<boolean[]>(() => {
    const list: boolean[] = []
    for (const i of draft?.claimed ?? []) if (checks[i]?.status === 'nao-bateu' || checks[i]?.status === 'manual') list[i] = true
    return list
  })
  const [revealed, setRevealed] = useState(false)
  // revelada por um toque: abre como accordion (Collapse)
  const [tapped, setTapped] = useState(false)
  // A solução já foi aberta como conferência (abertura legítima): daí em diante ela fica, e editar um campo não a fecha.
  const [opened, setOpened] = useState(draft?.opened ?? false)

  // A rodada em curso e, depois de a rodada mudar com a questão aberta (uma tentativa registrada aqui, desfeita ou chegada
  // de outro aparelho), o que foi feito desde então. O que segue na tela da rodada que terminou continua à vista, mas não
  // é mais rascunho: só um campo editado depois disso (e a conferência dele), uma alternativa marcada depois disso e uma
  // abertura da solução que dependa só deles voltam ao reabrir. `fresh` nulo: nada mudou desde a montagem.
  const [current, setCurrent] = useState<{ round?: string; fresh: Fresh | null }>({ round, fresh: null })
  // a troca de rodada entra antes de qualquer gravação: nenhum estado de antes do registro é gravado com a rodada nova
  if (keepsDraft && current.round !== round) setCurrent({ round, fresh: { items: [], choice: false, opened: false } })
  const touch = (change: (fresh: Fresh) => Fresh) => setCurrent((c) => (c.fresh ? { ...c, fresh: change(c.fresh) } : c))

  // guarda a cada mudança; a troca de rodada regrava o rascunho só com o que é da rodada nova (de saída, nada: apaga)
  useEffect(() => {
    if (!keepsDraft || current.round === undefined) return
    const { fresh } = current
    const ours = (i: number) => !fresh || !!fresh.items[i]
    const indexesOf = <T,>(list: T[], keep: (value: T, i: number) => boolean) => list.flatMap((value, i) => (keep(value, i) ? [i] : []))
    const next: AnswerDraft = {
      round: current.round,
      shape,
      choice: !fresh || fresh.choice ? choice : '',
      values: Array.from({ length: items.length }, (_, i) => (ours(i) ? (values[i] ?? '') : '')),
      checked: indexesOf(checks, (check, i) => !!check && ours(i)),
      claimed: indexesOf(claimed, (value, i) => !!value && ours(i)),
      opened: fresh ? fresh.opened : opened,
    }
    saveDraft(problem.id, next)
    // só o que a pessoa faz (e a troca de rodada) dispara a gravação; `items` e `shape` saem do problema, que não muda
    // nesta montagem
  }, [choice, values, checks, claimed, opened, current])
  const at = <T,>(list: T[], i: number): T | undefined => list[i]
  const patch = <T,>(list: T[], i: number, value: T) => Object.assign([...list], { [i]: value })

  const checkable = items.filter(item => !item.proof)
  const many = items.length > 1
  // Decisão de produto: a solução abre como simples conferência quando TODOS os itens com resposta foram conferidos (ou marcados
  // como equivalentes) com uma entrada válida: acertar não é exigido; demonstração e texto livre não contam; uma parte, ou um
  // texto que o Atlas não entende, não. A elegibilidade é a do momento: se o campo for apagado ou trocado por uma entrada
  // inválida ANTES da primeira abertura, a solução volta a ficar fechada. Só a abertura que já aconteceu fica (`opened`).
  // Antes disso a solução só vem pela ajuda ("Pedir dica"), que continua sendo ajuda: nada aqui reclassifica o que já foi
  // aberto como ajuda.
  const eligible = checkable.length > 0 && items.every((item, i) => item.proof || at(claimed, i) || isFilled(at(checks, i)))
  // a mesma elegibilidade, contando só o que foi feito na rodada em curso (depois de uma troca de rodada com a questão
  // aberta): uma conferência da rodada que terminou nunca libera a solução no rascunho
  const freshEligible = !current.fresh || (checkable.length > 0 && items.every((item, i) => item.proof || (!!current.fresh!.items[i] && (at(claimed, i) || isFilled(at(checks, i))))))
  const solutionOpen = hadAttempt || opened || eligible
  // "Bateu!" de verdade em todos os itens com campo (marcar como equivalente não conta: é a sua palavra, não a conferência)
  const allMatched = problem.answer !== undefined && (multipleChoice
    ? choiceFeedback === 'Acertou!'
    : checkable.length > 0 && items.every((item, i) => item.proof || at(checks, i)?.status === 'bateu'))
  useEffect(() => { onAllMatched?.(allMatched) }, [allMatched, onAllMatched])
  const hasSolution = !!(problem.content?.solution || problem.solutionUrl)
  // `helpOpen`: a solução já foi aberta como ajuda ("Pedir dica"). O painel da ajuda É a solução, e a ajuda fica registrada; a
  // conferência não renderiza um segundo painel igual (um só painel e um só controle, no Banco e em Hoje).
  const helpNote = <p className="text-label leading-relaxed text-faint">Você já viu a solução pela ajuda (“Pedir dica”): ela fica no controle da ajuda, logo abaixo.</p>

  const submit = (i: number) => {
    const check = checkItem(at(values, i) ?? '', items[i])
    if (check.status === 'vazio') return
    setChecks(list => patch(list, i, check))
    setClaimed(list => patch(list, i, false))
  }
  const claim = (i: number) => setClaimed(list => patch(list, i, true))
  const edit = (i: number, value: string) => {
    touch(fresh => ({ ...fresh, items: patch(fresh.items, i, true) }))
    setValues(list => patch(list, i, value))
    setChecks(list => patch(list, i, undefined))
    setClaimed(list => patch(list, i, false))
  }

  const reveal = problem.answerItems
    ? items.map(item => `${itemName(item)} ${formatItemAnswer(item)}${item.disputed ? ' (gabarito oficial contestado no aviso)' : ''}`.trim())
    : [problem.answer ?? '']

  return (
    <div role="group" aria-labelledby={headingId} className="space-y-2 border-y border-line/70 py-3">
      <h3 id={headingId} className="text-body font-medium text-ink">Conferir resposta</h3>
      {problem.answer === undefined && problem.warning ? (
        // com aviso e sem resposta (ex.: questão anulada): nada é conferido nem tratado como demonstração
        <div className="space-y-2">
          <p className="text-body-sm leading-relaxed text-mute">
            Não há resposta para conferir nesta questão: veja o aviso acima. Sem conferência automática.
          </p>
          {/* só consulta: o gabarito mostra a anulação, não uma resolução. Não grava ajuda nem põe o problema em andamento. */}
          {problem.solutionUrl && (
            <a
              href={problem.solutionUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-10 items-center gap-1.5 text-body-sm text-mute underline underline-offset-2 hover:text-ink"
            >
              Ver a anulação no gabarito oficial
              <ExternalLink size={14} aria-hidden />
              <span className="sr-only"> (abre em nova aba)</span>
            </a>
          )}
        </div>
      ) : problem.answer === undefined ? (
        <>
          <p className="text-body-sm text-mute">{problem.solutionKind === 'atlas'
            ? 'Compare sua resolução com a solução produzida pelo Atlas.'
            : problem.content?.solution
              ? 'Compare sua resolução com a solução da questão.'
              : 'Essa questão é de demonstração - compara com a solução oficial'}</p>
          {helpOpen ? helpNote : <ProblemSolution problem={problem} />}
        </>
      ) : multipleChoice ? (
        <>
          <div className="flex flex-wrap gap-1.5">
            {ANSWER_CHOICES.map(letter => (
              <Button
                key={letter}
                aria-pressed={letter === choice}
                className="min-w-11 aria-pressed:border-violet aria-pressed:bg-violet/15"
                onClick={() => {
                  touch(fresh => ({ ...fresh, choice: true }))
                  setChoice(letter)
                  setChoiceFeedback(letter === expectedChoice ? 'Acertou!' : 'Errou.')
                }}
              >
                {letter}
              </Button>
            ))}
          </div>
          {/* Revelar só a resposta (a letra ou o gabarito) NÃO é ajuda: não grava nada. Ajuda de solução é abrir a solução
              completa, por "Pedir dica" (decisão de produto, PR37). */}
          <Button variant="ghost" aria-expanded={revealed} aria-controls={answerId} onClick={() => {
            setTapped(true)
            setRevealed(true)
          }}>
            Ver resposta
          </Button>
          <div role="status" className="space-y-1 text-body-sm text-ink">
            {/* o retorno esmaece ao chegar, também a cada alternativa nova (PR5b) */}
            {choiceFeedback && <p key={choice} className="animate-feedback">{choiceFeedback}</p>}
            <Collapse open={revealed} animate={tapped} keep>
              <p id={answerId} className="wrap-anywhere">{revealed && <>Resposta: {expectedChoice}</>}</p>
            </Collapse>
          </div>
        </>
      ) : (
        <>
          {many && (
            <p className="text-label leading-relaxed text-faint">
              Cada item é conferido separadamente. {checkable.length < items.length && 'Nos itens sem campo (demonstração, construção, texto livre), o Atlas só mostra a solução e não julga.'}
            </p>
          )}
          <div className={cn(many && 'space-y-3')}>
            {items.map((item, i) => {
              const check = at(checks, i)
              const isClaimed = !!at(claimed, i)
              const feedback = feedbackOf(check, isClaimed, problem.solutionKind)
              const canClaim = !isClaimed && (check?.status === 'nao-bateu' || check?.status === 'manual')
              const label = item.label ? `${item.label})` : ''
              const claimButton = canClaim && (
                <Button variant="ghost" className="h-auto min-h-10 py-1.5" onClick={() => claim(i)}>
                  {claimButtonLabel(problem.solutionKind)}
                </Button>
              )
              if (item.proof) {
                return (
                  <p key={i} role="group" aria-label={`Item ${item.label}`} className="text-body-sm leading-relaxed text-mute">
                    <span className="font-mono text-ink">{label}</span> {item.note ?? 'Sem campo de resposta (demonstração, construção ou texto livre). Compare com a solução.'}
                  </p>
                )
              }
              return (
                <div key={i} role="group" aria-label={many ? `Item ${item.label}` : undefined} className="space-y-2">
                  <form className="space-y-2" onSubmit={event => { event.preventDefault(); submit(i) }}>
                    <label className="block">
                      <span className="mb-1.5 block text-body-sm text-mute">
                        {many
                          ? <><span className="font-mono text-ink">{label}</span>{item.ask ? ` ${item.ask}` : ''}</>
                          : `Sua resposta${item.ask ? `: ${item.ask}` : ''}`}
                      </span>
                      <input
                        className={inputClass}
                        value={at(values, i) ?? ''}
                        autoComplete="off"
                        onChange={event => edit(i, event.target.value)}
                      />
                    </label>
                    {item.disputed && (
                      <p className="text-label leading-relaxed text-faint">
                        O aviso desta questão diz que a solução oficial tem erro: o Atlas só confirma o que bate com o gabarito oficial.
                      </p>
                    )}
                    <Button type="submit" disabled={!(at(values, i) ?? '').trim()}>Conferir</Button>
                  </form>
                  {many ? (
                    <p role="status" className="text-body-sm text-ink">{feedback && <span key={feedback} className="inline-block animate-feedback">{feedback}</span>}</p>
                  ) : (
                    // um item só: o retorno e a resposta revelada ficam no mesmo aviso, como sempre foi
                    <div role="status" className="space-y-1 text-body-sm text-ink">
                      {feedback && <p key={feedback} className="animate-feedback">{feedback}</p>}
                      <Collapse open={revealed} animate={tapped} keep>
                        <p id={answerId} className="wrap-anywhere">{revealed && <>Resposta: {reveal[0]}</>}</p>
                      </Collapse>
                    </div>
                  )}
                  {claimButton}
                  {isClaimed && (
                    <Button variant="ghost" className="h-auto min-h-10 py-1.5" onClick={() => setClaimed(list => patch(list, i, false))}>
                      Desfazer a marcação
                    </Button>
                  )}
                </div>
              )
            })}
          </div>
          {/* Revelar só a resposta NÃO é ajuda: não grava nada. */}
          <Button variant="ghost" aria-expanded={revealed} aria-controls={answerId} onClick={() => {
            setTapped(true)
            setRevealed(true)
          }}>
            Ver resposta
          </Button>
          {many && (
            <div role="status" className="text-body-sm text-ink">
              <Collapse open={revealed} animate={tapped} keep>
                <ul id={answerId} className="space-y-0.5 wrap-anywhere">
                  {revealed && reveal.map(line => <li key={line}>{line}</li>)}
                </ul>
              </Collapse>
            </div>
          )}
          {hasSolution && (helpOpen ? helpNote : solutionOpen ? (
            <div className="space-y-1">
              {/* só a abertura que veio de os campos terem sido preenchidos fica depois de apagar um campo; abrir pelo atalho de quem já
                  tinha tentativa não vira permanente: se o único registro for desfeito, a solução volta a ficar fechada */}
              <ProblemSolution problem={problem} onOpened={() => {
                if (!eligible) return
                setOpened(true)
                if (freshEligible) touch(fresh => ({ ...fresh, opened: true }))
              }} />
              <p className="text-label leading-relaxed text-faint">
                Depois de responder, conferir a solução não conta como ajuda. Antes de responder, a solução só vem por “Pedir dica”.
              </p>
            </div>
          ) : (
            <p className="text-label leading-relaxed text-faint">
              A solução abre como conferência quando você preenche todos os itens com resposta e usa “Conferir” em cada um (não precisa acertar). Antes disso, só por “Pedir dica”.
            </p>
          ))}
        </>
      )}
    </div>
  )
}
