import { Collapse } from './Collapse'
import { CircleCheck, ExternalLink, Lightbulb, Pause, TriangleAlert } from 'lucide-react'
import { useId, useState, useSyncExternalStore, type FormEvent } from 'react'
import {
  ATTEMPT_LABEL,
  ATTEMPT_OPTIONS,
  attemptLabel,
  cleanTechniques,
  DIFFICULTY_LABEL,
  HELP_LABEL,
  HELP_LEVELS,
  helpAfterMissingIdea,
  helpSteps,
  isAnswerless,
  MAX_TECHNIQUE_LENGTH,
  MISSING_LABEL,
  MISSING_PIECES,
  moreHelp,
  nextHelp,
  problemLabel,
  solutionNoun,
  validateProblem,
  type Attempt,
  type AttemptResult,
  type HelpLevel,
  type MissingPiece,
  type OlympicProblem,
} from '../curriculum/olympic'
import { AREAS, SKILLS, skillById } from '../curriculum/skills'
import { cn } from '../lib/cn'
import { isFirstTry, theoryConsequence } from '../lib/missingText'
import { uid } from '../lib/text'
import { useBank } from '../state/bank'
import { useOlympic } from '../state/olympic'
import { dispatch, getState, type Action } from '../state/store'
import { ProblemText } from './ProblemText'
import { Sheet } from './Sheet'
import { TogglePill } from './SkillMeta'
import { toast } from './Toast'
import { Button, ChoiceGroup, Field, inputClass, Notice } from './ui'

const KNOWN = new Set(SKILLS.map((s) => s.id))

/** Dificuldade dentro do nível olímpico, em pontos. */
export function DifficultyDots({ value }: { value: OlympicProblem['difficulty'] }) {
  return (
    <span className="inline-flex items-center gap-1.5" title={DIFFICULTY_LABEL[value]}>
      <span className="inline-flex gap-0.5" aria-hidden>
        {[1, 2, 3, 4, 5].map((n) => (
          <span key={n} className={cn('size-1.5 rounded-full', n <= value ? 'bg-violet-soft' : 'bg-line')} />
        ))}
      </span>
      <span className="text-label text-faint">{DIFFICULTY_LABEL[value]}</span>
    </span>
  )
}

/**
 * Aviso de curadoria da fonte (`warning` do banco), como "Anulada pela banca". Fica sempre à vista, no
 * cartão e onde a questão é estudada, e não diz qual é a resposta nem julga nada sozinho.
 */
export function ProblemWarning({ problem }: { problem: Pick<OlympicProblem, 'warning'> }) {
  if (!problem.warning) return null
  return (
    <Notice tone="warning" role="note" aria-label="Aviso sobre a questão">
      <TriangleAlert size={16} className="mt-0.5 shrink-0 text-warn" aria-hidden />
      <p className="min-w-0 wrap-anywhere">{problem.warning}</p>
    </Notice>
  )
}

export function ProblemLink({ problem }: { problem: OlympicProblem }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2">
      {problem.content && <span className="text-label text-faint">{problem.content.credit}</span>}
      <a
        href={problem.url}
        target="_blank"
        rel="noopener noreferrer"
        className={cn('inline-flex h-10 items-center gap-1.5 text-body-sm', problem.content
          ? 'text-mute underline underline-offset-2 hover:text-ink'
          : 'rounded-full border border-line px-3 text-ink hover:border-violet/50')}
      >
        {problem.content ? 'Ver referência oficial' : 'Abrir a prova'}
        <ExternalLink size={14} aria-hidden />
        <span className="sr-only"> (abre em nova aba)</span>
      </a>
    </div>
  )
}

