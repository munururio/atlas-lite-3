import { ArrowDown, ArrowLeft, ArrowRight } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import resolverArt from '../assets/resolver.svg'
import { BankBoundary } from '../components/BankBoundary'
import { DifficultyDots } from '../components/OlympicItems'
import { minutesLabel } from '../components/PlanItems'
import { ProblemWorkspace } from '../components/ProblemWorkspace'
import { canNudge, isSessionProblem, NudgeGroup, problemIdOf, sessionTaskHref } from '../components/SessionProblem'
import { Button } from '../components/ui'
import { BAND_LABEL } from '../curriculum/evidence'
import { HELP_LABEL, isAnswerless, problemLabel } from '../curriculum/olympic'
import { skillById } from '../curriculum/skills'
import { cn } from '../lib/cn'
import { useEditing } from '../lib/keyboard'
import { useGoBack } from '../lib/nav'
import { nextAction } from '../lib/nextAction'
import { BACK_LABEL, contextOf, contextPath, problemHref } from '../lib/problemRoute'
import { usePlans } from '../planner/plans'
import { useBank } from '../state/bank'
import { useOlympic } from '../state/olympic'

export default function ProblemPage() {
  // um problema, um estado: trocar de problema ("Próximo da sessão") recomeça a tela, sem depender de quem a monta
  const { problemId = '' } = useParams()
  return (
    <BankBoundary fullPage>
      <ProblemPageContent key={problemId} />
    </BankBoundary>
  )
}

/**
 * O espaço de resolução em tela própria (PR4a, decisão D2): a mesma tela para o problema vindo de Hoje, de Treinar ou
 * da Habilidade. "Voltar" devolve o contexto; vindo da sessão de hoje, depois de registrar (ou pausar) vem o
 * "Próximo da sessão". Uma ação principal por vez: antes do registro, o atalho até ele; depois, seguir em frente.
 */
function ProblemPageContent() {
  // o plano só serve ao problema aberto pela sessão de hoje ("Próximo da sessão", o andamento, trocar o problema):
  // aberto pelo Treinar ou pela Habilidade, a tela não calcula o plano
  const [params] = useSearchParams()
  return contextOf(params).from === 'hoje' ? <FromTodaySession /> : <ProblemScreen />
}

function FromTodaySession() {
  const plans = usePlans()
  return <ProblemScreen action={nextAction(plans)} />
}

