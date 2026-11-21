import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { ExamView } from '../data/exams'
import { cn } from '../lib/cn'
import { formatDay, formatMonth } from '../lib/dateKey'
import { plural } from '../lib/text'
import { IconButton } from './ui'

const WEEKDAYS: Array<[short: string, full: string]> = [
  ['D', 'domingo'],
  ['S', 'segunda'],
  ['T', 'terça'],
  ['Q', 'quarta'],
  ['Q', 'quinta'],
  ['S', 'sexta'],
  ['S', 'sábado'],
]

const pad = (n: number) => String(n).padStart(2, '0')

interface MonthCalendarProps {
  year: number
  /** 0 = janeiro */
  month: number
  onMonthChange: (year: number, month: number) => void
  selected: string
  onSelect: (dateKey: string) => void
  today: string
  examsByDate: Map<string, ExamView[]>
}

/** Mês em grade de 7 colunas (domingo primeiro). Dias com prova levam pontos: roxo pendente, apagado realizada. */
export function MonthCalendar({ year, month, onMonthChange, selected, onSelect, today, examsByDate }: MonthCalendarProps) {
  const offset = new Date(year, month, 1).getDay()
  const days = new Date(year, month + 1, 0).getDate()
  const prefix = `${year}-${pad(month + 1)}`
  const showingToday = today.startsWith(prefix)

  const step = (delta: number) => {
    const target = new Date(year, month + delta, 1)
    onMonthChange(target.getFullYear(), target.getMonth())
  }

  const goToday = () => {
    const [y, m] = today.split('-').map(Number)
    onMonthChange(y, m - 1)
    onSelect(today)
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <h2 className="pl-1 font-display text-heading-xs font-medium text-ink" aria-live="polite">
          {formatMonth(year, month)}
        </h2>
        <div className="-mr-1 flex items-center">
          {!showingToday && (
            <button
              type="button"
              onClick={goToday}
              className="mr-1 h-9 rounded-full border border-line px-3 text-body-sm text-mute transition-colors hover:text-ink"
            >
              Hoje
            </button>
          )}
          <IconButton label="Mês anterior" onClick={() => step(-1)}>
            <ChevronLeft size={20} />
          </IconButton>
          <IconButton label="Próximo mês" onClick={() => step(1)}>
            <ChevronRight size={20} />
          </IconButton>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-7 gap-1 text-center text-caption-lg font-medium text-faint">
        {WEEKDAYS.map(([short, full]) => (
          <abbr key={full} title={full} className="no-underline">
            {short}
          </abbr>
        ))}
      </div>

      <div className="mt-1 grid grid-cols-7 gap-1">
        {Array.from({ length: offset }, (_, i) => (
          <span key={`pad-${i}`} aria-hidden />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const day = i + 1
          const key = `${prefix}-${pad(day)}`
          const exams = examsByDate.get(key) ?? []
          const isSelected = key === selected
          const isToday = key === today
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelect(key)}
              aria-pressed={isSelected}
              aria-current={isToday ? 'date' : undefined}
              aria-label={`${formatDay(key)}${exams.length ? `, ${plural(exams.length, 'prova', 'provas')}` : ''}`}
              className={cn(
                'flex h-12 flex-col items-center justify-center rounded-xl text-body tabular transition-colors',
                isSelected ? 'bg-violet/15 ring-1 ring-violet/60' : 'hover:bg-white/[0.04]',
                isToday && !isSelected && 'ring-1 ring-line',
                isToday ? 'font-semibold text-violet-soft' : exams.length ? 'font-medium text-ink' : 'text-mute',
              )}
            >
              {day}
              <span className="mt-1 flex h-1.5 gap-xs" aria-hidden>
                {exams.slice(0, 3).map((exam) => (
                  <span key={exam.id} className={cn('size-1.5 rounded-full', exam.done ? 'bg-faint/40' : 'bg-violet')} />
                ))}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
