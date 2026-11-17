import { CalendarClock, ChevronRight, GraduationCap, RotateCcw, Trophy } from 'lucide-react'
import { Link } from 'react-router'
import { BAND_LABEL } from '../curriculum/evidence'
import { cn } from '../lib/cn'
import { addDaysToKey, daysBetween, untilLabel, weekdayOfKey } from '../lib/dateKey'
import type { PlannedTask, SchoolBlock } from '../planner/types'
import { dispatchExam } from '../state/examStore'
import { dispatch, getState } from '../state/store'
import { KIND_META, StatusIcon } from './StudyMeta'
import { toast } from './Toast'
import { IconButton } from './ui'

const WEEKDAY_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']

export const minutesLabel = (minutes: number) => `${Math.max(1, Math.round(minutes))} min`

/** "Revisão" para revisões espaçadas; senão o tipo pedagógico da atividade. */
function TaskKind({ task }: { task: PlannedTask }) {
  const { label, icon: Icon } = task.source === 'review' ? { label: 'Revisão', icon: RotateCcw } : KIND_META[task.kind]
  return (
    <span className="inline-flex items-center gap-1.5">
      <Icon size={13} strokeWidth={1.8} aria-hidden />
      {label}
    </span>
  )
}

/**
 * Uma tarefa do plano: concluir (círculo), abrir (linha) e adiar para depois
 * desta sessão. Revisões abrem a fila de Revisão; os problemas da sessão abrem a
 * tela Hoje, onde a tentativa é registrada (ver `ProblemTaskRow`).
 */
export function PlanTaskRow({ task, sessionDate }: { task: PlannedTask; sessionDate: string }) {
  const isReview = task.source === 'review'
  const isChallenge = task.kind === 'desafio'
  // a revisão abre direto na tela de Revisão, mesmo se for de uma sessão futura
  // o problema escolhido pelo seletor é registrado em Hoje, na própria sessão
  const href = isReview
    ? `/revisao?item=${encodeURIComponent(task.itemId)}`
    : isChallenge
      ? task.problem || !task.skillId
        ? '/'
        : `/habilidade/${task.skillId}`
      : `/estudar/${task.itemId}`

  const toggle = () => {
    if (!task.moduleId) return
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
      {isReview || isChallenge ? (
        <span className="flex size-12 shrink-0 items-center justify-center text-violet-soft" aria-hidden>
          {isReview ? <RotateCcw size={18} /> : task.done ? <StatusIcon status="done" size={20} /> : <Trophy size={18} />}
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
            {task.problem?.band ? <span>{BAND_LABEL[task.problem.band]}</span> : task.practiceLevel && <span>nível {task.practiceLevel}</span>}
            <span className="font-mono tabular">{minutesLabel(task.minutes)}</span>
            {task.moduleCode && <span className="font-mono">{task.moduleCode}</span>}
          </span>
        </span>
        <ChevronRight size={16} className="shrink-0 text-faint" aria-hidden />
      </Link>
      {!isReview && !isChallenge && !task.done && (
        <IconButton label={`Adiar ${task.title} para a próxima sessão`} onClick={postpone} className="size-10 text-faint">
          <CalendarClock size={17} />
        </IconButton>
      )}
    </li>
  )
}

/**
 * Preparação escolar: só a matéria e a prova (o Atlas não inventa conteúdo de
 * outras matérias). A de hoje, ou de um dia que passou, pode ser marcada como feita.
 */
export function SchoolBlockRow({ block, today }: { block: SchoolBlock; today: string }) {
  const days = daysBetween(today, block.examDate)
  const canMark = block.date <= today

  const toggle = () => {
    dispatchExam({ type: 'setPrepDone', date: block.date, examId: block.examId, done: !block.done })
    toast(block.done ? 'Desmarcada' : 'Preparação feita', {
      label: 'Desfazer',
      onAction: () => dispatchExam({ type: 'setPrepDone', date: block.date, examId: block.examId, done: block.done }),
    })
  }

  return (
    <li className="flex min-h-12 items-center gap-2 py-1 pr-1">
      {canMark ? (
        <button
          type="button"
          onClick={toggle}
          aria-pressed={block.done}
          aria-label={`${block.label}: ${block.done ? 'feita. Desmarcar' : 'marcar como feita'}`}
          className="flex size-12 shrink-0 items-center justify-center transition-transform active:scale-90"
        >
          <StatusIcon status={block.done ? 'done' : 'pending'} size={20} />
        </button>
      ) : (
        <span className="flex size-12 shrink-0 items-center justify-center text-blue-soft" aria-hidden>
          <GraduationCap size={18} />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate text-[14px]', block.done ? 'text-faint line-through decoration-line' : 'text-ink')}>
          {block.label}
        </span>
        <span className="mt-0.5 block truncate text-[12px] text-faint">
          {block.kind === 'eve' && <span className="text-violet-soft">Véspera · </span>}
          Prova {untilLabel(days)}
          {days > 1 && ` · ${WEEKDAY_SHORT[weekdayOfKey(block.examDate)]} ${Number(block.examDate.slice(8))}`}
        </span>
      </span>
      <span className="shrink-0 font-mono text-[12px] text-faint tabular">{minutesLabel(block.minutes)}</span>
    </li>
  )
}
