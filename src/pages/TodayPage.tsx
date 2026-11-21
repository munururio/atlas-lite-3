import { BankStatus } from '../components/BankStatus'
import { useBank } from '../state/bank'
import { ArrowRight, ChartColumn, ChevronRight } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Brand } from '../components/Brand'
import { DemoBadge } from '../components/DemoNotice'
import { Mascot } from '../components/Mascot'
import { AttemptFollowUp } from '../components/OlympicItems'
import { OrbitRing } from '../components/OrbitRing'
import { minutesLabel, PlanTaskRow, SchoolBlockRow } from '../components/PlanItems'
import { problemIdOf, ProblemTaskRow } from '../components/SessionProblem'
import { TogglePill } from '../components/SkillMeta'
import { Button, ButtonLink, Card, Eyebrow, Notice, Page, ScreenHeader, Section } from '../components/ui'
import { ViewSwitch } from '../components/ViewSwitch'
import { BAND_LABEL } from '../curriculum/evidence'
import { STAGE_LABEL } from '../curriculum/knowledge'
import { UN_REASON_LABEL } from '../curriculum/select'
import { skillById } from '../curriculum/skills'
import { EXAM_TYPE_LABEL } from '../data/exams'
import { cn } from '../lib/cn'
import { formatToday, relativeDay } from '../lib/date'
import { daysBetween, formatDay, toDateKey, untilLabel } from '../lib/dateKey'
import { listPt } from '../lib/text'
import { greetingFor, situationFrom } from '../planner/greeting'
import { usePlans, type Plans } from '../planner/plans'
import type { PlannedTask } from '../planner/types'
import { progressOf, splitReviews, statusOf, useCatalog } from '../state/catalog'
import { useExams } from '../state/examStore'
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

/** Próximas provas da escola, discretas: matéria, tipo e quantos dias faltam. */
function UpcomingExams() {
  const exams = useExams()
  const today = toDateKey()
  const upcoming = exams.filter((e) => !e.done && e.date >= today)
  // várias provas no mesmo dia aparecem todas, mesmo passando do resumo
  const cut = upcoming[EXAMS_ON_TODAY - 1]?.date
  const next = upcoming.filter((e, i) => i < EXAMS_ON_TODAY || e.date === cut)

  return (
    <SecondarySection id="exams-heading" title="Provas" link={{ to: '/agenda', label: 'Agenda' }}>
      {next.length > 0 ? (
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
      ) : (
        <p className="px-1 py-1.5 text-body text-faint">Nenhuma prova marcada.</p>
      )}
    </SecondarySection>
  )
}

