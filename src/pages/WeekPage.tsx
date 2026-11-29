import { BankBoundary } from '../components/BankBoundary'
import { CircleAlert, GraduationCap } from 'lucide-react'
import { useEffect, useState } from 'react'
import { minutesLabel, PlanTaskRow, SchoolBlockRow } from '../components/PlanItems'
import { TODAY_COLUMNS, TODAY_FRAME, TodayHeader } from '../components/TodayHeader'
import { toast } from '../components/Toast'
import { Eyebrow, Notice, Page, SegmentedControl } from '../components/ui'
import { DIFFICULTY_LABEL } from '../data/exams'
import { cn } from '../lib/cn'
import { addDaysToKey, dateFromKey, weekdayOfKey } from '../lib/dateKey'
import { presentPlannerMessage } from '../lib/plannerText'
import { remember, useRecalled } from '../lib/viewMemory'
import { usePlans, type Plans } from '../planner/plans'
import type { MathSession, WeeklyPlan } from '../planner/types'
import { useExams } from '../state/examStore'
import { dispatch, emptyPlanner, useAtlasState } from '../state/store'

const WEEKDAY = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']
const monthDay = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long' })
const TASK_PREVIEW = 3
const weeks = [
  { value: 'current', label: 'Esta' },
  { value: 'next', label: 'Próxima' },
] as const

/** Habilidades trabalhadas na sessão, na ordem. */
const skillsOf = (session: MathSession) => [...new Set(session.tasks.map((t) => t.skillName).filter((n): n is string => !!n))]

function weekRange(plan: WeeklyPlan) {
  const start = dateFromKey(plan.weekStart)
  const end = dateFromKey(plan.weekEnd)
  return start.getMonth() === end.getMonth()
    ? `${start.getDate()} a ${monthDay.format(end)}`
    : `${monthDay.format(start)} a ${monthDay.format(end)}`
}

function AvailabilitySwitch({ date, unavailable }: { date: string; unavailable: boolean }) {
  const label = `${WEEKDAY[weekdayOfKey(date)]} ${dateFromKey(date).getDate()}`
  return (
    <button
      type="button"
      role="switch"
      aria-checked={!unavailable}
      aria-label={`${label}: ${unavailable ? 'indisponível' : 'disponível'}`}
      onClick={() => {
        dispatch({ type: 'setUnavailable', date, unavailable: !unavailable })
        toast(unavailable ? 'Dia liberado · plano refeito' : 'Dia indisponível · plano refeito', {
          label: 'Desfazer',
          onAction: () => dispatch({ type: 'setUnavailable', date, unavailable }),
        })
      }}
      className="flex h-10 items-center gap-2 rounded-full px-2 text-label text-faint hover:text-mute"
    >
      {unavailable ? 'Indisponível' : 'Livre'}
      <span
        aria-hidden
        className={cn(
          'relative h-5 w-9 rounded-full border transition-colors',
          unavailable ? 'border-border-control bg-raised' : 'border-violet bg-violet',
        )}
      >
        <span
          className={cn(
            'absolute top-2xs size-3.5 rounded-full transition-transform',
            unavailable ? 'translate-x-[2px] bg-switch-thumb-muted' : 'translate-x-[17px] bg-on-accent',
          )}
        />
      </span>
    </button>
  )
}

