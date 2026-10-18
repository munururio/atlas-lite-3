import { ArrowRight, ChevronRight, Compass, Layers, RotateCcw } from 'lucide-react'
import { useMemo } from 'react'
import { Link } from 'react-router'
import { Brand } from '../components/Brand'
import { DemoBadge } from '../components/DemoNotice'
import { OrbitRing } from '../components/OrbitRing'
import { TYPE_META, TypeTag } from '../components/StudyMeta'
import { ButtonLink, Card, Eyebrow, Page, chipClass } from '../components/ui'
import { EXAM_TYPE_LABEL } from '../data/exams'
import { cn } from '../lib/cn'
import { formatToday, relativeDay } from '../lib/date'
import { daysBetween, toDateKey, untilLabel } from '../lib/dateKey'
import { findNextUp, progressOf, splitReviews, statusOf, useCatalog } from '../state/catalog'
import { useExams } from '../state/examStore'
import { useAtlasState } from '../state/store'

const EXAMS_ON_TODAY = 2

/** Próximas provas da escola, discretas: matéria, tipo e quantos dias faltam. */
function UpcomingExams() {
  const exams = useExams()
  const today = toDateKey()
  const next = exams.filter((e) => !e.done && e.date >= today).slice(0, EXAMS_ON_TODAY)

  return (
    <section className="mt-5" aria-labelledby="exams-heading">
      <div className="flex items-center justify-between px-1">
        <Eyebrow>
          <span id="exams-heading">Provas</span>
        </Eyebrow>
        <Link
          to="/agenda"
          className="-mr-2 inline-flex h-10 items-center gap-0.5 rounded-full px-2 text-[13px] text-mute transition-colors hover:text-ink"
        >
          Agenda
          <ChevronRight size={15} aria-hidden />
        </Link>
      </div>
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
    </section>
  )
}

export default function TodayPage() {
  const state = useAtlasState()
  const catalog = useCatalog()

  const next = useMemo(() => findNextUp(state, catalog), [state, catalog])
  const module = next?.module ?? (state.focusModuleId ? catalog.moduleById.get(state.focusModuleId) : undefined)
  const items = module ? (catalog.itemsByModule.get(module.id) ?? []) : []
  const progress = progressOf(state, items)
  const activeIndex = next ? items.indexOf(next.item) : undefined
  const reviews = splitReviews(state, catalog)
  const started = next ? statusOf(state, next.item.id) === 'in_progress' || progress.hasData : false

  const reviewLabel = reviews.due.length
    ? `${reviews.due.length} para revisar`
    : reviews.upcoming.length
      ? `Revisão ${relativeDay(reviews.upcoming[0].dueAt)}`
      : 'Sem revisões'

  return (
    <Page>
      <header className="flex h-12 items-center justify-between">
        <Brand />
        <DemoBadge />
      </header>

      <div className="pb-2 pt-6">
        <p className="text-[13px] text-faint">{formatToday()}</p>
        <h1 className="mt-1 font-display text-[30px] font-medium leading-tight tracking-[-0.025em] text-ink">
          Vamos estudar?
        </h1>
      </div>

      {module && items.length > 0 && (
        <Link
          to={`/trilha/${module.id}`}
          className="group relative -mx-2 mt-4 block rounded-[28px] px-2 pb-1 pt-4 text-center"
          aria-label={`${module.code}, ${module.title}: ${progress.done} de ${progress.total} atividades concluídas`}
        >
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-8 top-10 h-28 rounded-full bg-violet/10 blur-3xl"
          />
          <p className="relative text-[13px] text-mute">
            <span className="font-mono text-faint">{module.code}</span>
            <span className="mx-2 text-line">/</span>
            {module.title}
          </p>
          <OrbitRing
            statuses={items.map((item) => statusOf(state, item.id))}
            activeIndex={activeIndex}
            label={`${progress.done}/${progress.total}`}
            className="relative mx-auto mt-2 w-full max-w-[360px] md:max-w-[440px] transition-transform duration-500 group-hover:scale-[1.015]"
          />
        </Link>
      )}

      <Card className="mt-4 p-5">
        {next ? (
          <>
            <Eyebrow>{next.item.type === 'lesson' ? 'Próxima aula' : 'A seguir'}</Eyebrow>
            <p className="mt-2 font-display text-[21px] font-medium leading-snug tracking-[-0.01em] text-ink">
              {next.item.title}
            </p>
            <div className="mt-2 flex items-center gap-2">
              <TypeTag type={next.item.type} />
              <span className="text-line" aria-hidden>
                ·
              </span>
              <span className="text-[13px] text-faint">Curso</span>
            </div>
            <ButtonLink
              to={`/estudar/${next.item.id}`}
              variant="primary"
              size="lg"
              className="mt-6 w-full"
              aria-label={`${started ? 'Continuar' : 'Começar'}: ${TYPE_META[next.item.type].label} ${next.item.title}`}
            >
              {started ? 'Continuar' : 'Começar'}
              <ArrowRight size={18} aria-hidden />
            </ButtonLink>
          </>
        ) : (
          <div className="flex flex-col items-center py-4 text-center">
            <div className="flex size-12 items-center justify-center rounded-full border border-line text-violet-soft">
              <Compass size={22} aria-hidden />
            </div>
            <p className="mt-4 font-display text-[19px] font-medium text-ink">Tudo em dia</p>
            <p className="mt-1 text-[14px] text-mute">Escolha um módulo para seguir.</p>
            <ButtonLink to="/trilha" variant="primary" size="lg" className="mt-6 w-full">
              Escolher módulo
            </ButtonLink>
          </div>
        )}
      </Card>

      <UpcomingExams />

      <div className="mt-5 flex flex-wrap gap-2">
        <Link to="/revisao" className={chipClass}>
          <RotateCcw size={15} aria-hidden />
          {reviewLabel}
          {reviews.due.length > 0 && <span className="size-1.5 rounded-full bg-violet" aria-hidden />}
        </Link>
        {module && (
          <Link to={`/trilha/${module.id}`} className={chipClass}>
            <Layers size={15} aria-hidden />
            Ver módulo
          </Link>
        )}
      </div>
    </Page>
  )
}