export function ProblemSolution({ problem, recordHelp = false, onOpened }: {
  problem: OlympicProblem
  recordHelp?: boolean
  /** Chamado na primeira abertura como conferência (sem ajuda gravada). */
  onOpened?: () => void
}) {
  const solutionId = useId()
  const [open, setOpen] = useState(false)
  // aberta ou fechada por um toque, a solução abre e recolhe como accordion (Collapse)
  const [touched, setTouched] = useState(false)
  // o conteúdo só existe aberta (e enquanto recolhe); a região fica no documento, escondida, para o aria-controls
  const [mounted, setMounted] = useState(false)
  if (open && !mounted) setMounted(true)
  const solutionName = solutionNoun(problem)
  const label = `${recordHelp ? 'Abrir' : 'Conferir'} ${solutionName}`
  const markViewed = () => {
    if (recordHelp) dispatch({ type: 'useHelp', problemId: problem.id, help: 'solucao' })
    else onOpened?.()
  }
  const controlClass = cn('inline-flex min-h-10 items-center gap-1.5 rounded-full px-3 text-left text-body-sm', recordHelp
    ? 'border border-line text-ink hover:border-violet/50'
    : 'text-mute underline-offset-2 hover:text-ink hover:underline')
  const localSolution = problem.content?.solution
  const isAtlasSolution = problem.solutionKind === 'atlas'
  if (localSolution) return (
    <div className="w-full min-w-0">
      <button
        type="button"
        className={controlClass}
        aria-expanded={open}
        aria-controls={solutionId}
        onClick={() => {
          if (!open) markViewed()
          setTouched(true)
          setOpen(!open)
        }}
      >
        {open ? 'Ocultar a solução' : label}
      </button>
      <Collapse open={open} animate={touched} keep onClosed={() => setMounted(false)} className="pt-2">
        <div id={solutionId} role="region" aria-label={isAtlasSolution ? 'Solução produzida pelo Atlas' : 'Solução'} className="rounded-xl bg-raised p-3">
          {(open || mounted) && (
            <>
              {isAtlasSolution && (
                <p className="mb-2 text-label font-medium text-faint">Solução produzida pelo Atlas</p>
              )}
              <ProblemText text={localSolution} figures={problem.content?.figures} />
              <ProblemLink problem={problem} />
            </>
          )}
        </div>
      </Collapse>
    </div>
  )
  if (!problem.solutionUrl) return null
  return (
    <a
      href={problem.solutionUrl}
      target="_blank"
      rel="noopener noreferrer"
      onClick={markViewed}
      // o clique do meio abre o link em outra aba sem passar por onClick: é uma abertura real, igual ao clique normal
      onAuxClick={(event) => { if (event.button === 1) markViewed() }}
      className={controlClass}
    >
      {label}
      <ExternalLink size={14} aria-hidden />
      <span className="sr-only"> (abre em nova aba)</span>
    </a>
  )
}

// ── Registro da tentativa (plano D2 e D9) ─────────────────────────────────

/*
 * A última tentativa registrada nesta aba, para o 2º toque opcional. Fica fora dos
 * componentes porque, ao resolver sozinho, o próximo desafio da habilidade troca e o
 * cartão de quem registrou sai da tela; a pergunta opcional continua onde está.
 */
let lastRecorded: string | undefined
const followUpListeners = new Set<() => void>()
const setLastRecorded = (id: string | undefined) => {
  lastRecorded = id
  followUpListeners.forEach((l) => l())
}
const subscribeFollowUp = (l: () => void) => {
  followUpListeners.add(l)
  return () => followUpListeners.delete(l)
}
const useLastRecorded = () => useSyncExternalStore(subscribeFollowUp, () => lastRecorded)

const optionClass =
  'min-h-12 rounded-2xl border border-border-control/60 bg-surface px-3.5 py-2.5 text-left text-body-sm leading-tight text-ink transition-[transform,translate,scale,background-color,border-color] duration-150 hover:border-violet/60 hover:bg-raised active:scale-[0.98]'
/** D3: com toda a conferência batendo, "Resolvi sozinho" fica em destaque, sem ser escolhido por você. */
const highlightedClass = 'border-violet bg-violet/15 font-semibold ring-1 ring-violet/40'

const pausesLabel = (n: number) => (n === 1 ? 'pausado 1 vez' : `pausado ${n} vezes`)