function ProblemScreen({ action }: { action?: ReturnType<typeof nextAction> }) {
  const { problemId = '' } = useParams()
  const [params] = useSearchParams()
  const context = contextOf(params)
  const navigate = useNavigate()
  const goBack = useGoBack(contextPath(context))
  const bank = useBank()
  const { problems, attempts, inProgress } = useOlympic()
  const registerId = `registro-${useId().replace(/:/g, '')}`
  const titleRef = useRef<HTMLHeadingElement>(null)

  const problem = problems.find((p) => p.id === problemId)
  const classification = bank.classifications.find((c) => c.id === problemId)
  const session = action?.kind === 'session' ? action : undefined
  const isThis = (t: Parameters<typeof isSessionProblem>[0]) => isSessionProblem(t) && problemIdOf(t) === problemId
  const task = session?.session.tasks.find(isThis)
  const next = session?.pending.find((t) => !isThis(t))

  // "fez algo" nesta visita: uma tentativa ou uma pausa a mais (o "Desfazer" volta ao começo)
  const mine = attempts.filter((a) => a.problemId === problemId).length
  const signature = mine + (inProgress[problemId]?.pauses.length ?? 0)
  const [baseline] = useState(signature)
  const acted = signature > baseline || !!task?.done

  // sair uma vez só (o pedido de troca e a saída da sessão podem chegar juntos)
  const leaving = useRef(false)
  const leave = () => {
    if (leaving.current) return
    leaving.current = true
    goBack()
  }
  // o problema saiu da sessão sem ser feito (trocado, ou o pedido foi desfeito): a tela volta à sessão, como o painel
  // de antes fechava sozinho. Depois de registrar ou pausar aqui, a tela fica (o 2º toque é nela), mesmo se o plano
  // tirar o problema da sessão (numa sessão adiantada, por exemplo)
  const wasInSession = useRef(false)
  useEffect(() => {
    if (task) wasInSession.current = true
    else if (wasInSession.current && !acted) leave()
  })

  // quem chega pelo teclado continua do título do problema (o próximo Tab entra na tela)
  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true })
  }, [problemId])

  // a barra fixa some quando o bloco de registro está à vista (o atalho seria repetido)
  const [registerVisible, setRegisterVisible] = useState(false)
  useEffect(() => {
    const target = document.getElementById(registerId)
    if (!target || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => setRegisterVisible(entry.isIntersecting), { rootMargin: '0px 0px -96px 0px' })
    observer.observe(target)
    return () => observer.disconnect()
  }, [registerId, problem?.id])

  // digitando a resposta num aparelho de toque, a barra fixa sai da frente do campo e do "Conferir" (volta ao terminar)
  const editing = useEditing()

  if (!problem) {
    return (
      <div className="mx-auto w-full max-w-[680px]">
        <BackButton label={BACK_LABEL[context.from]} onClick={goBack} />
        <p className="mt-8 text-body-lg text-mute">Este problema não está mais no banco.</p>
      </div>
    )
  }

  const label = problemLabel(problem)
  const planned = task?.problem
  const band = planned?.band ?? classification?.band
  const minutes = task?.minutes ?? classification?.minutes
  const skill = skillById.get(problem.skills[0])
  const canRegister = !isAnswerless(problem)
  const goNext = () => {
    if (!next) return leave()
    leaving.current = true
    navigate(isSessionProblem(next) ? problemHref(problemIdOf(next), { from: 'hoje' }) : sessionTaskHref(next), { replace: true })
  }
  const toRegister = () => {
    const target = document.getElementById(registerId)
    target?.scrollIntoView({ block: 'start' })
    target?.focus({ preventScroll: true })
  }
  const showBar = acted || (canRegister && !registerVisible)

  return (
    <div className="mx-auto w-full max-w-[680px]">
      <div className="flex h-12 items-center justify-between gap-3">
        <BackButton label={BACK_LABEL[context.from]} onClick={goBack} />
        {session && session.session.tasks.length > 0 && (
          <span className="shrink-0 rounded-full border border-line px-3 py-1 text-label text-mute tabular">
            Sessão · {session.done.length} de {session.session.tasks.length}
          </span>
        )}
      </div>

      <section aria-label={label} className="mt-4">
        {/* o cartão tocado no Treinar ou na habilidade cresce até aqui (lib/motion, `morph`) */}
        <header data-morph-target="" className="relative overflow-hidden rounded-card border border-line/60 bg-surface p-5 shadow-card md:p-7">
          {/* brilho discreto atrás da ilustração: só decoração */}
          <span aria-hidden className="pointer-events-none absolute -right-16 -top-20 size-64 rounded-full bg-violet/15 blur-3xl" />
          <div className="relative flex items-start gap-4">
            <div className="min-w-0 flex-1">
              {skill && <p className="text-body-sm font-semibold text-violet-soft">{skill.name}</p>}
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-label text-faint">
                {band && <span className="rounded-full border border-violet/50 px-2 py-0.5 text-caption-lg text-ink">{BAND_LABEL[band]}</span>}
                {minutes !== undefined && <span className="font-mono tabular">~{minutesLabel(minutes)}</span>}
                <DifficultyDots value={problem.difficulty} />
              </div>
            </div>
            <img src={resolverArt} alt="" width={240} height={180} draggable={false} className="-mr-3 -mt-3 w-[136px] shrink-0 select-none md:w-[208px]" />
          </div>
          <h1
            ref={titleRef}
            tabIndex={-1}
            className="relative mt-3 font-display text-heading-md font-bold leading-[1.15] tracking-[-0.02em] text-balance text-ink focus:outline-none md:text-heading-lg"
          >
            {label}
          </h1>
          {planned?.why && <p className="relative mt-3 text-body-sm leading-relaxed text-mute">{planned.why}</p>}
          {planned?.offerHelp && !task?.done && (
            <p className="relative mt-2 text-body-sm leading-relaxed text-violet-soft">
              Em andamento há 3 sessões ou mais: se quiser, peça a próxima ajuda ({HELP_LABEL[planned.offerHelp]}). Bater o tempo não é falha.
            </p>
          )}
        </header>

        <div className="mt-8">
          <ProblemWorkspace
            problem={problem}
            registerId={registerId}
            extra={task && session && canNudge(task, session.isToday, !!inProgress[problemId]) ? <NudgeGroup task={task} onAsked={leave} /> : undefined}
          />
        </div>
      </section>

      {showBar && (
        // ocupa a reserva do fim da página (AppShell): no fim da rolagem, encosta no fim da tela, com o inset uma vez só
        <div
          inert={editing}
          data-editing={editing || undefined}
          className={cn(
            'sticky bottom-0 z-20 -mx-5 mt-8 -mb-[calc(env(safe-area-inset-bottom)+var(--spacing-page-end))] px-5 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3 transition-[transform,translate,scale,opacity] duration-200 ease-out md:-mx-10 md:px-10',
            editing && 'pointer-events-none translate-y-full opacity-0',
          )}
        >
          {/* fundo que some para cima: o conteúdo passa por baixo sem corte seco */}
          <span aria-hidden className="pointer-events-none absolute inset-0 bg-linear-to-t from-canvas from-60% to-transparent" />
          <div className="relative">
            {!acted ? (
              <Button variant="primary" size="lg" className="w-full" onClick={toRegister}>
                Registrar como foi
                <ArrowDown size={18} aria-hidden />
              </Button>
            ) : context.from === 'hoje' && next ? (
              <Button variant="primary" size="lg" className="w-full" onClick={goNext} aria-label={`Próximo da sessão: ${next.title}`}>
                Próximo da sessão
                <ArrowRight size={18} aria-hidden />
              </Button>
            ) : (
              <Button variant="primary" size="lg" className="w-full" onClick={leave}>
                {context.from === 'hoje' ? 'Sessão concluída · voltar' : context.from === 'habilidade' ? 'Ver a habilidade' : 'Escolher outro problema'}
                <ArrowRight size={18} aria-hidden />
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn('-ml-2 inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-body font-semibold text-mute transition-colors hover:bg-white/[0.05] hover:text-ink')}
    >
      <ArrowLeft size={20} aria-hidden />
      {label}
    </button>
  )
}
