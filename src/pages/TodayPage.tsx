import { ArrowRight, ChevronRight } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Brand } from '../components/Brand'
import { DemoBadge } from '../components/DemoNotice'
import { OrbitRing } from '../components/OrbitRing'
import { minutesLabel, PlanTaskRow, SchoolBlockRow } from '../components/PlanItems'
import { ButtonLink, Card, Eyebrow, Page } from '../components/ui'
import { ViewSwitch } from '../components/ViewSwitch'
import { EXAM_TYPE_LABEL } from '../data/exams'
import type { Module, StudyItem } from '../data/types'
import { cn } from '../lib/cn'
import { formatToday, relativeDay } from '../lib/date'
import { listPt } from '../lib/text'
import { daysBetween, formatDay, toDateKey, untilLabel } from '../lib/dateKey'
import { usePlans, type Plans } from '../planner/plans'
import { progressOf, splitReviews, statusOf, upcomingItems, useCatalog } from '../state/catalog'
import { useExams } from '../state/examStore'
import { useSkills } from '../state/skills'
import { useAtlasState } from '../state/store'

const EXAMS_ON_TODAY = 2

/** Bloco secundário: título pequeno, atalho à direita e conteúdo enxuto. */
function Section({ id, title, link, children }: { id: string; title: string; link: { to: string; label: string }; children: ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <div className="flex items-center justify-between px-1">
        <Eyebrow>
          <span id={id}>{title}</span>
        </Eyebrow>
        <Link
          to={link.to}
          className="-mr-2 inline-flex h-10 items-center gap-0.5 rounded-full px-2 text-[13px] text-mute transition-colors hover:text-ink"
        >
          {link.label}
          <ChevronRight size={15} aria-hidden />
        </Link>
      </div>
      {children}
    </section>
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
    <Section id="exams-heading" title="Provas" link={{ to: '/agenda', label: 'Agenda' }}>
      {next.length > 0 ? (
        <ul>
          {next.map((exam, i) => {
            const days = daysBetween(today, exam.date)
            return (
              <li key={exam.id} className={cn(i > 0 && 'border-t border-line/60')}>
                <Link to={`/agenda?dia=${exam.date}`} className="flex min-h-11 items-center gap-3 px-1 py-1.5">
                  <span className="min-w-0 flex-1 truncate text-[15px] text-ink">
                    {exam.subject}
                    <span className="text-faint"> · {EXAM_TYPE_LABEL[exam.type]}</span>
                  </span>
                  <span className={cn('shrink-0 font-mono text-[12px] tabular', days <= 3 ? 'text-violet-soft' : 'text-faint')}>
                    {untilLabel(days)}
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="px-1 py-1.5 text-[14px] text-faint">Nenhuma prova marcada.</p>
      )}
    </Section>
  )
}

function Reviews() {
  const state = useAtlasState()
  const catalog = useCatalog()
  const { due, upcoming } = splitReviews(state, catalog)
  return (
    <Section id="reviews-heading" title="Revisões" link={{ to: '/revisao', label: 'Abrir' }}>
      <Link to="/revisao" className="flex min-h-11 items-center gap-2 px-1 py-1.5 text-[15px]">
        {due.length > 0 ? (
          <>
            <span className="size-1.5 rounded-full bg-violet" aria-hidden />
            <span className="text-ink">{due.length === 1 ? '1 para revisar hoje' : `${due.length} para revisar hoje`}</span>
          </>
        ) : upcoming.length > 0 ? (
          <span className="text-faint">Próxima {relativeDay(upcoming[0].dueAt)}</span>
        ) : (
          <span className="text-[14px] text-faint">Nenhuma revisão marcada.</span>
        )}
      </Link>
    </Section>
  )
}

/** Enquanto o Atlas não sabe o que você conhece, ele pergunta (sem supor). */
function StartingPoint() {
  const { knowledge } = useSkills()
  if (knowledge.onboardedAt) return null
  return (
    <Section id="start-heading" title="Ponto de partida" link={{ to: '/ponto-de-partida', label: 'Definir' }}>
      <p className="px-1 py-1.5 text-[14px] leading-relaxed text-mute">
        O Atlas ainda não sabe o que você já conhece. Responda por área para ele organizar o seu caminho.
      </p>
    </Section>
  )
}

/** Progresso do módulo em foco: o anel fica como apoio visual, não como protagonista. */
function ModuleProgress({ module, items, activeId }: { module: Module; items: StudyItem[]; activeId?: string }) {
  const state = useAtlasState()
  const progress = progressOf(state, items)
  const activeIndex = activeId ? items.findIndex((i) => i.id === activeId) : -1
  return (
    <Section id="progress-heading" title="Módulo" link={{ to: `/trilha/${module.id}`, label: 'Ver' }}>
      <Link
        to={`/trilha/${module.id}`}
        className="mt-1 flex items-center gap-4 rounded-card px-1 py-1 transition-colors hover:bg-white/[0.02]"
        aria-label={`${module.code}, ${module.title}: ${progress.done} de ${progress.total} atividades concluídas`}
      >
        <OrbitRing
          statuses={items.map((item) => statusOf(state, item.id))}
          activeIndex={activeIndex >= 0 ? activeIndex : undefined}
          className="w-[148px] shrink-0"
        />
        <span className="min-w-0 flex-1">
          <span className="block font-mono text-[12px] text-faint">{module.code}</span>
          <span className="mt-0.5 block text-[15px] leading-snug text-ink">{module.title}</span>
          <span className="mt-1 block text-[13px] text-mute tabular">
            {progress.done} de {progress.total} concluídas
          </span>
        </span>
      </Link>
    </Section>
  )
}

const PREVIEW_TASKS = 4

/** O plano em primeiro lugar: a sessão de hoje ou a próxima, com tarefas e carga nominal. */
function PlanCard({ plans }: { plans: Plans }) {
  const state = useAtlasState()
  const catalog = useCatalog()
  const [expanded, setExpanded] = useState(false)
  const session = plans.todaySession ?? plans.upcoming
  const isToday = !!plans.todaySession
  const blockedToday = plans.current.blockedDays.find((d) => d.date === plans.today)

  // véspera ou dia de prova: hoje a escola vem primeiro, sem matemática nova
  if (!isToday && blockedToday) {
    return (
      <Card className="p-5">
        <Eyebrow>Matemática</Eyebrow>
        <p className="mt-2 font-display text-[20px] font-medium leading-snug text-ink">Hoje sem matemática</p>
        <p className="mt-1 text-[14px] leading-relaxed text-mute">
          {blockedToday.kind === 'eve'
            ? `Amanhã tem prova de ${listPt(blockedToday.subjects)}: hoje a prioridade é a escola.`
            : `Hoje tem prova de ${listPt(blockedToday.subjects)}.`}{' '}
          O treino olímpico continua na próxima sessão, sem dívida.
        </p>
        {plans.upcoming && (
          <Link
            to="/semana"
            className="mt-3 flex min-h-11 items-center gap-2 rounded-full px-1 text-[14px] text-mute hover:text-ink"
          >
            <span className="text-faint">Próxima sessão:</span>
            <span className="min-w-0 flex-1 truncate text-ink">{formatDay(plans.upcoming.date)}</span>
            <ChevronRight size={16} aria-hidden />
          </Link>
        )}
      </Card>
    )
  }

  if (!session) {
    const [next] = upcomingItems(state, catalog, 1)
    const reasons = [...plans.current.limitations, ...plans.next.limitations].map((l) => l.message)
    return (
      <Card className="p-5">
        <Eyebrow>Plano da semana</Eyebrow>
        <p className="mt-2 font-display text-[20px] font-medium leading-snug text-ink">Nenhuma sessão planejada</p>
        <ul className="mt-2 space-y-1 text-[14px] leading-relaxed text-mute">
          {[...new Set(reasons)].slice(0, 3).map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
        <ButtonLink to="/semana" variant="secondary" size="lg" className="mt-6 w-full">
          Ajustar a semana
        </ButtonLink>
        {next && (
          <Link
            to={`/estudar/${next.item.id}`}
            className="mt-3 flex min-h-11 items-center gap-2 rounded-full px-1 text-[14px] text-mute hover:text-ink"
          >
            <span className="text-faint">Fora do plano:</span>
            <span className="min-w-0 flex-1 truncate">{next.item.title}</span>
            <ChevronRight size={16} aria-hidden />
          </Link>
        )}
      </Card>
    )
  }

  const pending = session.tasks.filter((t) => !t.done)
  const done = session.tasks.filter((t) => t.done)
  const first = pending[0]
  const visible = expanded ? pending : pending.slice(0, PREVIEW_TASKS)
  const kind = session.kind === 'required' ? 'obrigatória' : 'opcional'
  const action = !isToday ? 'Adiantar' : done.length ? 'Continuar' : 'Começar'

  return (
    <Card className="overflow-hidden">
      <div className="px-5 pt-5">
        <div className="flex items-center justify-between gap-3">
          <Eyebrow>{isToday ? `Sessão de hoje · ${kind}` : 'Próxima sessão'}</Eyebrow>
          <span className="font-mono text-[12px] text-faint tabular">~{minutesLabel(session.plannedMinutes)}</span>
        </div>
        <p className="mt-2 font-display text-[21px] font-medium leading-snug tracking-[-0.01em] text-ink">
          {isToday ? (first ? (first.source === 'review' ? `Revisar: ${first.title}` : first.title) : 'Sessão concluída') : formatDay(session.date)}
        </p>
        <p className="mt-1 text-[13px] text-faint">
          {isToday
            ? first
              ? `${pending.length} ${pending.length === 1 ? 'atividade' : 'atividades'} pela frente${done.length ? ` · ${done.length} feitas` : ''}`
              : 'Tudo o que estava planejado para hoje foi feito. Nada novo entra hoje.'
            : `${kind} · ${session.tasks.length} ${session.tasks.length === 1 ? 'atividade' : 'atividades'}`}
        </p>
      </div>

      {pending.length > 0 && (
        <>
          <ul className="mt-3 border-t border-line/70 px-3">
            {visible.map((task) => (
              <PlanTaskRow key={`${task.source}:${task.itemId}`} task={task} sessionDate={session.date} />
            ))}
          </ul>
          {pending.length > PREVIEW_TASKS && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="mx-5 flex h-10 items-center text-[13px] text-mute hover:text-ink"
              aria-expanded={expanded}
            >
              {expanded ? 'Mostrar menos' : `Ver todas (${pending.length})`}
            </button>
          )}
          <div className="px-5 pb-5 pt-3">
            <ButtonLink
              to={first.source === 'review' ? `/revisao?item=${encodeURIComponent(first.itemId)}` : `/estudar/${first.itemId}`}
              variant="primary"
              size="lg"
              className="w-full"
              aria-label={`${action}: ${first.title}`}
            >
              {action}
              <ArrowRight size={18} aria-hidden />
            </ButtonLink>
            {session.tasks.some((t) => t.estimated) && (
              <p className="mt-3 text-center text-[12px] text-faint">Tempos são estimativas do cronograma do curso.</p>
            )}
          </div>
        </>
      )}

      {pending.length === 0 && (
        <div className="px-5 pb-5 pt-3">
          {plans.upcoming && (
            <p className="text-[14px] text-mute">
              Próxima sessão: <span className="text-ink">{formatDay(plans.upcoming.date)}</span>
            </p>
          )}
        </div>
      )}

      {done.length > 0 && pending.length > 0 && (
        <p className="border-t border-line/70 px-5 py-3 text-[13px] text-faint">
          Feitas hoje: {done.map((t) => t.title).join(' · ')}
        </p>
      )}
    </Card>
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
          <span className="font-mono text-[12px] text-faint tabular">{pending ? `~${minutesLabel(pending)}` : 'feito'}</span>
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

export default function TodayPage() {
  const state = useAtlasState()
  const catalog = useCatalog()
  const plans = usePlans()

  const [next] = useMemo(() => upcomingItems(state, catalog, 1), [state, catalog])
  const module = next?.module ?? (state.focusModuleId ? catalog.moduleById.get(state.focusModuleId) : undefined)
  const items = module ? (catalog.itemsByModule.get(module.id) ?? []) : []

  return (
    <Page width="wide">
      <div className="mx-auto max-w-[560px] lg:max-w-none">
        <header className="flex h-12 items-center justify-between">
          <Brand />
          <DemoBadge />
        </header>

        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-12">
          <div>
            <div className="pb-2 pt-6">
              <p className="text-[13px] text-faint">{formatToday()}</p>
              <h1 className="mt-1 font-display text-[30px] font-medium leading-tight tracking-[-0.025em] text-ink">
                Vamos estudar?
              </h1>
            </div>
            <div className="mt-4">
              <ViewSwitch />
            </div>
            {/* véspera ou dia de prova: a escola vem antes da matemática */}
            <div className="mt-5 flex flex-col gap-5">
              {plans.current.blockedDays.some((d) => d.date === plans.today) ? (
                <>
                  <SchoolToday plans={plans} />
                  <PlanCard plans={plans} />
                </>
              ) : (
                <>
                  <PlanCard plans={plans} />
                  <SchoolToday plans={plans} />
                </>
              )}
            </div>
          </div>

          <aside className="mt-8 space-y-7 lg:mt-[92px]">
            <StartingPoint />
            <UpcomingExams />
            <Reviews />
            {module && items.length > 0 && <ModuleProgress module={module} items={items} activeId={next?.item.id} />}
          </aside>
        </div>
      </div>
    </Page>
  )
}