/** "Pedir dica": dica 1, dica 2 e, por último, a solução oficial. Sem dica confiável, vai direto à solução. */
function HelpBox({ problem, seen }: { problem: OlympicProblem; seen: HelpLevel | undefined }) {
  const [offerSolution, setOfferSolution] = useState(false)
  const steps = helpSteps(problem)
  const next = nextHelp(problem, seen)
  if (!steps.length) return null
  const shownHints = (problem.hints ?? []).filter((_, i) => seen && HELP_LEVELS.indexOf(seen) >= i)
  const askHint = () => {
    if (next === 'solucao') setOfferSolution(true)
    else if (next) dispatch({ type: 'useHelp', problemId: problem.id, help: next })
  }
  const solutionSeen = seen === 'solucao'
  const solutionName = solutionNoun(problem)
  return (
    <div className="space-y-2">
      {shownHints.map((hint, i) => (
        <p key={hint} className="rounded-2xl bg-violet/10 px-3 py-2 text-body-sm leading-relaxed text-ink">
          <span className="text-faint">Dica {i + 1}: </span>
          {hint}
        </p>
      ))}
      {solutionSeen || (offerSolution && next === 'solucao') ? (
        <div className="space-y-2">
          <p className="text-label leading-relaxed text-faint">
            {solutionSeen ? 'Com a solução vista, a tentativa conta como com apoio.' : problem.hints?.length
              ? `As dicas acabaram: a próxima ajuda é ${solutionName}.`
              : `Este problema ainda não tem dica conferida: a ajuda é ${solutionName}.`}
          </p>
          <div className="flex flex-wrap gap-2">
            <ProblemSolution problem={problem} recordHelp />
            {!solutionSeen && (
              <button type="button" onClick={() => setOfferSolution(false)} className="h-10 rounded-full px-3 text-body-sm text-faint hover:text-mute">
                Agora não
              </button>
            )}
          </div>
        </div>
      ) : (
        next && (
          <button type="button" onClick={askHint} className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line px-3 text-body-sm text-mute hover:border-violet/50 hover:text-ink">
            <Lightbulb size={14} aria-hidden />
            {next === 'dica-2' ? 'Pedir a dica 2' : 'Pedir dica'}
          </button>
        )
      )}
    </div>
  )
}

/**
 * Registrar uma tentativa em 1 toque: as cinco opções de D2 e "Pausar". A ajuda pedida
 * vai junto sozinha; as perguntas depois do toque são opcionais (`AttemptFollowUp`).
 */
