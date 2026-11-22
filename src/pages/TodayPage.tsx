import { BankStatus } from '../components/BankStatus'
import { useBank } from '../state/bank'
import { ArrowRight, ChevronDown, ChevronRight, Info } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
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
import { presentPlannerMessage } from '../lib/plannerText'
import { listPt } from '../lib/text'
import { greetingFor, situationFrom } from '../planner/greeting'
import { usePlans, type Plans } from '../planner/plans'
import { DEFAULT_PREFERENCES, type PlannedTask } from '../planner/types'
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
          className="-mr-2 inline-flex h-10 items-center gap-0.5 rounded-full px-2 text-body-sm text-mute transition-colors hover:text-ink"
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

/** Enquanto o Atlas não sabe o que você conhece, ele pergunta (sem supor). */
function StartingPoint() {
  const { knowledge } = useSkills()
  if (knowledge.onboardedAt) return null
  return (
    <SecondarySection id="start-heading" title="Ponto de partida" link={{ to: '/ponto-de-partida', label: 'Definir' }}>
      <p className="px-1 py-1.5 text-body leading-relaxed text-mute">
        O Atlas ainda não sabe o que você já conhece. Responda por área para ele organizar o seu caminho.
      </p>
    </SecondarySection>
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
        className="mt-1 flex items-center gap-4 rounded-card px-1 py-1 transition-colors hover:bg-white/[0.02]"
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
  const [expanded, setExpanded] = useState(false)
  /** o problema aberto na sessão (um por vez) */
  const [openProblem, setOpenProblem] = useState<string>()
  /** pedido de rolar até o problema aberto pelo botão principal */
  const [reveal, setReveal] = useState<string>()
  const action = nextAction(plans)
  const session = action.kind === 'session' ? action.session : undefined
  // o problema aberto saiu da lista (registrado, pausado ou trocado): fecha
  const stillOpen = session?.tasks.some((t) => !t.done && t.kind === 'desafio' && problemIdOf(t) === openProblem)
  useEffect(() => {
    if (openProblem && !stillOpen) setOpenProblem(undefined)
  }, [openProblem, stillOpen])
  useEffect(() => {
    if (!reveal) return
    // a linha do problema (título e painel), não só o painel: o título fica à vista. O foco vai junto, para o título
    // do problema aberto: quem usa teclado continua dali (o próximo Tab entra no painel), e não no botão lá em cima
    const panel = document.getElementById(`problema-${reveal}`)
    const row = panel?.closest('li')
    ;(row ?? panel)?.scrollIntoView({ block: 'start' })
    // sem montar seletor com o id: ids de problemas seus vêm do usuário (e do backup) e podem ter aspas, colchetes etc.
    const target = `problema-${reveal}`
    const title = [...(row?.querySelectorAll<HTMLElement>('[aria-controls]') ?? [])].find((el) => el.getAttribute('aria-controls') === target)
    title?.focus({ preventScroll: true })
    setReveal(undefined)
  }, [reveal])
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
        {more.length > 0 && <MoreReasons reasons={more.map(presentPlannerMessage)} />}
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
  const openFirst = () => {
    if (!first) return
    const id = problemIdOf(first)
    setExpanded(true)
    setOpenProblem(id)
    setReveal(id)
  }
  const ongoing = first?.problem?.role === 'andamento'

  return (
    <>
      <HeroCard mascot={mascot} label={!isToday ? 'Próxima sessão' : !first ? 'Sessão concluída' : ongoing ? 'Em andamento' : 'Agora'}>
        {now && first ? (
          <>
            <p className="mt-3 font-display text-heading-md font-bold leading-[1.15] tracking-[-0.02em] text-balance text-ink">{now.title}</p>
            <p className="mt-1.5 text-body-sm font-semibold text-mute">{[...(isToday ? [] : [formatDay(s.date)]), ...now.meta].join(' · ')}</p>
            {now.reference && <p className="mt-0.5 text-body-sm text-faint">{now.reference}</p>}
            {opensHere ? (
              // o problema abre aqui mesmo, no roteiro: registrar, pausar e pedir dica sem sair da sessão
              <Button onClick={openFirst} variant="primary" size="lg" className="mt-4 w-full" aria-label={`${label}: ${first.title}`}>
                {label}
                <ArrowRight size={18} aria-hidden />
              </Button>
            ) : (
              <ButtonLink to={taskHref(first)} variant="primary" size="lg" className="mt-4 w-full" aria-label={`${label}: ${first.title}`}>
                {label}
                <ArrowRight size={18} aria-hidden />
              </ButtonLink>
            )}
            {now.why && <p className="mt-3 text-body-sm leading-relaxed text-mute">{now.why}</p>}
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

      {/* região sem <section>: os grupos de habilidade dentro dela é que são as seções do roteiro */}
      <div role="region" aria-labelledby="roteiro-heading">
        <Card className="overflow-hidden">
          <div className="px-5 pt-5">
            <div className="flex items-center justify-between gap-3">
              <Eyebrow>{isToday ? `Sessão de hoje · ${kind}` : 'Próxima sessão'}</Eyebrow>
              <span className="shrink-0 whitespace-nowrap font-mono text-label text-faint tabular">~{minutesLabel(s.plannedMinutes)}</span>
            </div>
            <h2 id="roteiro-heading" className="mt-2 font-display text-heading-xs font-bold text-ink">
              {isToday ? 'Roteiro de hoje' : `Roteiro de ${formatDay(s.date)}`}
            </h2>
            <p className="mt-1 text-body-sm text-faint">
              {isToday
                ? `${pending.length} ${pending.length === 1 ? 'atividade' : 'atividades'} pela frente${done.length ? ` · ${done.length} feitas` : ''}`
                : `${kind} · ${s.tasks.length} ${s.tasks.length === 1 ? 'atividade' : 'atividades'}`}
            </p>
            {problemMinutes > 0 && (
              <p className="mt-1 text-body-sm text-faint">
                Tempo olímpico: {minutesLabel(problemMinutes)} de problemas
                {unMinutes > 0 ? ` · ${minutesLabel(unMinutes)} de curso, com motivo` : ' · sessão só de problemas'}
              </p>
            )}
            {isToday && s.tasks.length > 0 && (
              // o mesmo número já está no texto acima ("N pela frente · M feitas"); a barra é só o desenho dele
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-line" aria-hidden>
                {done.length > 0 && (
                  <div className="h-full min-w-2 rounded-full bg-(image:--gradient-progress)" style={{ width: `${(done.length / s.tasks.length) * 100}%` }} />
                )}
              </div>
            )}
            {pending.length === 0 && isToday && choices.onlyProblems && (
              // sessão concluída com "Só problemas hoje" ligado: sem lista para abrir, o controle fica aqui, à vista,
              // para poder desligar (e o curso que tinha ficado de fora volta para hoje)
              <div className="mt-4">
                <OnlyProblemsToggle pressed />
              </div>
            )}
            {pending.length > 0 && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={expanded}
                aria-controls="roteiro-lista"
                className="mt-4 flex h-11 w-full items-center justify-between gap-2 rounded-full border border-border-control bg-raised px-4 text-body font-semibold text-ink transition-colors hover:bg-raised-hover"
              >
                {expanded ? 'Recolher o roteiro' : `Ver o roteiro (${pending.length})`}
                <ChevronDown size={18} className={cn('shrink-0 transition-transform', expanded && 'rotate-180')} aria-hidden />
              </button>
            )}
          </div>

          {pending.length > 0 && expanded && (
            <div id="roteiro-lista" className="mt-3">
              {isToday && (unPending || choices.onlyProblems) && (
                <div className="px-5 pb-1">
                  <OnlyProblemsToggle pressed={!!choices.onlyProblems} />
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
                            {group.band && (
                              <span className="rounded-full border border-violet bg-violet/20 px-2 py-0.5 text-caption-lg text-ink">{BAND_LABEL[group.band]}</span>
                            )}
                            {group.step && (
                              <span className="rounded-full border border-violet/40 px-2 py-0.5 text-caption-lg text-violet-soft">{STAGE_LABEL[group.step]}</span>
                            )}
                          </Link>
                          {group.reason && <p className="mt-1 text-label leading-relaxed text-mute">Por quê: {group.reason}</p>}
                          {group.unReason && <p className="text-label leading-relaxed text-mute">No curso: {UN_REASON_LABEL[group.unReason]}</p>}
                          {group.olympic && <p className="text-label leading-relaxed text-faint">Rumo ao olímpico: {group.olympic}</p>}
                        </>
                      ) : (
                        <p className="text-label font-medium uppercase tracking-[0.08em] text-faint">Revisões</p>
                      )}
                    </div>
                    <ul>
                      {group.tasks.map((task) =>
                        task.kind === 'desafio' && task.source !== 'review' ? (
                          <ProblemTaskRow
                            key={task.itemId}
                            task={task}
                            adjustable={isToday}
                            open={openProblem === problemIdOf(task)}
                            onToggle={() => setOpenProblem((id) => (id === problemIdOf(task) ? undefined : problemIdOf(task)))}
                          />
                        ) : (
                          <PlanTaskRow key={`${task.source}:${task.itemId}`} task={task} sessionDate={s.date} />
                        ),
                      )}
                    </ul>
                  </section>
                ))}
              </div>
              {s.tasks.some((t) => t.estimated) && <p className="px-5 pt-3 text-center text-label text-faint">Tempos são estimativas nominais do material.</p>}
            </div>
          )}

          <div className="px-5 pb-5 pt-3 empty:hidden">
            <AttemptFollowUp />
          </div>

          {done.length > 0 && pending.length > 0 && (
            <p className="border-t border-line/70 px-5 py-3 text-body-sm text-faint">Feitas hoje: {done.map((t) => t.title).join(' · ')}</p>
          )}
        </Card>
      </div>
    </>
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
  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="motivos-sem-sessao"
        className="inline-flex min-h-11 items-center gap-1 rounded-full px-1 text-body-sm font-semibold text-mute underline underline-offset-2 hover:text-ink"
      >
        {open ? 'Esconder os outros motivos' : `Ver todos os motivos (${reasons.length + 1})`}
      </button>
      {open && (
        <ul id="motivos-sem-sessao" className="mt-1 space-y-1 text-body leading-relaxed text-mute">
          {reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * Avisos do planejador (o que o plano não consegue fazer, o que ficou de fora), sob demanda: o resumo diz quantos
 * são e um toque mostra todos, com o texto do motor (ajustado só onde apontava para um lugar que não existe mais).
 */
function PlanNotices({ plans }: { plans: Plans }) {
  const [open, setOpen] = useState(false)
  const shown: Array<(typeof plans.current.notes)[number]['code']> = ['nudge-unmet', 'only-problems', 'olympic-gap', 'un-left-out', 'nothing-pending', 'no-material', 'custom-unplanned']
  const notices = [
    ...plans.current.limitations.filter((l) => l.code === 'no-challenges'),
    ...plans.current.notes.filter((n) => shown.includes(n.code)).sort((a, b) => shown.indexOf(a.code) - shown.indexOf(b.code)),
  ]
  if (!notices.length) return null
  return (
    <section aria-labelledby="notices-heading">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="avisos-do-plano"
        className="flex min-h-12 w-full items-center gap-3 rounded-2xl border border-line px-4 text-left text-body text-mute transition-colors hover:text-ink"
      >
        <Info size={18} className="shrink-0 text-violet-soft" aria-hidden />
        <span id="notices-heading" className="min-w-0 flex-1">
          Avisos do plano ({notices.length})
        </span>
        <ChevronDown size={18} className={cn('shrink-0 transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <Notice id="avisos-do-plano" className="mt-2 space-y-1">
          {notices.map((n) => (
            <p key={`${n.code}:${n.message}`}>{presentPlannerMessage(n)}</p>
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
      )}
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
  const plan =
    bank.status === 'ready' ? (
      <PlanCard plans={plans} />
    ) : (
      <div>
        {/* esqueleto com a forma do bloco "Agora"; o plano espera o banco para não sair parcial */}
        {bank.status === 'loading' && <Skeleton className="mt-6 h-56 w-full rounded-card" />}
        <BankStatus />
      </div>
    )

  return (
    <Page width="wide">
      <div className={TODAY_FRAME}>
        <TodayHeader date={formatToday()} title={bank.status === 'ready' ? greeting : 'Seu treino de hoje'} compact={greeting.length > 32} stable />

        <div className={cn(TODAY_COLUMNS, 'mt-3')}>
          <div className="flex flex-col gap-5">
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
            {bank.status === 'ready' && <PlanNotices plans={plans} />}
          </div>

          <aside className="mt-8 space-y-7 empty:hidden lg:mt-6">
            {bank.status === 'ready' && <StartingPoint />}
            <UpcomingExams />
            <Reviews />
            {bank.status === 'ready' && <SkillFocus />}
          </aside>
        </div>
      </div>
    </Page>
  )
}
