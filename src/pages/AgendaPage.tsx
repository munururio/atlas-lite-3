import { AccordionDetails, ExpandChevron } from '../components/Collapse'
import { ArrowLeft, CalendarPlus, ChevronRight, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { ExamSheet } from '../components/ExamSheet'
import { MonthCalendar } from '../components/MonthCalendar'
import { MobileSecondaryNav } from '../components/SecondaryNav'
import { StatusIcon } from '../components/StudyMeta'
import { toast } from '../components/Toast'
import { Button, ButtonLink, Card, EmptyState, IconButton, ListRow, Page, ScreenHeader, Section } from '../components/ui'
import { DIFFICULTY_LABEL, EXAM_TYPE_LABEL, type ExamView } from '../data/exams'
import { cn } from '../lib/cn'
import { capitalize, dateFromKey, daysBetween, formatDay, formatShortMonth, isDateKey, toDateKey, untilLabel } from '../lib/dateKey'
import { useGoBack } from '../lib/nav'
import { groupByDate } from '../state/agenda'
import { dispatchExam, schoolCalendar, useExams, usePrep } from '../state/examStore'

type SheetState = { mode: 'new'; date: string } | { mode: 'edit'; id: string } | null

const monthName = new Intl.DateTimeFormat('pt-BR', { month: 'long' })

function examMeta(exam: ExamView) {
  return `${EXAM_TYPE_LABEL[exam.type]} · ${DIFFICULTY_LABEL[exam.difficulty]}`
}

export default function AgendaPage() {
  const goBack = useGoBack('/')
  const exams = useExams()
  const prep = usePrep()
  const today = toDateKey()
  const [params] = useSearchParams()
  const requested = params.get('dia')
  const initial = isDateKey(requested) ? requested : today

  const [selected, setSelected] = useState(initial)
  const [view, setView] = useState(() => {
    const d = dateFromKey(initial)
    return { year: d.getFullYear(), month: d.getMonth() }
  })
  const [sheet, setSheet] = useState<SheetState>(null)

  const byDate = useMemo(() => groupByDate(exams), [exams])
  const subjects = useMemo(() => [...new Set(exams.map((e) => e.subject))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [exams])
  const upcoming = exams.filter((e) => !e.done && e.date >= today)
  const dayExams = byDate.get(selected) ?? []
  const editing = sheet?.mode === 'edit' ? exams.find((e) => e.id === sheet.id) : undefined

  const upcomingByMonth = new Map<string, ExamView[]>()
  for (const exam of upcoming) {
    const key = exam.date.slice(0, 7)
    upcomingByMonth.set(key, [...(upcomingByMonth.get(key) ?? []), exam])
  }

  const toggleDone = (exam: ExamView) => {
    dispatchExam({ type: 'setDone', id: exam.id, done: !exam.done })
    toast(exam.done ? 'Desmarcada' : 'Realizada', {
      label: 'Desfazer',
      onAction: () => dispatchExam({ type: 'setDone', id: exam.id, done: exam.done }),
    })
  }

  return (
    <Page width="wide">
      <header className="flex h-12 items-center justify-between">
        <IconButton label="Voltar" onClick={goBack} className="-ml-3">
          <ArrowLeft size={22} aria-hidden />
        </IconButton>
        <MobileSecondaryNav />
      </header>
      <ScreenHeader
        title="Agenda"
        aside={
          <IconButton label="Nova prova" onClick={() => setSheet({ mode: 'new', date: selected })} className="border border-line">
            <Plus size={20} />
          </IconButton>
        }
      />

      <div className="mx-auto grid max-w-[560px] grid-cols-1 items-start gap-10 lg:max-w-none lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <div>
          <Card className="p-3 sm:p-4">
            <MonthCalendar
              year={view.year}
              month={view.month}
              onMonthChange={(year, month) => setView({ year, month })}
              selected={selected}
              onSelect={setSelected}
              today={today}
              examsByDate={byDate}
            />
          </Card>

          <section className="mt-6" aria-labelledby="day-heading">
            <h2 id="day-heading" className="px-1 text-body-sm font-medium text-mute">
              {formatDay(selected)}
            </h2>
            {dayExams.length > 0 ? (
              <ul className="mt-3 overflow-hidden rounded-card border border-line/80 bg-surface shadow-card">
                {dayExams.map((exam, i) => (
                  <ListRow key={exam.id} divided={i > 0} className="flex items-center">
                    <button
                      type="button"
                      onClick={() => toggleDone(exam)}
                      aria-pressed={exam.done}
                      aria-label={`${exam.subject}: ${exam.done ? 'realizada. Desmarcar' : 'marcar como realizada'}`}
                      className="flex size-[60px] shrink-0 items-center justify-center transition-transform active:scale-90"
                    >
                      <StatusIcon status={exam.done ? 'done' : 'pending'} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSheet({ mode: 'edit', id: exam.id })}
                      className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3 py-2.5 pr-3 text-left transition-colors hover:bg-white/[0.02]"
                    >
                      <span className="min-w-0 flex-1">
                        <span className={cn('block truncate text-body-lg', exam.done ? 'text-mute' : 'text-ink')}>{exam.subject}</span>
                        <span className="mt-0.5 block text-body-sm text-faint">{examMeta(exam)}</span>
                        {exam.notes && <span className="mt-1 block truncate text-body-sm text-mute">{exam.notes}</span>}
                      </span>
                      <ChevronRight size={18} className="shrink-0 text-faint" aria-hidden />
                    </button>
                  </ListRow>
                ))}
              </ul>
            ) : (
              <p className="mt-3 rounded-2xl border border-dashed border-line px-4 py-4 text-body text-faint">Nenhuma prova neste dia.</p>
            )}
            <Button variant="ghost" className="mt-2 w-full" onClick={() => setSheet({ mode: 'new', date: selected })}>
              <Plus size={18} aria-hidden />
              Adicionar prova neste dia
            </Button>
          </section>
        </div>

        <div className="space-y-10">
          <Section heading={{ id: 'upcoming-heading', title: 'Próximas', className: 'mb-3 px-1' }}>
            {upcoming.length === 0 ? (
              exams.length === 0 ? (
                <EmptyState
                  icon={<CalendarPlus size={22} />}
                  title="Nenhuma prova cadastrada"
                  text="Adicione suas avaliações para ver quantos dias faltam."
                  action={
                    <Button variant="secondary" onClick={() => setSheet({ mode: 'new', date: selected })}>
                      <Plus size={18} aria-hidden />
                      Nova prova
                    </Button>
                  }
                />
              ) : (
                <p className="px-1 text-body text-faint">Nenhuma prova pela frente.</p>
              )
            ) : (
              <div className="space-y-6">
                {[...upcomingByMonth].map(([month, list]) => (
                  <div key={month}>
                    <p className="mb-2 px-1 text-body-sm text-faint">{capitalize(monthName.format(dateFromKey(`${month}-01`)))}</p>
                    <ul className="overflow-hidden rounded-card border border-line/80 bg-surface shadow-card">
                      {list.map((exam, i) => {
                        const days = daysBetween(today, exam.date)
                        const prepared = prep.filter((p) => p.examId === exam.id).length
                        return (
                          <ListRow key={exam.id} divided={i > 0}>
                            <button
                              type="button"
                              onClick={() => setSheet({ mode: 'edit', id: exam.id })}
                              className="flex min-h-16 w-full items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-white/[0.025]"
                            >
                              <span className="flex w-9 shrink-0 flex-col items-center leading-none" aria-hidden>
                                <span className="font-display text-[length:calc(var(--text-heading-xs)+1px)] text-ink tabular">{Number(exam.date.slice(8))}</span>
                                <span className="mt-1 font-mono text-caption-lg text-faint">{formatShortMonth(exam.date)}</span>
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-body-lg text-ink">{exam.subject}</span>
                                <span className="mt-0.5 block truncate text-body-sm text-faint">
                                  {examMeta(exam)}
                                  {prepared > 0 && ` · ${prepared} ${prepared === 1 ? 'preparação feita' : 'preparações feitas'}`}
                                </span>
                              </span>
                              <span className={cn('shrink-0 font-mono text-label tabular', days <= 3 ? 'text-violet-soft' : 'text-faint')}>
                                {untilLabel(days)}
                              </span>
                              <span className="sr-only">, {formatDay(exam.date)}</span>
                            </button>
                          </ListRow>
                        )
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </Section>
          <ButtonLink to="/configuracoes#preparacao" variant="secondary">
            Preparação para provas
            <ChevronRight size={16} aria-hidden />
          </ButtonLink>
        </div>
      </div>

      {schoolCalendar.issues.length > 0 && (
        <AccordionDetails
          className="mt-10 text-body-sm text-faint"
          summaryClassName="flex cursor-pointer list-none items-center gap-1 px-1 [&::-webkit-details-marker]:hidden"
          bodyClassName="pt-2"
          summary={(expanded) => (
            <>
              {/* a seta no lugar do triângulo do navegador: gira junto com o accordion */}
              <ExpandChevron open={expanded} size={16} from="right" />
              {schoolCalendar.issues.length === 1
                ? '1 item do calendário importado foi ignorado'
                : `${schoolCalendar.issues.length} itens do calendário importado foram ignorados`}
            </>
          )}
        >
          <ul className="space-y-1 px-1">
            {schoolCalendar.issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        </AccordionDetails>
      )}

      <ExamSheet
        open={sheet !== null && (sheet.mode === 'new' || !!editing)}
        onClose={() => setSheet(null)}
        exam={editing}
        defaultDate={sheet?.mode === 'new' ? sheet.date : selected}
        subjects={subjects}
      />
    </Page>
  )
}
