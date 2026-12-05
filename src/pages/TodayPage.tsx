import { BankStatus } from '../components/BankStatus'
import { Collapse, ExpandChevron } from '../components/Collapse'
import { useBank } from '../state/bank'
import { ArrowRight, ChevronRight, Compass, Info } from 'lucide-react'
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { Mascot } from '../components/Mascot'
import { AttemptFollowUp } from '../components/OlympicItems'
import { OrbitRing } from '../components/OrbitRing'
import { minutesLabel, PlanTaskRow, SchoolBlockRow } from '../components/PlanItems'
import { problemIdOf, ProblemTaskRow } from '../components/SessionProblem'
import { TogglePill } from '../components/SkillMeta'
import { KIND_META } from '../components/StudyMeta'
import { TODAY_COLUMNS, TODAY_FRAME, TodayHeader } from '../components/TodayHeader'
import { Button, ButtonLink, Card, Eyebrow, Notice, Page, Section, Skeleton } from '../components/ui'
import { BAND_LABEL } from '../curriculum/evidence'
import { STAGE_LABEL } from '../curriculum/knowledge'
import { UN_REASON_LABEL } from '../curriculum/select'
import { skillById } from '../curriculum/skills'
import { EXAM_TYPE_LABEL } from '../data/exams'
import { cn } from '../lib/cn'
import { formatToday } from '../lib/date'
import { daysBetween, formatDay, toDateKey, untilLabel } from '../lib/dateKey'
import { emptyStateAction, nextAction } from '../lib/nextAction'
import { etapaContext, etapasOf, type Etapa } from '../lib/roteiro'
import { presentPlannerMessage } from '../lib/plannerText'
import { exitThen } from '../lib/motion'
import { listPt } from '../lib/text'
import { problemHref } from '../lib/problemRoute'
import { useRemembered } from '../lib/viewMemory'
import { greetingFor, situationFrom } from '../planner/greeting'
import { usePlans, type Plans } from '../planner/plans'
import { DEFAULT_PREFERENCES, type MathSession, type PlannedTask } from '../planner/types'
import { progressOf, splitReviews, statusOf, useCatalog } from '../state/catalog'
import { useExams } from '../state/examStore'
import { usePlannerPreferences } from '../state/settingsStore'
import { useRoadmap, useSkills } from '../state/skills'
import { useAtlasState } from '../state/store'
import { setOnlyProblems, useTodayChoices } from '../state/today'

const EXAMS_ON_TODAY = 2

/** Bloco secundário: título pequeno, atalho à direita e conteúdo enxuto. */
function SecondarySection({ id, title, link, children }: { id: string; title: string; link: { to: string; label: string }; children: ReactNode }) {
  return (
    <Section
      heading={{ id, title }}
      action={
        <Link
          to={link.to}
          className="-mr-2 inline-flex h-10 items-center gap-0.5 rounded-full px-2 text-body-sm text-mute transition-colors hover:text-ink active:bg-white/[0.06] active:text-ink"
        >
          {link.label}
          <ChevronRight size={15} aria-hidden />
        </Link>
      }
    >
      {children}
    </Section>
  )
}

/**
 * Provas da escola em Hoje: só as que estão dentro da janela de preparação (Configurações → "Começa"). Fora dela,
 * nada aparece aqui; a Agenda continua com todas, a um toque.
 */
