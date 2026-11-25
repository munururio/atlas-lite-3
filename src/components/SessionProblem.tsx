import { ChevronRight, Pause, Trophy } from 'lucide-react'
import { BAND_LABEL } from '../curriculum/evidence'
import { attemptLabel } from '../curriculum/olympic'
import type { NudgeKind } from '../curriculum/select'
import { cn } from '../lib/cn'
import { toDateKey } from '../lib/dateKey'
import { problemHref } from '../lib/problemRoute'
import type { PlannedTask } from '../planner/types'
import { useOlympic } from '../state/olympic'
import { getTodayChoices, setNudge } from '../state/today'
import { minutesLabel } from './PlanItems'
import { KIND_META, StatusIcon } from './StudyMeta'
import { toast } from './Toast'

const PROBLEM_PREFIX = 'ob:'

/** O problema de uma tarefa de desafio do plano. */
export const problemIdOf = (task: Pick<PlannedTask, 'itemId' | 'problem'>) =>
  task.problem?.problemId ?? (task.itemId.startsWith(PROBLEM_PREFIX) ? task.itemId.slice(PROBLEM_PREFIX.length) : task.itemId)

const NUDGES: Array<{ kind: NudgeKind; label: string; asked: string }> = [
  { kind: 'mais-facil', label: 'Mais fácil', asked: 'Pedido: um problema mais fácil' },
  { kind: 'mais-dificil', label: 'Mais difícil', asked: 'Pedido: um problema mais difícil' },
  { kind: 'outro', label: 'Outro', asked: 'Pedido: outro problema' },
]

const ROLE_LABEL = { andamento: 'Em andamento', manutencao: 'Manutenção' } as const

/** O que o problema da sessão mostra sobre si: concluído hoje, pausado, em andamento ou manutenção. */
export function taskStatus(task: PlannedTask, lastToday: Parameters<typeof attemptLabel>[0] | undefined) {
  return task.done
    ? lastToday
      ? attemptLabel(lastToday)
      : 'Pausado hoje · continua na próxima sessão'
    : task.problem?.role === 'andamento' || task.problem?.role === 'manutencao'
      ? ROLE_LABEL[task.problem.role]
      : undefined
}

/**
 * Um problema da sessão (plano D7 e D8) no roteiro de Hoje. Desde o PR4a (decisão D2) ele abre numa tela própria, o
 * espaço de resolução, com "Voltar à sessão" e "Próximo da sessão"; a linha só mostra o que ele é e como está.
 */
export function ProblemTaskRow({ task, onOpen }: { task: PlannedTask; onOpen: () => void }) {
  const { problems, attempts, inProgress } = useOlympic()
  const problemId = problemIdOf(task)
  const problem = problems.find((p) => p.id === problemId)
  const planned = task.problem
  const ongoing = inProgress[problemId]
  const today = toDateKey()
  const last = attempts.filter((a) => a.problemId === problemId).sort((a, b) => a.at.localeCompare(b.at)).at(-1)
  const lastToday = last && toDateKey(new Date(last.at)) === today ? last : undefined
  const status = taskStatus(task, lastToday)

  return (
    <li>
      <div className="flex items-center">
        <span className="flex size-12 shrink-0 items-center justify-center text-violet-soft" aria-hidden>
          {task.done ? <StatusIcon status="done" size={20} /> : ongoing?.pauses.length ? <Pause size={18} /> : <Trophy size={18} />}
        </span>
        <button type="button" onClick={onOpen} className="flex min-h-12 min-w-0 flex-1 items-center gap-2 py-2 pr-1 text-left">
          <span className="min-w-0 flex-1">
            <span className={cn('block truncate text-body leading-snug', task.done ? 'text-faint line-through decoration-line' : 'text-ink')}>{task.title}</span>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-label text-faint">
              <span>{KIND_META.desafio.label}</span>
              {planned?.band && <span>{BAND_LABEL[planned.band]}</span>}
              <span className="font-mono tabular">{minutesLabel(task.minutes)}</span>
              {status && <span className={cn(!task.done && 'text-violet-soft')}>{status}</span>}
              {problem?.warning && <span className="text-warn">Com aviso</span>}
            </span>
          </span>
          <ChevronRight size={16} className="shrink-0 text-faint" aria-hidden />
        </button>
      </div>
    </li>
  )
}

/** Pode trocar: só o que ainda não começou, na sessão de hoje. Um problema em andamento continua, não é trocado. */
export function canNudge(task: PlannedTask, isToday: boolean, ongoing: boolean) {
  return isToday && !task.done && !!task.skillId && !ongoing && (task.problem?.role === 'frente' || task.problem?.role === 'extra')
}

/**
 * "Mais fácil", "mais difícil" e "outro", só na sessão de hoje: valem só para a próxima escolha. O pedido troca a
 * escolha, então a tela volta à sessão (`onAsked`); o "Desfazer" do aviso devolve o pedido anterior, como sempre.
 */
export function NudgeGroup({ task, onAsked }: { task: PlannedTask; onAsked: () => void }) {
  const problemId = problemIdOf(task)
  const nudge = (kind: NudgeKind, asked: string) => {
    if (!task.skillId) return
    const previous = getTodayChoices().nudge
    setNudge({ skillId: task.skillId, kind, problemId, at: new Date().toISOString() })
    onAsked()
    toast(`${asked} · vale só para esta escolha`, { label: 'Desfazer', onAction: () => setNudge(previous) })
  }
  return (
    <div role="group" aria-label={`Trocar o problema: ${task.title}`} className="flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-line px-4 py-3">
      <span className="text-label text-faint">Prefere outro? Trocar por:</span>
      {NUDGES.map(({ kind, label, asked }) => (
        <button
          key={kind}
          type="button"
          onClick={() => nudge(kind, asked)}
          className="h-9 rounded-full border border-line px-3 text-label text-mute transition-colors hover:border-violet/50 hover:text-ink"
        >
          {label}
        </button>
      ))}
    </div>
  )
}

/** É um problema escolhido para a sessão (abre no espaço de resolução), e não uma revisão ou atividade do curso. */
export const isSessionProblem = (task: PlannedTask) => task.kind === 'desafio' && task.source !== 'review'

/** Para onde leva uma tarefa da sessão: o problema na tela própria, a revisão, a habilidade ou a atividade do curso. */
export const sessionTaskHref = (task: PlannedTask) =>
  task.source === 'review'
    ? `/revisao?item=${encodeURIComponent(task.itemId)}`
    : task.kind === 'desafio'
      ? task.problem || !task.skillId
        ? problemHref(problemIdOf(task), { from: 'hoje' })
        : `/habilidade/${task.skillId}`
      : `/estudar/${task.itemId}`
