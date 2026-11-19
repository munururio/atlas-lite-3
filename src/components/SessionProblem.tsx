import { ChevronDown, Pause, Trophy } from 'lucide-react'
import { BAND_LABEL } from '../curriculum/evidence'
import { attemptLabel, HELP_LABEL } from '../curriculum/olympic'
import type { NudgeKind } from '../curriculum/select'
import { cn } from '../lib/cn'
import { toDateKey } from '../lib/dateKey'
import type { PlannedTask } from '../planner/types'
import { useOlympic } from '../state/olympic'
import { getTodayChoices, setNudge } from '../state/today'
import { AnswerCheck } from './AnswerCheck'
import { AttemptButtons, ProblemLink, ProblemSolution, ProblemWarning } from './OlympicItems'
import { minutesLabel } from './PlanItems'
import { ProblemStatement } from './ProblemText'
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

/**
 * Um problema da sessão (plano D7 e D8), na tela Hoje: abre no lugar, sem sair da sessão.
 * Dentro: o enunciado disponível, a conferência da resposta, o registro em 1 toque e, só na
 * sessão de hoje, os botões "mais fácil", "mais difícil" e "outro", que valem só para a
 * próxima escolha.
 */
export function ProblemTaskRow({
  task,
  open,
  onToggle,
  adjustable,
}: {
  task: PlannedTask
  open: boolean
  onToggle: () => void
  /** a sessão é a de hoje: os botões de troca aparecem */
  adjustable: boolean
}) {
  const { problems, attempts, inProgress } = useOlympic()
  const problemId = problemIdOf(task)
  const problem = problems.find((p) => p.id === problemId)
  const planned = task.problem
  const ongoing = inProgress[problemId]
  const mine = attempts.filter((a) => a.problemId === problemId).sort((a, b) => a.at.localeCompare(b.at))
  const today = toDateKey()
  const last = mine.at(-1)
  const lastToday = last && toDateKey(new Date(last.at)) === today ? last : undefined
  const panelId = `problema-${problemId}`

  const nudge = (kind: NudgeKind, asked: string) => {
    if (!task.skillId) return
    const previous = getTodayChoices().nudge
    setNudge({ skillId: task.skillId, kind, problemId, at: new Date().toISOString() })
    // o pedido troca a escolha: o problema fecha, mesmo se continuar na sessão
    if (open) onToggle()
    toast(`${asked} · vale só para esta escolha`, { label: 'Desfazer', onAction: () => setNudge(previous) })
  }

  const status = task.done
    ? lastToday
      ? attemptLabel(lastToday)
      : 'Pausado hoje · continua na próxima sessão'
    : planned?.role === 'andamento' || planned?.role === 'manutencao'
      ? ROLE_LABEL[planned.role]
      : undefined
  // trocar só o que ainda não começou: um problema em andamento continua, não é trocado
  const canNudge = adjustable && !task.done && !!task.skillId && !ongoing && (planned?.role === 'frente' || planned?.role === 'extra')

  return (
    <li>
      <div className="flex items-center">
        <span className="flex size-12 shrink-0 items-center justify-center text-violet-soft" aria-hidden>
          {task.done ? <StatusIcon status="done" size={20} /> : ongoing?.pauses.length ? <Pause size={18} /> : <Trophy size={18} />}
        </span>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={panelId}
          className="flex min-h-12 min-w-0 flex-1 items-center gap-2 py-2 pr-1 text-left"
        >
          <span className="min-w-0 flex-1">
            <span className={cn('block truncate text-[14px] leading-snug', task.done ? 'text-faint line-through decoration-line' : 'text-ink')}>{task.title}</span>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-faint">
              <span>{KIND_META.desafio.label}</span>
              {planned?.band && <span>{BAND_LABEL[planned.band]}</span>}
              <span className="font-mono tabular">{minutesLabel(task.minutes)}</span>
              {status && <span className={cn(!task.done && 'text-violet-soft')}>{status}</span>}
              {problem?.warning && <span className="text-warn">Com aviso</span>}
            </span>
          </span>
          <ChevronDown size={16} className={cn('shrink-0 text-faint transition-transform', open && 'rotate-180')} aria-hidden />
        </button>
      </div>
      {open && (
        <div id={panelId} role="region" aria-label={task.title} className="mb-3 ml-3 space-y-3 rounded-2xl border border-line/80 bg-raised p-4">
          {planned?.why && <p className="text-[12px] leading-relaxed text-mute">{planned.why}</p>}
          {planned?.offerHelp && !task.done && (
            <p className="text-[12px] leading-relaxed text-violet-soft">
              Em andamento há 3 sessões ou mais: se quiser, peça a próxima ajuda ({HELP_LABEL[planned.offerHelp]}). Bater o tempo não é falha.
            </p>
          )}
          {problem ? (
            <>
              <ProblemWarning problem={problem} />
              <ProblemStatement content={problem.content} />
              <div className="flex flex-wrap items-center gap-2">
                <ProblemLink problem={problem} />
                {mine.length > 0 && (problem.origin === 'pessoal' || (problem.answer !== undefined && problem.format === 'multipla-escolha')) && inProgress[problem.id]?.help !== 'solucao' && <ProblemSolution key={problem.id} problem={problem} />}
              </div>
              {problem.origin === 'atlas' && <AnswerCheck key={problem.id} problem={problem} hadAttempt={mine.length > 0} helpOpen={inProgress[problem.id]?.help === 'solucao'} />}
              <AttemptButtons problem={problem} />
            </>
          ) : (
            <p className="text-[13px] text-faint">Este problema não está mais no banco.</p>
          )}
          {canNudge && (
            <div role="group" aria-label={`Trocar o problema: ${task.title}`} className="flex flex-wrap items-center gap-2 border-t border-line/70 pt-3">
              <span className="text-[12px] text-faint">Trocar por:</span>
              {NUDGES.map(({ kind, label, asked }) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => nudge(kind, asked)}
                  className="h-9 rounded-full border border-line px-3 text-[12px] text-mute transition-colors hover:border-violet/50 hover:text-ink"
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </li>
  )
}