function DayCard({ date, plan, today }: { date: string; plan: WeeklyPlan; today: string }) {
  const state = useAtlasState()
  const exams = useExams()
  // as atividades a mais de um dia ficam à mostra nas idas e vindas desta visita (um detalhe, Hoje ⇄ Semana)
  const memoryKey = `hoje.semana.dia.${date}`
  const [expanded, setExpanded] = useState(useRecalled(memoryKey, false, 'visit'))
  useEffect(() => remember(memoryKey, expanded), [memoryKey, expanded])
  const session = plan.sessions.find((s) => s.date === date)
  const blocks = plan.schoolBlocks.filter((b) => b.date === date)
  const dayExams = exams.filter((e) => e.date === date && !e.done)
  const doneDay = plan.doneDays.find((d) => d.date === date)
  const blocked = plan.blockedDays.find((d) => d.date === date)
  const unavailable = (state.planner ?? emptyPlanner).unavailable.includes(date)
  const past = date < today
  const isToday = date === today
  const tasks = session ? (expanded ? session.tasks : session.tasks.slice(0, TASK_PREVIEW)) : []
  const empty = !session && !blocks.length && !dayExams.length && !doneDay && !blocked

  return (
    <li
      className={cn(
        'rounded-card border',
        isToday ? 'border-violet/50' : 'border-line/80',
        // dia indisponível: cartão vazado e tracejado, sem opacidade (o interruptor e o texto seguem legíveis e operáveis);
        // o dia passado não tem controle e continua atenuado
        unavailable && !past ? 'border-dashed bg-canvas' : 'bg-surface',
        past && 'opacity-60',
      )}
      aria-current={isToday ? 'date' : undefined}
    >
      <div className="flex items-center justify-between gap-3 pl-4 pr-2 pt-2">
        <p className="py-2 text-body font-medium text-ink">
          {WEEKDAY[weekdayOfKey(date)]} <span className="font-normal text-faint">{dateFromKey(date).getDate()}</span>
          {isToday && <span className="ml-2 text-label font-medium text-violet-soft">hoje</span>}
        </p>
        {!past && <AvailabilitySwitch date={date} unavailable={unavailable} />}
      </div>

      <div className="px-4 pb-3">
        {dayExams.map((exam) => (
          <p key={exam.id} className="flex items-center gap-2 py-1 text-body-sm text-violet-soft">
            <CircleAlert size={14} aria-hidden />
            Prova de {exam.subject} · {DIFFICULTY_LABEL[exam.difficulty].toLowerCase()}
          </p>
        ))}
        {blocked && !session && (
          <p className="py-1 text-body-sm text-faint">{blocked.kind === 'eve' ? 'Véspera de prova' : 'Dia de prova'} · sem matemática</p>
        )}

        {session && (
          <div className="mt-1">
            <p className="flex items-center justify-between text-body-sm text-mute">
              <span className="min-w-0">
                Matemática · <span className={session.kind === 'optional' ? 'text-blue-soft' : ''}>{session.kind === 'required' ? 'obrigatória' : 'opcional'}</span>
                {skillsOf(session).length > 0 && <span className="block truncate text-label text-faint">{skillsOf(session).join(' · ')}</span>}
              </span>
              <span className="font-mono text-label text-faint tabular">~{minutesLabel(session.plannedMinutes)}</span>
            </p>
            <ul className="-mx-2">
              {tasks.map((task) => (
                <PlanTaskRow key={`${task.source}:${task.itemId}`} task={task} sessionDate={session.date} />
              ))}
            </ul>
            {session.tasks.length > TASK_PREVIEW && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={expanded}
                className="flex h-9 items-center text-body-sm text-mute hover:text-ink"
              >
                {expanded ? 'Mostrar menos' : `+${session.tasks.length - TASK_PREVIEW} atividades`}
              </button>
            )}
          </div>
        )}

        {blocks.length > 0 && (
          <ul className={cn(session && 'mt-1 border-t border-line/60 pt-1')}>
            {blocks.map((block) => (
              <SchoolBlockRow key={block.id} block={block} today={today} />
            ))}
          </ul>
        )}

        {doneDay && (
          <p className="py-1 text-body-sm text-mute">
            Feito: {doneDay.items} {doneDay.items === 1 ? 'atividade' : 'atividades'} · ~{minutesLabel(doneDay.minutes)}
          </p>
        )}
        {empty && <p className="py-1 text-body-sm text-faint">{unavailable ? 'Sem estudo neste dia.' : 'Livre.'}</p>}
      </div>
    </li>
  )
}