export function AttemptButtons({ problem, highlightSolo = false }: {
  problem: OlympicProblem
  /** a conferência bateu em tudo (D3): só destaca "Resolvi sozinho"; nada é marcado nem gravado por isso */
  highlightSolo?: boolean
}) {
  const { inProgress } = useOlympic()
  const open = inProgress[problem.id]
  const help = open?.help
  // cada registro começa uma rodada nova: a oferta da solução não fica aberta de uma para outra
  const [round, setRound] = useState(0)
  const record = (result: AttemptResult) => {
    const previous = getState().olympic?.inProgress?.[problem.id]
    const attempt: Attempt = { id: uid('at'), problemId: problem.id, at: new Date().toISOString(), result }
    dispatch({ type: 'recordAttempt', attempt })
    const saved = getState().olympic?.attempts.find((a) => a.id === attempt.id) ?? attempt
    setLastRecorded(attempt.id)
    setRound((n) => n + 1)
    toast(`${attemptLabel(saved)} · registrado`, {
      label: 'Desfazer',
      onAction: () => {
        dispatch({ type: 'removeAttempt', attemptId: attempt.id, inProgress: previous })
        if (lastRecorded === attempt.id) setLastRecorded(undefined)
      },
    })
  }
  const pause = () => {
    dispatch({ type: 'pauseProblem', problemId: problem.id })
    const pausedAt = getState().olympic?.inProgress?.[problem.id]?.pauses.at(-1)
    if (!pausedAt) return
    toast('Pausado · continua na próxima sessão', {
      label: 'Desfazer',
      // desfaz só esta pausa: a ajuda vista depois dela continua registrada
      onAction: () => dispatch({ type: 'undoPause', problemId: problem.id, pausedAt }),
    })
  }
  // questão anulada: só consulta. Nenhum botão que prometa progresso, e nada do que se faz nela conta para o nível
  if (isAnswerless(problem)) {
    return (
      <p className="rounded-2xl border border-line px-3 py-2 text-body-sm leading-relaxed text-mute">
        Só consulta: esta questão foi anulada e não conta para o seu nível, faixa, histórico nem plano.
      </p>
    )
  }
  // depois de qualquer ajuda, "sozinho" não é verdade: a opção some e "com dica" diz qual
  const options = ATTEMPT_OPTIONS.filter((result) => !(help && result === 'sozinho'))
  return (
    <div className="space-y-3">
      {/* por problema e por rodada: a oferta da solução não passa para o próximo desafio */}
      <HelpBox key={`${problem.id}:${round}`} problem={problem} seen={help} />
      {open && open.pauses.length > 0 && (
        <p className="text-label text-faint">
          Em andamento · {pausesLabel(open.pauses.length)} · desde {new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short' }).format(new Date(open.pauses[0]))}
        </p>
      )}
      <div role="group" aria-label={`Registrar tentativa: ${problemLabel(problem)}`} className="grid grid-cols-2 gap-1.5">
        {options.map((result) => (
          <button
            key={result}
            type="button"
            onClick={() => record(result)}
            data-highlight={result === 'sozinho' && highlightSolo ? 'true' : undefined}
            className={cn(optionClass, result === 'sozinho' && highlightSolo && highlightedClass)}
          >
            {result === 'com-dica' && help ? attemptLabel({ result, help }) : ATTEMPT_LABEL[result]}
          </button>
        ))}
        <button type="button" onClick={pause} className={cn(optionClass, 'inline-flex items-center gap-1.5 text-faint')}>
          <Pause size={14} aria-hidden />
          Pausar
        </button>
      </div>
    </div>
  )
}

/**
 * O 2º toque, sempre opcional, sobre a última tentativa registrada: "o que faltou?"
 * quando não foi "sozinho"; "técnicas que usei" depois de "sozinho". Com `problemId`,
 * só aparece para aquele problema.
 */
export function AttemptFollowUp({ problemId }: { problemId?: string }) {
  const id = useLastRecorded()
  const { attempts, problems } = useOlympic()
  const attempt = id ? attempts.find((a) => a.id === id) : undefined
  const problem = attempt && problems.find((p) => p.id === attempt.problemId)
  if (!attempt || !problem || (problemId && attempt.problemId !== problemId)) return null
  return <FollowUpCard key={attempt.id} attempt={attempt} problem={problem} />
}

/** O que muda com cada resposta de "o que faltou?" (plano D9), dito na hora. A de "Teoria" segue D11 (`missingText.ts`). */
const AFTER_MISSING: Record<Exclude<MissingPiece, 'ideia' | 'teoria'>, string> = {
  conta: 'Nada muda na faixa. Se você achou o caminho, isso já contou como estratégia.',
  tempo: 'Nada muda. Na próxima, vale usar "Pausar": o problema continua na sessão seguinte.',
}

/**
 * Depois de "faltou a ideia" (D9): a dica 1, depois a dica 2 e só então a solução oficial;
 * sem dica confiável, direto a solução. A ajuda vista deixa o problema em andamento: a
 * nova tentativa pode ser agora ou na próxima sessão, e nunca conta como resolução independente.
 */
function IdeaHelp({ attempt, problem }: { attempt: Attempt; problem: OlympicProblem }) {
  const { inProgress } = useOlympic()
  const open = inProgress[problem.id]
  const seen = moreHelp(attempt.help, open?.help)
  const next = helpAfterMissingIdea(problem, attempt, open)
  const solutionName = solutionNoun(problem)
  const shown = (problem.hints ?? []).filter((_, i) => seen && HELP_LEVELS.indexOf(seen) >= i)
  if (attempt.missing !== 'ideia' || (!next && !shown.length && seen !== 'solucao')) return null
  return (
    <div role="group" aria-label="Ajuda para a ideia" className="space-y-2">
      {shown.map((hint, i) => (
        <p key={hint} className="rounded-2xl bg-violet/10 px-3 py-2 text-body-sm leading-relaxed text-ink">
          <span className="text-faint">Dica {i + 1}: </span>
          {hint}
        </p>
      ))}
      {next && next !== 'solucao' && (
        <>
          <p className="text-label leading-relaxed text-faint">
            {next === 'dica-1'
              ? 'Antes da solução, a dica 1 (a técnica). Tente de novo com ela, agora ou na próxima sessão.'
              : 'Se ainda travar: a dica 2 (a observação-chave). A solução só vem depois dela.'}
          </p>
          <button
            type="button"
            onClick={() => dispatch({ type: 'useHelp', problemId: problem.id, help: next })}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line px-3 text-body-sm text-ink hover:border-violet/50"
          >
            <Lightbulb size={14} aria-hidden />
            {next === 'dica-1' ? 'Ver a dica 1' : 'Ver a dica 2'}
          </button>
        </>
      )}
      {(next === 'solucao' || seen === 'solucao') && (problem.content?.solution || problem.solutionUrl) && (
        <>
          <p className="text-label leading-relaxed text-faint">
            {seen === 'solucao'
              ? 'Solução vista: vale anotar a ideia em poucas linhas.'
              : problem.hints?.length
                ? `As dicas acabaram: agora, ${solutionName}. Vale anotar a ideia em poucas linhas.`
                : `Este problema ainda não tem dica conferida: a ajuda é ${solutionName}.`}
          </p>
          <ProblemSolution problem={problem} recordHelp />
        </>
      )}
    </div>
  )
}

/**
 * O retorno do registro, curto: o que ficou gravado, e de qual problema. Só um esmaecer rápido ao aparecer (PR5b), sem
 * deslocamento nem rolagem animada.
 */
const FollowUpHeader = ({ attempt, problem }: { attempt: Attempt; problem: OlympicProblem }) => (
  <div key={attempt.id} className="flex animate-feedback items-start gap-2">
    <CircleCheck size={18} className="mt-px shrink-0 text-success" aria-hidden />
    <p className="min-w-0 text-body-sm leading-snug">
      <span className="font-semibold text-ink">Registrado: {attemptLabel(attempt)}</span>
      <span className="block text-label text-faint">{problemLabel(problem)}</span>
    </p>
  </div>
)

function FollowUpCard({ attempt, problem }: { attempt: Attempt; problem: OlympicProblem }) {
  const [picked, setPicked] = useState<string[]>(attempt.techniques ?? [])
  const [other, setOther] = useState('')
  // "que ajuda?" só quando o app não registrou a ajuda pelo "Pedir dica"; fica aberta para corrigir
  const [askHelp] = useState(attempt.result === 'com-dica' && !attempt.help)
  const { attempts } = useOlympic()
  const close = () => setLastRecorded(undefined)
  // D11: só problema inédito dá o sinal de "faltou teoria"
  const bank = useBank()
  const firstTry = isFirstTry(attempt, attempts, bank.classifications)
  const amend = (patch: Omit<Extract<Action, { type: 'amendAttempt' }>, 'type' | 'attemptId'>) =>
    dispatch({ type: 'amendAttempt', attemptId: attempt.id, ...patch })

  if (attempt.result === 'sozinho') {
    const suggested = cleanTechniques([...(problem.techniques ?? []), ...picked])
    const toggle = (t: string) => setPicked((list) => (list.includes(t) ? list.filter((x) => x !== t) : [...list, t]))
    const save = (event: FormEvent) => {
      event.preventDefault()
      const techniques = cleanTechniques([...picked, ...other.split(',')])
      amend({ techniques: techniques.length ? techniques : null })
      if (techniques.length) toast('Técnicas anotadas')
      close()
    }
    return (
      <form onSubmit={save} aria-label="Técnicas que usei" className="mt-3 space-y-3 rounded-2xl border border-line/80 bg-raised p-4">
        <FollowUpHeader attempt={attempt} problem={problem} />
        <p className="text-body-sm text-mute">
          Técnicas que usei <span className="text-faint">· opcional</span>
        </p>
        {suggested.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {suggested.map((t) => (
              <TogglePill key={t} pressed={picked.includes(t)} onClick={() => toggle(t)}>
                {t}
              </TogglePill>
            ))}
          </div>
        )}
        <Field label="Outra (opcional, separadas por vírgula)">
          <input value={other} onChange={(e) => setOther(e.target.value)} maxLength={MAX_TECHNIQUE_LENGTH * 2} className={inputClass} />
        </Field>
        <p className="text-label leading-relaxed text-faint">Só as técnicas que você marcar contam como suas.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary">
            Salvar
          </Button>
          <Button onClick={close}>Pular</Button>
        </div>
      </form>
    )
  }

  return (
    // D1: o 2º toque continua opcional, mas em destaque logo depois do registro ("Teoria" é a primeira opção)
    <div role="group" aria-label="O que faltou" className="mt-3 space-y-3 rounded-2xl border border-violet/50 bg-violet/10 p-4">
      <FollowUpHeader attempt={attempt} problem={problem} />
      <p className="border-t border-violet/25 pt-3">
        <span className="font-display text-heading-xs font-bold text-ink">O que faltou?</span> <span className="text-body-sm text-faint">· opcional</span>
      </p>
      <div className="flex flex-wrap gap-2">
        {MISSING_PIECES.map((piece) => (
          <TogglePill key={piece} pressed={attempt.missing === piece} onClick={() => amend({ missing: attempt.missing === piece ? null : piece })}>
            {MISSING_LABEL[piece]}
          </TogglePill>
        ))}
      </div>
      {attempt.missing && attempt.missing !== 'ideia' && (
        <p className="text-label leading-relaxed text-mute">
          {attempt.missing === 'teoria' ? theoryConsequence({ result: attempt.result, help: attempt.help, firstTry }) : AFTER_MISSING[attempt.missing]}
        </p>
      )}
      <IdeaHelp attempt={attempt} problem={problem} />
      {askHelp && (
        <>
          <p className="text-body-sm text-mute">
            Que ajuda? <span className="text-faint">· opcional</span>
          </p>
          <div className="flex flex-wrap gap-2">
            {HELP_LEVELS.map((level) => (
              <TogglePill
                key={level}
                pressed={attempt.help === level}
                onClick={() => amend({ help: attempt.help === level ? null : level })}
              >
                {level === 'solucao' ? 'parte da solução' : HELP_LABEL[level]}
              </TogglePill>
            ))}
          </div>
        </>
      )}
      <Button onClick={close}>{attempt.missing || (attempt.result === 'com-dica' && attempt.help) ? 'Pronto' : 'Pular'}</Button>
    </div>
  )
}