function Reviews() {
  const state = useAtlasState()
  const catalog = useCatalog()
  const { due, upcoming } = splitReviews(state, catalog)
  return (
    <SecondarySection id="reviews-heading" title="Revisões" link={{ to: '/revisao', label: 'Abrir' }}>
      <Link to="/revisao" className="flex min-h-11 items-center gap-2 px-1 py-1.5 text-body-lg">
        {due.length > 0 ? (
          <>
            <span className="size-1.5 rounded-full bg-violet" aria-hidden />
            <span className="text-ink">{due.length === 1 ? '1 para revisar hoje' : `${due.length} para revisar hoje`}</span>
          </>
        ) : upcoming.length > 0 ? (
          <span className="text-faint">Próxima {relativeDay(upcoming[0].dueAt)}</span>
        ) : (
          <span className="text-body text-faint">Nenhuma revisão marcada.</span>
        )}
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

const PREVIEW_TASKS = 4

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

/** O cartão da sessão com o mascote em pé na borda de cima (só decoração, fora da árvore de acessibilidade). */
function HeroFrame({ mascot, children }: { mascot: boolean; children: ReactNode }) {
  return (
    <div className="relative">
      {mascot && <Mascot className="absolute -top-[58px] right-1 z-10 w-[72px]" />}
      {children}
    </div>
  )
}

/** O plano em primeiro lugar: a sessão de hoje ou a próxima, com tarefas e carga nominal. */
function PlanCard({ plans }: { plans: Plans }) {
  const roadmap = useRoadmap()
  const choices = useTodayChoices()
  const [expanded, setExpanded] = useState(false)
  /** o problema aberto na sessão (um por vez) */
  const [openProblem, setOpenProblem] = useState<string>()
  const session = plans.todaySession ?? plans.upcoming
  // o problema aberto saiu da lista (registrado, pausado ou trocado): fecha
  const stillOpen = session?.tasks.some((t) => !t.done && t.kind === 'desafio' && problemIdOf(t) === openProblem)
  useEffect(() => {
    if (openProblem && !stillOpen) setOpenProblem(undefined)
  }, [openProblem, stillOpen])
  const isToday = !!plans.todaySession
  const blockedToday = plans.current.blockedDays.find((d) => d.date === plans.today)
  // em dia de prova a escola vem antes deste cartão; o mascote só aparece quando o cartão abre a tela
  const mascot = !blockedToday

  // véspera ou dia de prova: hoje a escola vem primeiro, sem matemática nova
  if (!isToday && blockedToday) {
    return (
      <HeroFrame mascot={mascot}>
        <Card className="surface-hero border-transparent p-5">
          <Eyebrow>Matemática</Eyebrow>
          <p className="mt-2 font-display text-heading-sm font-bold leading-snug text-ink">Hoje sem matemática</p>
          <p className="mt-1 text-body leading-relaxed text-mute">
            {blockedToday.kind === 'eve'
              ? `Amanhã tem prova de ${listPt(blockedToday.subjects)}: hoje a prioridade é a escola.`
              : `Hoje tem prova de ${listPt(blockedToday.subjects)}.`}{' '}
            O treino olímpico continua na próxima sessão, sem dívida.
          </p>
          {plans.upcoming && (
            <Link
              to="/semana"
              className="mt-3 flex min-h-11 items-center gap-2 rounded-full px-1 text-body text-mute hover:text-ink"
            >
              <span className="text-faint">Próxima sessão:</span>
              <span className="min-w-0 flex-1 truncate text-ink">{formatDay(plans.upcoming.date)}</span>
              <ChevronRight size={16} aria-hidden />
            </Link>
          )}
        </Card>
      </HeroFrame>
    )
  }

  if (!session) {
    const next = roadmap.stages[0]?.skills[0]
    const reasons = [...plans.current.limitations, ...plans.next.limitations].map((l) => l.message)
    return (
      <HeroFrame mascot={mascot}>
        <Card className="surface-hero border-transparent p-5">
          <Eyebrow>Plano da semana</Eyebrow>
          <p className="mt-2 font-display text-heading-sm font-bold leading-snug text-ink">Nenhuma sessão planejada</p>
          <ul className="mt-2 space-y-1 text-body leading-relaxed text-mute">
            {[...new Set(reasons)].slice(0, 3).map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
          <ButtonLink to="/semana" variant="secondary" size="lg" className="mt-6 w-full">
            Ajustar a semana
          </ButtonLink>
          {next && (
            <Link
              to={`/habilidade/${next.skill.id}`}
              className="mt-3 flex min-h-11 items-center gap-2 rounded-full px-1 text-body text-mute hover:text-ink"
            >
              <span className="text-faint">Agora no caminho:</span>
              <span className="min-w-0 flex-1 truncate">{next.skill.name}</span>
              <ChevronRight size={16} aria-hidden />
            </Link>
          )}
        </Card>
      </HeroFrame>
    )
  }

  const pending = session.tasks.filter((t) => !t.done)
  const done = session.tasks.filter((t) => t.done)
  const first = pending[0]
  const visible = expanded ? pending : pending.slice(0, PREVIEW_TASKS)
  const kind = session.kind === 'required' ? 'obrigatória' : 'opcional'
  // um problema em andamento (pausado antes) vem primeiro: a sessão continua de onde parou
  const action = !isToday ? 'Adiantar' : done.length || first?.problem?.role === 'andamento' ? 'Continuar' : 'Começar'
  // tempo olímpico (D7): quanto da sessão é de problemas e quanto é de curso, que só entra com motivo
  const sum = (tasks: PlannedTask[]) => tasks.reduce((total, t) => total + t.minutes, 0)
  const problemMinutes = sum(session.tasks.filter((t) => t.kind === 'desafio'))
  const unMinutes = sum(session.tasks.filter((t) => t.kind !== 'desafio' && t.source !== 'review'))
  const unPending = pending.some((t) => t.kind !== 'desafio' && t.source !== 'review')
  const openFirst = () => {
    if (!first) return
    setExpanded(true)
    setOpenProblem(problemIdOf(first))
  }

  return (
    <HeroFrame mascot={mascot}>
      <Card className="overflow-hidden">
        <div className="surface-hero px-5 pb-5 pt-5">
          <div className="flex items-center justify-between gap-3">
            <Eyebrow>{isToday ? `Sessão de hoje · ${kind}` : 'Próxima sessão'}</Eyebrow>
            <span className="shrink-0 whitespace-nowrap font-mono text-label text-faint tabular">~{minutesLabel(session.plannedMinutes)}</span>
          </div>
          <p className="mt-2 font-display text-[length:calc(var(--text-heading-sm)+1px)] font-bold leading-snug tracking-[-0.01em] text-ink">
            {isToday ? (first ? (first.source === 'review' ? `Revisar: ${first.title}` : first.title) : 'Sessão concluída') : formatDay(session.date)}
          </p>
          <p className="mt-1 text-body-sm text-faint">
            {isToday
              ? first
                ? `${pending.length} ${pending.length === 1 ? 'atividade' : 'atividades'} pela frente${done.length ? ` · ${done.length} feitas` : ''}`
                : 'Tudo o que estava planejado para hoje foi feito. Nada novo entra hoje.'
              : `${kind} · ${session.tasks.length} ${session.tasks.length === 1 ? 'atividade' : 'atividades'}`}
          </p>
          {problemMinutes > 0 && (
            <p className="mt-1 text-body-sm text-faint">
              Tempo olímpico: {minutesLabel(problemMinutes)} de problemas
              {unMinutes > 0 ? ` · ${minutesLabel(unMinutes)} de curso, com motivo` : ' · sessão só de problemas'}
            </p>
          )}
          {isToday && (unPending || choices.onlyProblems) && (
            <div className="mt-3">
              <TogglePill pressed={!!choices.onlyProblems} onClick={() => setOnlyProblems(!choices.onlyProblems)}>
                Só problemas hoje
              </TogglePill>
            </div>
          )}
          {isToday && session.tasks.length > 0 && (
            // o mesmo número já está no texto acima ("N pela frente · M feitas"); a barra é só o desenho dele
            <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-ink/15" aria-hidden>
              {/* 0 feitas: trilho vazio; com alguma feita, ao menos um ponto visível */}
              {done.length > 0 && (
                <div className="h-full min-w-2.5 rounded-full bg-(image:--gradient-progress)" style={{ width: `${(done.length / session.tasks.length) * 100}%` }} />
              )}
            </div>
          )}
        </div>

        {pending.length > 0 && (
          <>
            <div className="pt-1">
              {groupBySkill(visible).map((group) => (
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
                        <PlanTaskRow key={`${task.source}:${task.itemId}`} task={task} sessionDate={session.date} />
                      ),
                    )}
                  </ul>
                </section>
              ))}
            </div>
            {pending.length > PREVIEW_TASKS && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="mx-5 flex h-10 items-center text-body-sm text-mute hover:text-ink"
                aria-expanded={expanded}
              >
                {expanded ? 'Mostrar menos' : `Ver todas (${pending.length})`}
              </button>
            )}
            <div className="px-5 pb-5 pt-3">
              <AttemptFollowUp />
              {first.kind === 'desafio' && first.source !== 'review' ? (
                // o problema abre aqui mesmo: registrar, pausar e pedir dica sem sair da sessão
                openProblem !== problemIdOf(first) && (
                  <Button onClick={openFirst} variant="primary" size="lg" className="mt-3 w-full" aria-label={`${action}: ${first.title}`}>
                    {action}
                    <ArrowRight size={18} aria-hidden />
                  </Button>
                )
              ) : (
                <ButtonLink to={taskHref(first)} variant="primary" size="lg" className="mt-3 w-full" aria-label={`${action}: ${first.title}`}>
                  {action}
                  <ArrowRight size={18} aria-hidden />
                </ButtonLink>
              )}
              {session.tasks.some((t) => t.estimated) && (
                <p className="mt-3 text-center text-label text-faint">Tempos são estimativas nominais do material.</p>
              )}
            </div>
          </>
        )}

        {pending.length === 0 && (
          <div className="px-5 pb-5 pt-3">
            <AttemptFollowUp />
            {plans.upcoming && (
              <p className="text-body text-mute">
                Próxima sessão: <span className="text-ink">{formatDay(plans.upcoming.date)}</span>
              </p>
            )}
          </div>
        )}

        {done.length > 0 && pending.length > 0 && (
          <p className="border-t border-line/70 px-5 py-3 text-body-sm text-faint">
            Feitas hoje: {done.map((t) => t.title).join(' · ')}
          </p>
        )}
      </Card>
    </HeroFrame>
  )
}