export default function WeekPage() {
  const plans = usePlans()
  // "Esta" ou "Próxima" continua escolhida enquanto durar a visita a Hoje: voltando de um detalhe e nas idas e vindas
  // Hoje ⇄ Semana. Entrar em Hoje vindo de outra aba começa em "Esta"
  const [which, setWhich] = useState(useRecalled<'current' | 'next'>('hoje.semana', 'current', 'visit'))
  useEffect(() => remember('hoje.semana', which), [which])
  return (
    <Page width="wide">
      <div className={TODAY_FRAME}>
        {/* o mesmo cabeçalho de Hoje: a alternância e o título ficam no mesmo lugar nas duas telas */}
        <TodayHeader date={weekRange(plans[which])} title="Semana" />
        <BankBoundary>
          <WeekPageContent plans={plans} which={which} onWhich={setWhich} />
        </BankBoundary>
      </div>
    </Page>
  )
}

function WeekPageContent({ plans, which, onWhich }: { plans: Plans; which: 'current' | 'next'; onWhich: (value: 'current' | 'next') => void }) {
  const plan = plans[which]
  const days = Array.from({ length: 7 }, (_, i) => addDaysToKey(plan.weekStart, i))
  const required = plan.sessions.filter((s) => s.kind === 'required').length
  const optional = plan.sessions.length - required
  const mathMinutes = plan.sessions.reduce((sum, s) => sum + s.plannedMinutes, 0)
  const messages = [...plan.limitations, ...plan.notes.filter((n) => n.code !== 'estimates')]

  return (
    // no celular: resumo e avisos antes dos dias; no desktop: os dias à esquerda e o resumo na coluna lateral, como em Hoje
    <div className={cn(TODAY_COLUMNS, 'mt-3 flex flex-col')}>
      <section aria-label="Resumo da semana" className="lg:col-start-2 lg:row-start-1 lg:mt-6">
        <SegmentedControl compact label="Qual semana" options={weeks} value={which} onChange={onWhich} />
        <p className="mt-4 px-1 text-body-sm text-mute">
          {plan.sessions.length
            ? `${required} ${required === 1 ? 'sessão obrigatória' : 'sessões obrigatórias'}${optional ? ` + ${optional} opcional` : ''} · ~${minutesLabel(mathMinutes)} de matemática`
            : 'Nenhuma sessão de matemática planejada.'}
          {plan.schoolBlocks.length > 0 && (
            <span className="text-faint">
              {' · '}
              <GraduationCap size={13} className="inline -translate-y-px" aria-hidden /> {plan.schoolBlocks.length}{' '}
              {plan.schoolBlocks.length === 1 ? 'preparação escolar' : 'preparações escolares'}
            </span>
          )}
        </p>
        {which === 'next' && <p className="mt-1 px-1 text-label text-faint">Prévia: supõe feito o que está planejado nesta semana.</p>}

        {messages.length > 0 && (
          <ul className="mt-4 space-y-2">
            {messages.map((note) => (
              <Notice as="li" key={note.code + note.message} className="bg-surface">
                {presentPlannerMessage(note)}
              </Notice>
            ))}
          </ul>
        )}
      </section>

      <div className="mt-8 lg:col-start-1 lg:row-start-1 lg:mt-6">
        <Eyebrow className="mb-3 px-1">Dias</Eyebrow>
        <ul className="space-y-3">
          {days.map((date) => (
            <DayCard key={date} date={date} plan={plan} today={plans.today} />
          ))}
        </ul>
        <p className="mt-8 text-center text-label text-faint">
          Matemática: os passos do seu caminho de habilidades, com tempos nominais estimados pelo material do curso. Escola: preparação por matéria, sem conteúdo inventado;
          véspera e dia de prova ficam sem matemática. Ajuste a preparação nas Configurações.
        </p>
      </div>
    </div>
  )
}