function SkillChecklist({ label, selected, onToggle, exclude = [] }: { label: string; selected: string[]; onToggle: (id: string) => void; exclude?: string[] }) {
  return (
    <fieldset>
      <legend className="mb-2 block text-body-sm text-mute">{label}</legend>
      <div className="max-h-56 space-y-3 overflow-y-auto rounded-2xl border border-line bg-raised p-3">
        {AREAS.map((area) => (
          <div key={area.id}>
            <p className="mb-1 text-caption-lg uppercase tracking-[0.08em] text-faint">{area.name}</p>
            {SKILLS.filter((s) => s.area === area.id && !exclude.includes(s.id)).map((skill) => (
              <label key={skill.id} className="flex min-h-9 cursor-pointer items-center gap-2.5 text-body text-mute">
                <input type="checkbox" checked={selected.includes(skill.id)} onChange={() => onToggle(skill.id)} className="size-4 shrink-0 accent-violet" />
                {skill.name}
              </label>
            ))}
          </div>
        ))}
      </div>
    </fieldset>
  )
}

/** Cadastrar um desafio: fonte, link e habilidades. Nada é inventado: sem link https, não entra. */
export function NewProblemSheet({
  open,
  onClose,
  skillId,
  ownEntry = false,
}: {
  open: boolean
  onClose: () => void
  skillId?: string
  /** o painel está na própria entrada do histórico (ver `NEW_PROBLEM_ENTRY`) */
  ownEntry?: boolean
}) {
  const empty = { competition: 'Olimpíada', year: '', level: '', phase: '', number: '', url: '', techniques: '' }
  const [fields, setFields] = useState(empty)
  const [skills, setSkills] = useState<string[]>(skillId ? [skillId] : [])
  const [requires, setRequires] = useState<string[]>([])
  const [difficulty, setDifficulty] = useState<'1' | '2' | '3' | '4' | '5'>('1')
  const [error, setError] = useState('')
  const set = (key: keyof typeof empty) => (e: { target: { value: string } }) => setFields((f) => ({ ...f, [key]: e.target.value }))
  const toggle = (list: string[], setList: (v: string[]) => void) => (id: string) =>
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id])

  const close = () => {
    setFields(empty)
    setSkills(skillId ? [skillId] : [])
    setRequires([])
    setDifficulty('1')
    setError('')
    onClose()
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const result = validateProblem(
      {
        id: uid('ob'),
        source: { competition: fields.competition, year: Number(fields.year), level: fields.level, phase: fields.phase, number: fields.number },
        url: fields.url.trim(),
        skills,
        requires,
        difficulty: Number(difficulty),
        techniques: fields.techniques.split(',').map((t) => t.trim()),
      },
      'pessoal',
      KNOWN,
    )
    if (typeof result === 'string') {
      setError(result.replace(/^ob-[a-z0-9]+: /, ''))
      return
    }
    dispatch({ type: 'addProblem', problem: result })
    toast('Desafio cadastrado')
    close()
  }

  return (
    <Sheet open={open} onClose={close} title="Cadastrar desafio" ownEntry={ownEntry}>
      <form onSubmit={submit} className="space-y-5">
        <p className="text-body-sm leading-relaxed text-faint">
          Cadastre a referência e o link da prova para consultar o enunciado.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Competição">
            <input value={fields.competition} onChange={set('competition')} className={inputClass} required />
          </Field>
          <Field label="Ano">
            <input value={fields.year} onChange={set('year')} inputMode="numeric" placeholder="2019" className={inputClass} required />
          </Field>
          <Field label="Nível (opcional)">
            <input value={fields.level} onChange={set('level')} placeholder="Nível 2" className={inputClass} />
          </Field>
          <Field label="Fase (opcional)">
            <input value={fields.phase} onChange={set('phase')} placeholder="1ª fase" className={inputClass} />
          </Field>
        </div>
        <Field label="Questão">
          <input value={fields.number} onChange={set('number')} placeholder="12" className={inputClass} required />
        </Field>
        <Field label="Link da prova (https)">
          <input value={fields.url} onChange={set('url')} type="url" inputMode="url" placeholder="https://" className={inputClass} required />
        </Field>
        <SkillChecklist label="Habilidades que treina" selected={skills} onToggle={toggle(skills, setSkills)} />
        <SkillChecklist label="Exige também (opcional)" selected={requires} onToggle={toggle(requires, setRequires)} exclude={skills} />
        <ChoiceGroup
          label="Dificuldade dentro do nível olímpico"
          value={difficulty}
          options={(['1', '2', '3', '4', '5'] as const).map((v) => ({ value: v, label: `${v} · ${DIFFICULTY_LABEL[Number(v) as OlympicProblem['difficulty']]}` }))}
          onChange={setDifficulty}
        />
        <Field label="Técnicas (opcional, separadas por vírgula)">
          <input value={fields.techniques} onChange={set('techniques')} placeholder="paridade, casos" className={inputClass} />
        </Field>
        {error && (
          <p role="alert" className="text-body-sm text-violet-soft">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" size="lg" className="w-full">
          Cadastrar
        </Button>
      </form>
    </Sheet>
  )
}

/** Habilidades de um problema, em texto curto. */
export const skillNames = (ids: string[]) => ids.map((id) => skillById.get(id)?.name ?? id).join(', ')