/** O que o plano não consegue fazer (sem desafio cadastrado, nada pendente), dito em Hoje. */
function PlanNotices({ plans }: { plans: Plans }) {
  const shown: Array<(typeof plans.current.notes)[number]['code']> = ['nudge-unmet', 'only-problems', 'olympic-gap', 'un-left-out', 'nothing-pending', 'no-material', 'custom-unplanned']
  const notices = [
    ...plans.current.limitations.filter((l) => l.code === 'no-challenges'),
    ...plans.current.notes.filter((n) => shown.includes(n.code)).sort((a, b) => shown.indexOf(a.code) - shown.indexOf(b.code)),
  ]
  if (!notices.length) return null
  return (
    <Notice className="mt-4 space-y-1">
      {notices.map((n) => (
        <p key={`${n.code}:${n.message}`}>{n.message}</p>
      ))}
      <div className="flex flex-wrap gap-x-4">
        {notices.some((n) => n.code === 'no-challenges' || n.code === 'no-material') && (
          <Link to="/desafios" className="inline-flex h-9 items-center gap-0.5 text-mute underline underline-offset-2 hover:text-ink">
            Banco olímpico
            <ChevronRight size={14} aria-hidden />
          </Link>
        )}
        {notices.some((n) => n.code === 'custom-unplanned') && (
          <Link to="/trilha?ver=materiais" className="inline-flex h-9 items-center gap-0.5 text-mute underline underline-offset-2 hover:text-ink">
            Seus módulos
            <ChevronRight size={14} aria-hidden />
          </Link>
        )}
      </div>
    </Notice>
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

  return (
    <Page width="wide">
      <div className="mx-auto max-w-[560px] lg:max-w-none">
        <header className="flex h-12 items-center justify-between">
          <Brand />
          <div className="flex items-center gap-2">
            <Link
              to="/progresso"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3 text-label font-medium text-mute transition-colors hover:text-ink"
            >
              <ChartColumn size={14} className="text-violet-soft" aria-hidden />
              Progresso
            </Link>
            <DemoBadge />
          </div>
        </header>

        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-12">
          <div>
            <ScreenHeader
              layout="dated"
              eyebrow={<p className="text-body-sm text-faint">{formatToday()}</p>}
              title={bank.status === 'ready' ? greeting : 'Seu treino de hoje'}
              titleClassName="text-balance"
              compact={greeting.length > 32}
            />
            <div className="mt-4">
              <ViewSwitch />
            </div>
            {/* véspera ou dia de prova: a escola vem antes da matemática */}
            <div className="mt-5 flex flex-col gap-5">
              {plans.current.blockedDays.some((d) => d.date === plans.today) ? (
                <>
                  <SchoolToday plans={plans} />
                  {bank.status === 'ready' ? <PlanCard plans={plans} /> : <BankStatus />}
                </>
              ) : (
                <>
                  {bank.status === 'ready' ? <PlanCard plans={plans} /> : <BankStatus />}
                  <SchoolToday plans={plans} />
                </>
              )}
            </div>
            {bank.status === 'error' && <ButtonLink to="/trilha?ver=materiais" variant="secondary" className="mt-3">Abrir materiais do curso</ButtonLink>}
            {bank.status === 'ready' && <PlanNotices plans={plans} />}
          </div>

          <aside className="mt-8 space-y-7 lg:mt-plan-column-offset">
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
