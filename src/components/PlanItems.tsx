import { CalendarClock, ChevronRight, GraduationCap, RotateCcw } from 'lucide-react'
import { Link } from 'react-router'
import { cn } from '../lib/cn'
import { addDaysToKey, daysBetween, formatDay, untilLabel } from '../lib/dateKey'
import type { PlannedTask, SchoolBlock } from '../planner/types'
import { dispatch, getState } from '../state/store'
import { StatusIcon, TYPE_META } from './StudyMeta'
import { toast } from './Toast'
import { IconButton } from './ui'

export const minutesLabel = (minutes: number) => `${Math.max(1, Math.round(minutes))} min`

/** "Revisão" para revisões espaçadas; senão o tipo da atividade. */
function TaskKind({ task }: { task: PlannedTask }) {
  const { label, icon: Icon } = task.source === 'review' ? { label: 'Revisão', icon: RotateCcw } : TYPE_META[task.type]
  return (
    <span className="inline-flex items-center gap-1.5">
      <Icon size={13} strokeWidth={1.8} aria-hidden />
      {label}
    </span>
  )
}

/**
 * Uma tarefa do plano: concluir (círculo), abrir (linha) e adiar para depois
 * desta sessão. Revisões abrem a fila de Revisão, onde são respondidas.
 */
export function PlanTaskRow({ task, sessionDate }: { task: PlannedTask; sessionDate: string }) {
  const isReview = task.source === 'review'
  // a revisão abre direto na tela de Revisão, mesmo se for de uma sessão futura
  const href = isReview ? `/revisao?item=${encodeURIComponent(task.itemId)}` : `/estudar/${task.itemId}`

  const toggle = () => {
    const previous = getState().records[task.itemId]
    dispatch({ type: 'setStatus', itemId: task.itemId, moduleId: task.moduleId, status: task.done ? 'pending' : 'done' })
    toast(task.done ? 'Desmarcada' : 'Concluída', {
      label: 'Desfazer',
      onAction: () => dispatch({ type: 'revertStatus', itemId: task.itemId, previous }),
    })
  }

  const postpone = () => {
    const previous = getState().planner?.postponed[task.itemId]
    const until = addDaysToKey(sessionDate, 1)
    dispatch({ type: 'postpone', itemId: task.itemId, until })
    toast('Adiada para a próxima sessão', {
      label: 'Desfazer',
      onAction: () =>
        dispatch(previous ? { type: 'postpone', itemId: task.itemId, until: previous } : { type: 'cancelPostpone', itemId: task.itemId }),
    })
  }

  return (
    <li className="flex items-center">
      {isReview ? (
        <span className="flex size-12 shrink-0 items-center justify-center text-violet-soft" aria-hidden>
          <RotateCcw size={18} />
        </span>
      ) : (
        <button
          type="button"
          onClick={toggle}
          aria-pressed={task.done}
          aria-label={`${task.title}: ${task.done ? 'concluída. Desmarcar' : 'marcar como concluída'}`}
          className="flex size-12 shrink-0 items-center justify-center transition-transform active:scale-90"
        >
          <StatusIcon status={task.done ? 'done' : 'pending'} size={20} />
        </button>
      )}
      <Link to={href} className="flex min-h-12 min-w-0 flex-1 items-center gap-2 py-2 pr-1">
        <span className="min-w-0 flex-1">
          <span className={cn('block truncate text-[14px] leading-snug', task.done ? 'text-faint line-through decoration-line' : 'text-ink')}>
            {task.title}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-faint">
            <TaskKind task={task} />
            <span className="font-mono tabular">{minutesLabel(task.minutes)}</span>
            {task.source === 'priority' && <span className="text-violet-soft">prioridade</span>}
            <span className="font-mono">{task.moduleCode}</span>
          </span>
        </span>
        <ChevronRight size={16} className="shrink-0 text-faint" aria-hidden />
      </Link>
      {!isReview && !task.done && (
        <IconButton label={`Adiar ${task.title} para a próxima sessão`} onClick={postpone} className="size-10 text-faint">
          <CalendarClock size={17} />
        </IconButton>
      )}
    </li>
  )
}

/** Bloco escolar: só a matéria e a prova. O Atlas não inventa conteúdo de outras matérias. */
export function SchoolBlockRow({ block, today }: { block: SchoolBlock; today: string }) {
  const days = daysBetween(today, block.examDate)
  return (
    <li className="flex min-h-12 items-center gap-3 px-1 py-2">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-blue/10 text-blue-soft" aria-hidden>
        <GraduationCap size={17} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] text-ink">{block.label}</span>
        <span className="mt-0.5 block text-[12px] text-faint">
          Prova {untilLabel(days)} · {formatDay(block.examDate).split(',')[0]}
        </span>
      </span>
      <span className="shrink-0 font-mono text-[12px] text-faint tabular">{minutesLabel(block.minutes)}</span>
    </li>
  )
}
