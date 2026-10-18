import { ArrowRight, ChevronRight, Compass, Route } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Brand } from '../components/Brand'
import { DemoBadge } from '../components/DemoNotice'
import { OrbitRing } from '../components/OrbitRing'
import { TYPE_META, TypeTag } from '../components/StudyMeta'
import { ButtonLink, Card, Eyebrow, Page } from '../components/ui'
import { EXAM_TYPE_LABEL } from '../data/exams'
import type { Module, StudyItem } from '../data/types'
import { cn } from '../lib/cn'
import { formatToday, relativeDay } from '../lib/date'
import { daysBetween, toDateKey, untilLabel } from '../lib/dateKey'
import { progressOf, splitReviews, statusOf, upcomingItems, useCatalog } from '../state/catalog'
import { useExams } from '../state/examStore'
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
  const next = exams.filter((e) => !e.done && e.date >= today).slice(0, EXAMS_ON_TODAY)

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

export default function TodayPage() {
  const state = useAtlasState()
  const catalog = useCatalog()

  const [next, after] = useMemo(() => upcomingItems(state, catalog, 2), [state, catalog])
  const module = next?.module ?? (state.focusModuleId ? catalog.moduleById.get(state.focusModuleId) : undefined)
  const items = module ? (catalog.itemsByModule.get(module.id) ?? []) : []
  const progress = progressOf(state, items)
  const started = next ? statusOf(state, next.item.id) === 'in_progress' || progress.hasData : false
  const hasActivities = catalog.itemById.size > 0
  const action = started ? 'Continuar' : 'Começar'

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

            <Card className="mt-5 overflow-hidden">
              {next ? (
                <>
                  <div className="p-5">
                    <div className="flex items-center justify-between gap-3">
                      <Eyebrow>Próxima atividade</Eyebrow>
                      <span className="font-mono text-[12px] text-faint">{next.module.code}</span>
                    </div>
                    <p className="mt-2 font-display text-[22px] font-medium leading-snug tracking-[-0.01em] text-ink">
                      {next.item.title}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <TypeTag type={next.item.type} />
                      <span className="text-line" aria-hidden>
                        ·
                      </span>
                      <span className="text-[13px] text-faint">{next.module.title}</span>
                    </div>
                    <ButtonLink
                      to={`/estudar/${next.item.id}`}
                      variant="primary"
                      size="lg"
                      className="mt-6 w-full"
                      aria-label={`${action}: ${TYPE_META[next.item.type].label} ${next.item.title}`}
                    >
                      {action}
                      <ArrowRight size={18} aria-hidden />
                    </ButtonLink>
                  </div>
                  {after && (
                    <Link
                      to={`/estudar/${after.item.id}`}
                      className="flex min-h-14 items-center gap-3 border-t border-line/70 px-5 py-3 transition-colors hover:bg-white/[0.02]"
                    >
                      <span className="shrink-0 text-[11px] font-medium uppercase tracking-[0.08em] text-faint">Depois</span>
                      <span className="min-w-0 flex-1 truncate text-[14px] text-mute">
                        {after.item.title}
                        {after.module !== next.module && <span className="font-mono text-[12px] text-faint"> · {after.module.code}</span>}
                      </span>
                      <span className="sr-only">, {TYPE_META[after.item.type].label}</span>
                      <ChevronRight size={17} className="shrink-0 text-faint" aria-hidden />
                    </Link>
                  )}
                </>
              ) : (
                <div className="flex flex-col items-center px-5 py-9 text-center">
                  <div className="flex size-12 items-center justify-center rounded-full border border-line text-violet-soft">
                    {hasActivities ? <Compass size={22} aria-hidden /> : <Route size={22} aria-hidden />}
                  </div>
                  <p className="mt-4 font-display text-[19px] font-medium text-ink">
                    {hasActivities ? 'Tudo em dia' : 'Nenhuma atividade cadastrada'}
                  </p>
                  <p className="mt-1 max-w-[30ch] text-[14px] text-mute">
                    {hasActivities ? 'Não há atividades pendentes na trilha.' : 'Abra um módulo da trilha para adicionar aulas.'}
                  </p>
                  <ButtonLink to="/trilha" variant="primary" size="lg" className="mt-6 w-full">
                    Ver a trilha
                  </ButtonLink>
                </div>
              )}
            </Card>
          </div>

          <aside className="mt-8 space-y-7 lg:mt-[92px]">
            <UpcomingExams />
            <Reviews />
            {module && items.length > 0 && <ModuleProgress module={module} items={items} activeId={next?.item.id} />}
          </aside>
        </div>
      </div>
    </Page>
  )
}
