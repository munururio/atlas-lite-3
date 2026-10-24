import { CalendarPlus, ChevronRight, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { BackupSettings } from '../components/BackupSettings'
import { ExamSheet } from '../components/ExamSheet'
import { MonthCalendar } from '../components/MonthCalendar'
import { PrepSettings } from '../components/PrepSettings'
import { StatusIcon } from '../components/StudyMeta'
import { toast } from '../components/Toast'
import { Button, Card, EmptyState, Eyebrow, IconButton, Page, PageTitle } from '../components/ui'
import { DIFFICULTY_LABEL, EXAM_TYPE_LABEL, type ExamView } from '../data/exams'
import { cn } from '../lib/cn'
import { capitalize, dateFromKey, daysBetween, formatDay, formatShortMonth, isDateKey, toDateKey, untilLabel } from '../lib/dateKey'
import { groupByDate } from '../state/agenda'
import { dispatchExam, schoolCalendar, useExams, usePrep } from '../state/examStore'

type SheetState = { mode: 'new'; date: string } | { mode: 'edit'; id: string } | null

const monthName = new Intl.DateTimeFormat('pt-BR', { month: 'long' })

function examMeta(exam: ExamView) {
  return `${EXAM_TYPE_LABEL[exam.type]} · ${DIFFICULTY_LABEL[exam.difficulty]}`
}

export default function AgendaPage() {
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
      <PageTitle
        aside={
          <IconButton label="Nova prova" onClick={() => setSheet({ mode: 'new', date: selected })} className="border border-line">
            <Plus size={20} />
          </IconButton>
        }
      >
        Agenda
      </PageTitle>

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
            <h2 id="day-heading" className="px-1 text-[13px] font-medium text-mute">
              {formatDay(selected)}
            </h2>
            {dayExams.length > 0 ? (
              <ul className="mt-3 overflow-hidden rounded-card border border-line/80 bg-surface shadow-card">
                {dayExams.map((exam, i) => (
                  <li key={exam.id} className={cn('flex items-center', i > 0 && 'border-t border-line/70')}>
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
                        <span className={cn('block truncate text-[15px]', exam.done ? 'text-mute' : 'text-ink')}>{exam.subject}</span>
                        <span className="mt-0.5 block text-[13px] text-faint">{examMeta(exam)}</span>
                        {exam.notes && <span className="mt-1 block truncate text-[13px] text-mute">{exam.notes}</span>}
                      </span>
                      <ChevronRight size={18} className="shrink-0 text-faint" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 rounded-2xl border border-dashed border-line px-4 py-4 text-[14px] text-faint">Nenhuma prova neste dia.</p>
            )}
            <Button variant="ghost" className="mt-2 w-full" onClick={() => setSheet({ mode: 'new', date: selected })}>
              <Plus size={18} aria-hidden />
              Adicionar prova neste dia
            </Button>
          </section>
        </div>

        <div className="space-y-10">
          <section aria-labelledby="upcoming-heading">
            <Eyebrow className="mb-3 px-1">
              <span id="upcoming-heading">Próximas</span>
            </Eyebrow>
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
                <p className="px-1 text-[14px] text-faint">Nenhuma prova pela frente.</p>
              )
            ) : (
              <div className="space-y-6">
                {[...upcomingByMonth].map(([month, list]) => (
                  <div key={month}>
                    <p className="mb-2 px-1 text-[13px] text-faint">{capitalize(monthName.format(dateFromKey(`${month}-01`)))}</p>
                    <ul className="overflow-hidden rounded-card border border-line/80 bg-surface shadow-card">
                      {list.map((exam, i) => {
                        const days = daysBetween(today, exam.date)
                        const prepared = prep.filter((p) => p.examId === exam.id).length
                        return (
                          <li key={exam.id} className={cn(i > 0 && 'border-t border-line/70')}>
                            <button
                              type="button"
                              onClick={() => setSheet({ mode: 'edit', id: exam.id })}
                              className="flex min-h-16 w-full items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-white/[0.025]"
                            >
                              <span className="flex w-9 shrink-0 flex-col items-center leading-none" aria-hidden>
                                <span className="font-display text-[19px] text-ink tabular">{Number(exam.date.slice(8))}</span>
                                <span className="mt-1 font-mono text-[11px] text-faint">{formatShortMonth(exam.date)}</span>
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[15px] text-ink">{exam.subject}</span>
                                <span className="mt-0.5 block truncate text-[13px] text-faint">
                                  {examMeta(exam)}
                                  {prepared > 0 && ` · ${prepared} ${prepared === 1 ? 'preparação feita' : 'preparações feitas'}`}
                                </span>
                              </span>
                              <span className={cn('shrink-0 font-mono text-[12px] tabular', days <= 3 ? 'text-violet-soft' : 'text-faint')}>
                                {untilLabel(days)}
                              </span>
                              <span className="sr-only">, {formatDay(exam.date)}</span>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </section>
          <section aria-labelledby="settings-heading" className="space-y-6">
            <h2 id="settings-heading" className="px-1 font-display text-[19px] font-medium text-ink">
              Ajustes
            </h2>
            <PrepSettings />
            <BackupSettings />
          </section>
        </div>
      </div>

      {schoolCalendar.issues.length > 0 && (
        <details className="mt-10 text-[13px] text-faint">
          <summary className="cursor-pointer px-1">
            {schoolCalendar.issues.length === 1
              ? '1 item do calendário importado foi ignorado'
              : `${schoolCalendar.issues.length} itens do calendário importado foram ignorados`}
          </summary>
          <ul className="mt-2 space-y-1 px-1">
            {schoolCalendar.issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        </details>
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