function UpcomingExams() {
  const exams = useExams()
  const prefs = usePlannerPreferences()
  const window = prefs.schoolWindowDays ?? DEFAULT_PREFERENCES.schoolWindowDays
  const today = toDateKey()
  const upcoming = exams.filter((e) => !e.done && e.date >= today && daysBetween(today, e.date) <= window)
  if (!upcoming.length) return null
  // várias provas no mesmo dia aparecem todas, mesmo passando do resumo
  const cut = upcoming[EXAMS_ON_TODAY - 1]?.date
  const next = upcoming.filter((e, i) => i < EXAMS_ON_TODAY || e.date === cut)

  return (
    <SecondarySection id="exams-heading" title="Provas" link={{ to: '/agenda', label: 'Agenda' }}>
      <ul>
        {next.map((exam, i) => {
          const days = daysBetween(today, exam.date)
          return (
            <li key={exam.id} className={cn(i > 0 && 'border-t border-line/60')}>
              <Link to={`/agenda?dia=${exam.date}`} className="flex min-h-11 items-center gap-3 px-1 py-1.5">
                <span className="min-w-0 flex-1 truncate text-body-lg text-ink">
                  {exam.subject}
                  <span className="text-faint"> · {EXAM_TYPE_LABEL[exam.type]}</span>
                </span>
                <span className={cn('shrink-0 font-mono text-label tabular', days <= 3 ? 'text-violet-soft' : 'text-faint')}>
                  {untilLabel(days)}
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </SecondarySection>
  )
}

/** Revisões em Hoje: só quando há alguma vencida. A fila completa fica em Aprender → Revisões. */
function Reviews() {
  const state = useAtlasState()
  const catalog = useCatalog()
  const { due } = splitReviews(state, catalog)
  if (!due.length) return null
  return (
    <SecondarySection id="reviews-heading" title="Revisões" link={{ to: '/revisao', label: 'Abrir' }}>
      <Link to="/revisao" className="flex min-h-11 items-center gap-2 px-1 py-1.5 text-body-lg">
        <span className="size-1.5 rounded-full bg-violet" aria-hidden />
        <span className="text-ink">{due.length === 1 ? '1 para revisar hoje' : `${due.length} para revisar hoje`}</span>
      </Link>
    </SecondarySection>
  )
}

/**
 * Ponto de partida, enquanto o Atlas não sabe o que você já conhece: logo abaixo do roteiro, com o que muda ao responder.
 * Sem ele, o plano segue a ordem recomendada do caminho; com ele, pula o que você já sabe.
 */
function StartingPoint() {
  const { knowledge } = useSkills()
  if (knowledge.onboardedAt) return null
  return (
    <section aria-labelledby="start-heading">
      <Card className="p-5">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-violet/15 text-violet-soft" aria-hidden>
            <Compass size={18} />
          </span>
          <div className="min-w-0">
            <h2 id="start-heading" className="font-display text-heading-xs font-bold text-ink">
              Ponto de partida
            </h2>
            <p className="mt-1 text-body-sm leading-relaxed text-mute">
              Por enquanto, o plano usa as recomendações iniciais do caminho e o que você já declarou em alguma habilidade. Responda por área
              e ele pula o que você já sabe; o que você registrar depois também ajusta.
            </p>
          </div>
        </div>
        <ButtonLink to="/ponto-de-partida" variant="secondary" className="mt-4 w-full">
          Definir o ponto de partida
          <ChevronRight size={16} aria-hidden />
        </ButtonLink>
      </Card>
    </section>
  )
}

/** A habilidade em foco no caminho: o anel mostra o material dela, atividade por atividade. */
function SkillFocus() {
  const state = useAtlasState()
  const view = useSkills()
  const roadmap = useRoadmap()
  const focus = roadmap.stages[0]?.skills[0]
  if (!focus) return null
  const materials = view.materials.get(focus.skill.id)!
  const items = [...materials.theory, ...materials.fixacao, ...materials.embasamento]
  if (!items.length) return null
  const status = view.status.get(focus.skill.id)!
  const progress = progressOf(state, items)
  const activeIndex = items.findIndex((i) => statusOf(state, i.id) !== 'done')
  return (
    <SecondarySection id="focus-heading" title="Habilidade em foco" link={{ to: `/habilidade/${focus.skill.id}`, label: 'Ver' }}>
      <Link
        to={`/habilidade/${focus.skill.id}`}
        className="mt-1 flex items-center gap-4 rounded-card px-1 py-1 transition-colors hover:bg-white/[0.02] active:bg-white/[0.05] active:duration-75"
        aria-label={`${focus.skill.name}, ${STAGE_LABEL[status.stage]}: ${progress.done} de ${progress.total} atividades do curso concluídas`}
      >
        <OrbitRing
          statuses={items.map((item) => statusOf(state, item.id))}
          activeIndex={activeIndex >= 0 ? activeIndex : undefined}
          className="w-[148px] shrink-0"
        />
        <span className="min-w-0 flex-1">
          <span className="block text-label text-violet-soft">{STAGE_LABEL[status.stage]}</span>
          <span className="mt-0.5 block text-body-lg leading-snug text-ink">{focus.skill.name}</span>
          <span className="mt-1 block text-body-sm text-mute tabular">
            {progress.done} de {progress.total} do material
          </span>
        </span>
      </Link>
    </SecondarySection>
  )
}

/** Para onde leva uma tarefa: revisão, desafio (na habilidade) ou a atividade do curso. */
const taskHref = (task: PlannedTask) =>
  task.source === 'review'
    ? `/revisao?item=${encodeURIComponent(task.itemId)}`
    : task.kind === 'desafio'
      ? `/habilidade/${task.skillId}`
      : `/estudar/${task.itemId}`

interface TaskGroup {
  key: string
  skillId?: string
  skillName?: string
  step?: PlannedTask['step']
  reason?: string
  olympic?: string
  /** a faixa dos problemas do grupo (a do primeiro) */
  band?: NonNullable<PlannedTask['problem']>['band']
  /** por que o curso deste grupo está na sessão (plano D10) */
  unReason?: PlannedTask['unReason']
  tasks: PlannedTask[]
}

/**
 * Tarefas agrupadas pela habilidade que desenvolvem (revisões à parte), na ordem do plano.
 * Os problemas e o curso de uma mesma habilidade ficam juntos: o passo e o porquê vêm do curso,
 * a faixa vem dos problemas.
 */
function groupBySkill(tasks: PlannedTask[]): TaskGroup[] {
  const groups: TaskGroup[] = []
  for (const task of tasks) {
    const key = task.source === 'review' ? 'review' : (task.skillId ?? 'outras')
    let group = groups.find((g) => g.key === key)
    if (!group) {
      group = { key, tasks: [] }
      groups.push(group)
    }
    group.tasks.push(task)
    if (task.source === 'review') continue
    group.skillId ??= task.skillId
    group.skillName ??= task.skillName ?? (task.skillId ? skillById.get(task.skillId)?.name : undefined)
    group.step ??= task.step
    group.reason ??= task.reason
    group.olympic ??= task.olympic
    group.band ??= task.problem?.band
    group.unReason ??= task.unReason
  }
  return groups
}

/** Como a próxima tarefa aparece no bloco "Agora": a habilidade como título, faixa e tipo; a referência fica embaixo. */
function describeTask(task: PlannedTask) {
  const skill = task.skillName ?? (task.skillId ? skillById.get(task.skillId)?.name : undefined)
  const minutes = minutesLabel(task.minutes)
  if (task.source === 'review') return { title: task.title, meta: ['Revisão', minutes], why: task.reason }
  if (task.kind === 'desafio') {
    return {
      title: skill ?? task.title,
      meta: [task.problem?.band ? BAND_LABEL[task.problem.band] : undefined, KIND_META.desafio.label, minutes].filter(Boolean) as string[],
      reference: skill ? task.title : undefined,
      why: task.problem?.why ?? task.reason,
    }
  }
  return {
    title: skill ?? task.title,
    meta: [KIND_META[task.kind].label, task.step ? STAGE_LABEL[task.step] : undefined, minutes].filter(Boolean) as string[],
    reference: skill ? task.title : undefined,
    why: task.unReason ? UN_REASON_LABEL[task.unReason] : task.reason,
  }
}

/**
 * O cartão claro do topo ("Agora"), com o mascote em pé na borda de cima (só decoração). O selo dá nome à região.
 * Em dia de prova a escola vem antes; aí o mascote não aparece, para não cobrir o cartão de cima.
 */
function HeroCard({ mascot, label, children }: { mascot: boolean; label: string; children: ReactNode }) {
  return (
    <section aria-labelledby="now-heading" className={cn('relative', mascot && 'mt-6')}>
      {mascot && <Mascot className="absolute -top-11 right-3 z-10 w-[68px]" />}
      <Card className="surface-hero border-transparent p-5">
        <h2 id="now-heading" className="inline-flex h-7 items-center rounded-full bg-ink px-3 text-label font-semibold text-hero">
          {label}
        </h2>
        {children}
      </Card>
    </section>
  )
}

/**
 * O plano em primeiro lugar: o bloco "Agora" (próxima tarefa, porquê curto e o botão principal) e, abaixo, o roteiro
 * da sessão, recolhível. Quem escolhe a tarefa é o planejador; aqui só se organiza o que ele já decidiu.
 */
function PlanCard({ plans }: { plans: Plans }) {
  const roadmap = useRoadmap()
  const { knowledge } = useSkills()
  const choices = useTodayChoices()
  const navigate = useNavigate()
  // PR4a: voltando de um problema (Voltar, gesto do celular), o roteiro fica como estava, e também nas idas e vindas
  // Hoje ⇄ Semana (PR5a); entrando em Hoje vindo de outra aba, recolhido
  const [expanded, setExpanded] = useRemembered('hoje.roteiro', false, 'visit')
  // o roteiro aparece esmaecendo só quando você o abre aqui; voltando com ele aberto (PR5a), já está lá (PR5b)
  const [revealed, setRevealed] = useState(false)
  const toggleRoteiro = () => {
    setRevealed(true)
    setExpanded((v) => !v)
  }
  const action = nextAction(plans)
  /** o problema abre na tela própria (decisão D2), com "Voltar à sessão" e "Próximo da sessão" */
  const openProblem = (problemId: string) => navigate(problemHref(problemId, { from: 'hoje' }))
  // a saída de Hoje para dentro da aula (o botão principal): a tela sobe um pouco esmaecendo e só então navega
  // (lib/motion); um segundo toque durante a saída não navega de novo
  const leaving = useRef(false)
  const cancelExit = useRef<() => void>(undefined)
  useEffect(() => () => cancelExit.current?.(), [])
  const leaveTo = (event: MouseEvent<HTMLElement>, go: () => void) => {
    event.preventDefault()
    if (leaving.current) return
    leaving.current = true
    cancelExit.current = exitThen(event.currentTarget.closest<HTMLElement>('[data-today-root]'), () => {
      leaving.current = false
      go()
    })
  }
  /** clique comum (sem tecla modificadora, botão principal): o resto segue o link como sempre (nova aba etc.) */
  const plainClick = (event: MouseEvent) => !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
  // em dia de prova a escola vem antes deste cartão; o mascote só aparece quando o cartão abre a tela
  const mascot = !plans.current.blockedDays.some((d) => d.date === plans.today)

  // véspera ou dia de prova: hoje a escola vem primeiro, sem matemática nova
  if (action.kind === 'blocked') {
    const { blocked, upcoming } = action
    return (
      <HeroCard mascot={mascot} label="Matemática">
        <p className="mt-3 font-display text-heading-sm font-bold leading-snug text-ink">Hoje sem matemática</p>
        {/* mesmo conteúdo, mais curto (seção 7): qual prova e quando, que hoje é escola, e que o treino volta sem dívida */}
        <p className="mt-1 text-body leading-relaxed text-mute">
          {blocked.kind === 'eve' ? `Prova de ${listPt(blocked.subjects)} amanhã: hoje é dia de escola.` : `Prova de ${listPt(blocked.subjects)} hoje.`}{' '}
          O treino volta na próxima sessão, sem dívida.
        </p>
        {upcoming && (
          <Link to="/semana" className="mt-3 flex min-h-11 items-center gap-2 rounded-full px-1 text-body text-mute hover:text-ink">
            <span className="text-faint">Próxima sessão:</span>
            <span className="min-w-0 flex-1 truncate text-ink">{formatDay(upcoming.date)}</span>
            <ChevronRight size={16} aria-hidden />
          </Link>
        )}
      </HeroCard>
    )
  }

  // sem sessão: um motivo principal, os outros a um toque, e a ação que o motivo pede
  if (action.kind === 'empty') {
    const next = roadmap.stages[0]?.skills[0]
    const [main, ...more] = action.reasons
    const go = emptyStateAction(action.reasons, !!knowledge.onboardedAt)
    return (
      <HeroCard mascot={mascot} label="Plano da semana">
        <p className="mt-3 font-display text-heading-sm font-bold leading-snug text-ink">Nenhuma sessão planejada</p>
        {main && <p className="mt-1 text-body leading-relaxed text-mute">{presentPlannerMessage(main)}</p>}
        {more.length > 0 && <MoreReasons reasons={more.map((r) => presentPlannerMessage(r))} />}
        <ButtonLink to={go.to} variant="primary" size="lg" className="mt-5 w-full">
          {go.label}
          <ArrowRight size={18} aria-hidden />
        </ButtonLink>
        {next && (
          <Link to={`/habilidade/${next.skill.id}`} className="mt-3 flex min-h-11 items-center gap-2 rounded-full px-1 text-body text-mute hover:text-ink">
            <span className="text-faint">Agora no caminho:</span>
            <span className="min-w-0 flex-1 truncate">{next.skill.name}</span>
            <ChevronRight size={16} aria-hidden />
          </Link>
        )}
      </HeroCard>
    )
  }

  const { isToday, pending, done, first, label } = action
  const s = action.session
  const kind = s.kind === 'required' ? 'obrigatória' : 'opcional'
  // tempo olímpico (D7): quanto da sessão é de problemas e quanto é de curso, que só entra com motivo
  const sum = (tasks: PlannedTask[]) => tasks.reduce((total, t) => total + t.minutes, 0)
  const problemMinutes = sum(s.tasks.filter((t) => t.kind === 'desafio'))
  const unMinutes = sum(s.tasks.filter((t) => t.kind !== 'desafio' && t.source !== 'review'))
  const unPending = pending.some((t) => t.kind !== 'desafio' && t.source !== 'review')
  const now = first && describeTask(first)
  const opensHere = first?.kind === 'desafio' && first.source !== 'review'
  const openFirst = (event: MouseEvent<HTMLElement>) => {
    if (first) leaveTo(event, () => openProblem(problemIdOf(first)))
  }
  const startFirst = (event: MouseEvent<HTMLElement>) => {
    if (first && plainClick(event)) leaveTo(event, () => navigate(taskHref(first)))
  }
  const ongoing = first?.problem?.role === 'andamento'

  const summary = isToday
    ? `${pending.length} ${pending.length === 1 ? 'atividade' : 'atividades'} pela frente`
    : `Sessão ${kind} · ${s.tasks.length} ${s.tasks.length === 1 ? 'atividade' : 'atividades'} · ~${minutesLabel(s.plannedMinutes)}`
  const list = (
    <RoteiroList
      id="roteiro-lista"
      session={s}
      pending={pending}
      olympic={problemMinutes > 0 ? { problemMinutes, unMinutes } : undefined}
      onlyProblems={isToday && (unPending || !!choices.onlyProblems) ? !!choices.onlyProblems : undefined}
      onOpenProblem={openProblem}
      // o accordion (Collapse) já esmaece a lista ao abrir: ela não esmaece de novo por conta própria
      reveal={false}
    />
  )

  return (
    <>
      <HeroCard mascot={mascot} label={!isToday ? 'Próxima sessão' : !first ? 'Sessão concluída' : ongoing ? 'Em andamento' : 'Agora'}>
        {now && first ? (
          <>
            <p className="mt-3 font-display text-heading-md font-bold leading-[1.15] tracking-[-0.02em] text-balance text-ink">{now.title}</p>
            <p className="mt-1.5 text-body-sm font-semibold text-mute">{[...(isToday ? [] : [formatDay(s.date)]), ...now.meta].join(' · ')}</p>
            {now.reference && <p className="mt-0.5 text-body-sm text-faint">{now.reference}</p>}
            {opensHere ? (
              // o problema abre na tela própria (D2): registrar, pausar, pedir dica e seguir para o próximo da sessão
              <Button onClick={openFirst} variant="primary" size="lg" className="mt-4 w-full" aria-label={`${label}: ${first.title}`}>
                {label}
                <ArrowRight size={18} aria-hidden />
              </Button>
            ) : (
              <ButtonLink to={taskHref(first)} onClick={startFirst} variant="primary" size="lg" className="mt-4 w-full" aria-label={`${label}: ${first.title}`}>
                {label}
                <ArrowRight size={18} aria-hidden />
              </ButtonLink>
            )}
            {now.why && <p className="mt-3 text-body-sm leading-relaxed text-mute">{now.why}</p>}
            {!isToday && (
              // dia sem sessão: um cartão só. O resumo da próxima sessão mora aqui, e os detalhes abrem o roteiro
              <div className="mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-line/50 pt-3">
                <p className="text-body-sm font-semibold text-mute">{summary}</p>
                <button
                  type="button"
                  onClick={toggleRoteiro}
                  aria-expanded={expanded}
                  aria-controls="roteiro-lista"
                  className="-mr-1 inline-flex min-h-11 items-center gap-1 rounded-full px-1 text-body-sm font-semibold text-ink underline underline-offset-4"
                >
                  {expanded ? 'Esconder detalhes' : 'Ver detalhes'}
                  <ExpandChevron open={expanded} size={16} />
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            <p className="mt-3 font-display text-heading-sm font-bold leading-snug text-ink">Sessão concluída</p>
            <p className="mt-1 text-body leading-relaxed text-mute">Tudo o que estava planejado para hoje foi feito. Nada novo entra hoje.</p>
            {plans.upcoming && (
              <p className="mt-3 text-body text-mute">
                Próxima sessão: <span className="text-ink">{formatDay(plans.upcoming.date)}</span>
              </p>
            )}
          </>
        )}
      </HeroCard>

      {!isToday && (
        // a pergunta depois de registrar ("O que faltou?") continua em Hoje mesmo quando o dia vira dia sem sessão
        <Card className="px-5 pb-5 pt-3 empty:hidden">
          <AttemptFollowUp />
        </Card>
      )}

      {!isToday ? (
        // dia sem sessão: o roteiro da próxima sessão só aparece quando pedido, sem repetir o resumo do cartão
        // aberto por um toque, como accordion (Collapse); voltando a Hoje com ele aberto, já está lá
        <Collapse open={expanded} animate={revealed}>
          <div role="region" aria-labelledby="roteiro-heading">
            <Card className="overflow-hidden pt-5">
              <h2 id="roteiro-heading" className="px-5 font-display text-heading-xs font-bold text-ink">
                Roteiro de {formatDay(s.date)}
              </h2>
              {list}
            </Card>
          </div>
        </Collapse>
      ) : (
        /* região sem <section>: os grupos de habilidade dentro dela é que são as seções do roteiro */
        <div role="region" aria-labelledby="roteiro-heading">
          <Card className="overflow-hidden">
            <div className="px-5 pt-5">
              <div className="flex items-center justify-between gap-3">
                <Eyebrow>{`Sessão de hoje · ${kind}`}</Eyebrow>
                <span className="shrink-0 whitespace-nowrap font-mono text-label text-faint tabular">~{minutesLabel(s.plannedMinutes)}</span>
              </div>
              <h2 id="roteiro-heading" className="mt-2 font-display text-heading-xs font-bold text-ink">
                Roteiro de hoje
              </h2>
              <p className="mt-1 text-body-sm text-faint">{summary}</p>
              {s.tasks.length > 0 && (
                <div className="mt-2">
                  <p id="roteiro-progress-count" className="text-body-sm text-mute tabular">
                    {done.length} de {s.tasks.length} {s.tasks.length === 1 ? 'feita' : 'feitas'} hoje
                  </p>
                  <div
                    role="progressbar"
                    aria-label="Progresso da sessão de hoje"
                    aria-describedby="roteiro-progress-count"
                    aria-valuemin={0}
                    aria-valuemax={s.tasks.length}
                    aria-valuenow={done.length}
                    className="mt-1 h-1 overflow-hidden rounded-full bg-line"
                  >
                    <div className="h-full rounded-full bg-border-control" style={{ width: `${(done.length / s.tasks.length) * 100}%` }} />
                  </div>
                </div>
              )}
              {pending.length === 0 && problemMinutes > 0 && (
                // sessão concluída: sem lista para abrir, a divisão do tempo (e o tipo de sessão) fica no resumo, à vista
                <OlympicTime problemMinutes={problemMinutes} unMinutes={unMinutes} className="mt-1" />
              )}
              {pending.length === 0 && choices.onlyProblems && (
                // sessão concluída com "Só problemas hoje" ligado: sem lista para abrir, o controle fica aqui, à vista,
                // para poder desligar (e o curso que tinha ficado de fora volta para hoje)
                <div className="mt-4">
                  <OnlyProblemsToggle pressed />
                </div>
              )}
              {pending.length > 0 && (
                <button
                  type="button"
                  onClick={toggleRoteiro}
                  aria-expanded={expanded}
                  aria-controls="roteiro-lista"
                  className="mt-4 flex h-11 w-full items-center justify-between gap-2 rounded-full border border-border-control bg-raised px-4 text-body font-semibold text-ink transition-[transform,translate,scale,background-color,color] duration-150 hover:bg-raised-hover active:scale-[0.98] active:bg-raised-hover active:duration-75"
                >
                  {expanded ? 'Recolher o roteiro' : `Ver o roteiro (${pending.length})`}
                  <ExpandChevron open={expanded} />
                </button>
              )}
            </div>

            {/* o roteiro abre e recolhe como accordion quando você toca no botão (Collapse). Recolhido, fica no lugar
                dele o respiro de baixo do cartão, como o de cima (o botão "Ver o roteiro" não encosta na borda): a
                altura do cartão vai do respiro à lista e volta, sem pulo */}
            <Collapse open={pending.length > 0 && expanded} animate={revealed} rest={20}>
              {list}
            </Collapse>

            <div className="px-5 pb-5 pt-3 empty:hidden">
              <AttemptFollowUp />
            </div>

            {done.length > 0 && pending.length > 0 && (
              <p className="border-t border-line/70 px-5 py-3 text-body-sm text-faint">Feitas hoje: {done.map((t) => t.title).join(' · ')}</p>
            )}
          </Card>
        </div>
      )}
    </>
  )
}

/**
 * A lista do roteiro: por habilidade (com o porquê do motor) e, dentro dela, por etapa. Várias atividades do mesmo tipo
 * do curso (Exemplos, Fixação…) viram um grupo recolhível com contagem e tempo somado; as linhas continuam dentro dele.
 * Problemas e atividades únicas ficam sempre à vista: cada um é uma ação.
 */
function RoteiroList({
  id,
  session,
  pending,
  olympic,
  onlyProblems,
  onOpenProblem,
  reveal = false,
}: {
  id: string
  /** aberto por um toque agora: aparece esmaecendo (PR5b) */
  reveal?: boolean
  session: MathSession
  pending: PlannedTask[]
  olympic?: { problemMinutes: number; unMinutes: number }
  /** o estado de "Só problemas hoje", quando o controle cabe aqui */
  onlyProblems?: boolean
  onOpenProblem: (problemId: string) => void
}) {
  // etapas abertas, guardadas pelas atividades (e não pela posição ou pelo tipo): concluir ou adiar atividades de outra
  // etapa, do mesmo tipo ou não, não fecha a que está aberta; uma etapa está aberta se alguma atividade dela foi aberta.
  // Voltando de um problema, ficam como estavam (PR4a)
  const [openTasks, setOpenTasks] = useRemembered<ReadonlySet<string>>(`hoje.etapas.${id}`, new Set(), 'visit')
  return (
    <div id={id} className={cn('mt-3', reveal && 'animate-reveal')}>
      {(olympic || onlyProblems !== undefined) && (
        <div className="space-y-2 px-5 pb-3">
          {olympic && <OlympicTime {...olympic} />}
          {onlyProblems !== undefined && <OnlyProblemsToggle pressed={onlyProblems} />}
        </div>
      )}
      <div className="border-t border-line/70">
        {groupBySkill(pending).map((group) => (
          <section key={group.key} aria-label={group.skillName ?? 'Revisões'} className="px-3 pt-3">
            <div className="px-2">
              {group.skillId ? (
                <>
                  <Link to={`/habilidade/${group.skillId}`} className="inline-flex flex-wrap items-center gap-2">
                    <span className="text-body font-medium text-ink">{group.skillName}</span>
                    {group.band && <span className="rounded-full border border-violet bg-violet/20 px-2 py-0.5 text-caption-lg text-ink">{BAND_LABEL[group.band]}</span>}
                    {group.step && <span className="rounded-full border border-violet/40 px-2 py-0.5 text-caption-lg text-violet-soft">{STAGE_LABEL[group.step]}</span>}
                  </Link>
                  {group.reason && <p className="mt-1 text-label leading-relaxed text-mute">Por quê: {group.reason}</p>}
                  {group.unReason && <p className="text-label leading-relaxed text-mute">No curso: {UN_REASON_LABEL[group.unReason]}</p>}
                  {group.olympic && <p className="text-label leading-relaxed text-faint">Rumo ao olímpico: {group.olympic}</p>}
                </>
              ) : (
                <p className="text-label font-medium uppercase tracking-[0.08em] text-faint">Revisões</p>
              )}
            </div>
            {etapasOf(group.tasks).map((etapa) => (
              <EtapaBlock
                key={etapa.key}
                id={`${id}-${group.key}-${etapa.key}`}
                etapa={etapa}
                context={etapaContext(etapa, session.tasks.filter((t) => t.source !== 'review' && (t.skillId ?? 'outras') === group.key))}
                open={etapa.tasks.some((t) => openTasks.has(t.itemId))}
                onToggle={(open) =>
                  setOpenTasks((current) => {
                    const next = new Set(current)
                    for (const t of etapa.tasks) open ? next.add(t.itemId) : next.delete(t.itemId)
                    return next
                  })
                }
              >
                {etapa.tasks.map((task) =>
                  task.kind === 'desafio' && task.source !== 'review' ? (
                    <ProblemTaskRow key={task.itemId} task={task} onOpen={() => onOpenProblem(problemIdOf(task))} />
                  ) : (
                    <PlanTaskRow key={`${task.source}:${task.itemId}`} task={task} sessionDate={session.date} />
                  ),
                )}
              </EtapaBlock>
            ))}
          </section>
        ))}
      </div>
      {session.tasks.some((t) => t.estimated) && <p className="px-5 pb-1 pt-3 text-center text-label text-faint">Tempos são estimativas nominais do material.</p>}
    </div>
  )
}

/** Uma etapa: com várias atividades do curso, um cabeçalho recolhível (tipo, quantas, tempo somado); senão, as linhas. */
function EtapaBlock({
  id,
  etapa,
  context,
  open,
  onToggle,
  children,
}: {
  id: string
  etapa: Etapa
  /** de qual aula é a etapa, só no nome acessível (o texto visível não muda) */
  context?: string
  open: boolean
  onToggle: (open: boolean) => void
  children: ReactNode
}) {
  // aberta por um toque aqui, a etapa abre como accordion; aberta de saída (a memória da visita, PR5a), não (PR5b)
  const [touched, setTouched] = useState(false)
  const collapsible = etapa.tasks.length > 1 && etapa.kind !== 'desafio' && etapa.kind !== 'review'
  if (!collapsible) return <ul>{children}</ul>
  const meta = KIND_META[etapa.kind as keyof typeof KIND_META]
  const Icon = meta.icon
  // a soma do que cada linha mostra (minutos já arredondados), para o total bater com as linhas
  const minutes = etapa.tasks.reduce((total, t) => total + Math.max(1, Math.round(t.minutes)), 0)
  return (
    <div>
      <button
        type="button"
        onClick={() => {
          setTouched(true)
          onToggle(!open)
        }}
        aria-expanded={open}
        aria-controls={id}
        aria-label={`${meta.plural}${context ? ` de ${context},` : ''} ${etapa.tasks.length} atividades · ${minutesLabel(minutes)}`}
        className="flex min-h-12 w-full items-center gap-3 rounded-xl px-2 text-left transition-colors hover:bg-white/[0.025] active:bg-white/[0.06] active:duration-75"
      >
        <span className="flex size-8 shrink-0 items-center justify-center text-violet-soft" aria-hidden>
          <Icon size={18} strokeWidth={1.8} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="text-body font-medium text-ink">{meta.plural}</span>{' '}
          <span className="ml-1 text-label text-faint tabular">
            {etapa.tasks.length} atividades · {minutesLabel(minutes)}
          </span>
        </span>
        <ExpandChevron open={open} className="text-faint" />
      </button>
      {/* recolhida, a etapa continua no documento (hidden): as linhas só não aparecem. Aberta ou recolhida por um toque,
          como accordion (Collapse); aberta de saída (a memória da visita, PR5a), já está lá */}
      <Collapse open={open} animate={touched} keep>
        <ul id={id}>{children}</ul>
      </Collapse>
    </div>
  )
}

/** Tempo olímpico (D7): quanto da sessão é de problemas e quanto é de curso, que só entra com motivo; ou "só de problemas". */
function OlympicTime({ problemMinutes, unMinutes, className }: { problemMinutes: number; unMinutes: number; className?: string }) {
  return (
    <p className={cn('text-body-sm text-faint', className)}>
      Tempo olímpico: {minutesLabel(problemMinutes)} de problemas
      {unMinutes > 0 ? ` · ${minutesLabel(unMinutes)} de curso, com motivo` : ' · sessão só de problemas'}
    </p>
  )
}

/** "Só problemas hoje": a escolha vale só para hoje e tira o curso da sessão; desligar devolve o curso. */
function OnlyProblemsToggle({ pressed }: { pressed: boolean }) {
  return (
    <TogglePill pressed={pressed} onClick={() => setOnlyProblems(!pressed)}>
      Só problemas hoje
    </TogglePill>
  )
}

/** Os outros motivos do estado vazio, a um toque. */
function MoreReasons({ reasons }: { reasons: string[] }) {
  const [open, setOpen] = useState(false)
  const [touched, setTouched] = useState(false)
  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => {
          setTouched(true)
          setOpen((v) => !v)
        }}
        aria-expanded={open}
        aria-controls="motivos-sem-sessao"
        className="inline-flex min-h-11 items-center gap-1 rounded-full px-1 text-body-sm font-semibold text-mute underline underline-offset-2 hover:text-ink"
      >
        {open ? 'Esconder os outros motivos' : `Ver todos os motivos (${reasons.length + 1})`}
      </button>
      <Collapse open={open} animate={touched} className="pt-1">
        <ul id="motivos-sem-sessao" className="space-y-1 text-body leading-relaxed text-mute">
          {reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </Collapse>
    </div>
  )
}

/**
 * Avisos do planejador (o que o plano não consegue fazer, o que ficou de fora), sob demanda: o resumo diz quantos
 * são e um toque mostra todos, com o texto do motor (ajustado só onde apontava para um lugar que não existe mais).
 */
function PlanNotices({ plans }: { plans: Plans }) {
  const [open, setOpen] = useState(false)
  const [touched, setTouched] = useState(false)
  const shown: Array<(typeof plans.current.notes)[number]['code']> = ['nudge-unmet', 'only-problems', 'olympic-gap', 'un-left-out', 'nothing-pending', 'no-material', 'custom-unplanned']
  const notices = [
    ...plans.current.limitations.filter((l) => l.code === 'no-challenges'),
    ...plans.current.notes.filter((n) => shown.includes(n.code)).sort((a, b) => shown.indexOf(a.code) - shown.indexOf(b.code)),
  ]
  if (!notices.length) return null
  // para dizer de que sessão um aviso fala ("Sessão de hoje" ou "Próxima sessão, quarta-feira (21/10)")
  const context = { today: plans.today, sessionDates: [...plans.current.sessions, ...plans.next.sessions].map((x) => x.date) }
  return (
    <section aria-labelledby="notices-heading">
      <button
        type="button"
        onClick={() => {
          setTouched(true)
          setOpen((v) => !v)
        }}
        aria-expanded={open}
        aria-controls="avisos-do-plano"
        className="flex min-h-12 w-full items-center gap-3 rounded-2xl border border-line px-4 text-left text-body text-mute transition-[transform,translate,scale,background-color,color] duration-150 hover:text-ink active:scale-[0.98] active:bg-white/[0.04] active:text-ink active:duration-75"
      >
        <Info size={18} className="shrink-0 text-violet-soft" aria-hidden />
        <span id="notices-heading" className="min-w-0 flex-1">
          Avisos do plano ({notices.length})
        </span>
        <ExpandChevron open={open} />
      </button>
      <Collapse open={open} animate={touched} className="pt-2">
        <Notice id="avisos-do-plano" className="space-y-1">
          {notices.map((n) => (
            <p key={`${n.code}:${n.message}`}>{presentPlannerMessage(n, context)}</p>
          ))}
          <div className="flex flex-wrap gap-x-4">
            {notices.some((n) => n.code === 'no-challenges' || n.code === 'no-material') && (
              <Link to="/treinar" className="inline-flex h-9 items-center gap-0.5 text-mute underline underline-offset-2 hover:text-ink">
                Banco olímpico
                <ChevronRight size={14} aria-hidden />
              </Link>
            )}
            {notices.some((n) => n.code === 'custom-unplanned') && (
              <Link to="/aprender/biblioteca" className="inline-flex h-9 items-center gap-0.5 text-mute underline underline-offset-2 hover:text-ink">
                Seus módulos
                <ChevronRight size={14} aria-hidden />
              </Link>
            )}
          </div>
        </Notice>
      </Collapse>
    </section>
  )
}

/** Escola de hoje: a preparação diária ou, na véspera, uma para cada prova de amanhã. */
function SchoolToday({ plans }: { plans: Plans }) {
  const blocks = plans.current.schoolBlocks.filter((b) => b.date === plans.today)
  if (!blocks.length) return null
  const eve = blocks.some((b) => b.kind === 'eve')
  const pending = blocks.filter((b) => !b.done).reduce((sum, b) => sum + b.minutes, 0)
  return (
    <section aria-labelledby="school-heading">
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 pt-5">
          <Eyebrow>
            <span id="school-heading">{eve ? 'Escola hoje · véspera' : 'Escola hoje'}</span>
          </Eyebrow>
          <span className="font-mono text-label text-faint tabular">{pending ? `~${minutesLabel(pending)}` : 'feito'}</span>
        </div>
        <ul className="mt-2 px-3 pb-2">
          {blocks.map((block) => (
            <SchoolBlockRow key={block.id} block={block} today={plans.today} />
          ))}
        </ul>
      </Card>
    </section>
  )
}

/** Semente da frase do topo: a mesma enquanto o app está aberto, outra quando você volta. */
function greetingSeed(today: string): number {
  let visit = 0
  try {
    const saved = sessionStorage.getItem('atlas.greeting')
    visit = saved ? Number(saved) || 0 : Math.floor(Math.random() * 997)
    if (!saved) sessionStorage.setItem('atlas.greeting', String(visit))
  } catch {
    // sem armazenamento: a frase muda só com o dia
  }
  return [...today].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 1_000_003, visit)
}

export default function TodayPage() {
  const bank = useBank()
  const plans = usePlans()
  const [seed] = useState(() => greetingSeed(plans.today))
  const greeting = greetingFor(situationFrom(plans), seed)
  const schoolFirst = plans.current.blockedDays.some((d) => d.date === plans.today)
  // a entrada escalonada (index.css) só na primeira montagem de uma visita a Hoje: entrar pela barra, por um link ou abrir
  // o app. Hoje ⇄ Semana e a volta de um problema continuam a visita e já mostram tudo no lugar. A classe sai depois que
  // a entrada termina, para o que abrir depois (o roteiro do dia sem sessão) aparecer só esmaecendo, como sempre
  const [entered, setEntered] = useRemembered('hoje.entrada', false, 'visit')
  const [stagger, setStagger] = useState(!entered)
  useEffect(() => {
    if (!entered) setEntered(true)
  }, [entered, setEntered])
  // o plano espera o banco: a entrada dos cartões conta a partir dele, não do esqueleto
  const ready = bank.status !== 'loading'
  useEffect(() => {
    if (!stagger || !ready) return
    const done = setTimeout(() => setStagger(false), 1000)
    return () => clearTimeout(done)
  }, [stagger, ready])
  const plan =
    bank.status === 'ready' ? (
      <PlanCard plans={plans} />
    ) : (
      <div>
        {/* esqueleto com a forma do bloco "Agora"; o plano espera o banco para não sair parcial */}
        {bank.status === 'loading' && (
          // a mesma altura do bloco "Agora"; só aparece se o banco demorar (sem piscar quando chega logo)
          <div className="animate-appear-late">
            <Skeleton className="mt-6 h-56 w-full rounded-card" />
          </div>
        )}
        <BankStatus />
      </div>
    )

  return (
    <Page width="wide">
      <div className={TODAY_FRAME} data-today-root="">
        <TodayHeader date={formatToday()} title={bank.status === 'ready' ? greeting : 'Seu treino de hoje'} compact={greeting.length > 32} stable />

        <div className={cn(TODAY_COLUMNS, 'mt-3')}>
          <div className={cn('flex flex-col gap-5', stagger && 'today-stagger')}>
            {/* véspera ou dia de prova: a escola vem antes da matemática */}
            {schoolFirst ? (
              <>
                <SchoolToday plans={plans} />
                {plan}
              </>
            ) : (
              <>
                {plan}
                <SchoolToday plans={plans} />
              </>
            )}
            {bank.status === 'error' && (
              <ButtonLink to="/aprender/biblioteca" variant="secondary" className="self-start">
                Abrir materiais do curso
              </ButtonLink>
            )}
            {bank.status === 'ready' && <StartingPoint />}
            {bank.status === 'ready' && <PlanNotices plans={plans} />}
          </div>

          <aside className={cn('mt-8 space-y-7 empty:hidden lg:mt-6', stagger && 'today-stagger [--stagger-base:140ms]')}>
            <UpcomingExams />
            <Reviews />
            {bank.status === 'ready' && <SkillFocus />}
          </aside>
        </div>
      </div>
    </Page>
  )
}
