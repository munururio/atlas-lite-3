import { Check } from 'lucide-react'
import { DECLARED_LEVELS, DECLARED_SHORT, STAGE_LABEL, type DeclaredLevel, type SkillStatus } from '../curriculum/knowledge'
import { cn } from '../lib/cn'

const STAGE_TONE = {
  aprender: 'border-blue/40 text-blue-soft',
  fixar: 'border-violet/40 text-violet-soft',
  consolidar: 'border-violet/60 bg-violet/10 text-violet-soft',
  desafiar: 'border-violet bg-violet/20 text-ink',
  dominada: 'border-line text-mute',
} as const

/** Estágio da habilidade; "Não avaliada" quando o Atlas ainda não sabe. */
export function StageBadge({ status, className }: { status: SkillStatus; className?: string }) {
  if (!status.assessed) {
    return (
      <span className={cn('inline-flex h-6 shrink-0 items-center rounded-full border border-dashed border-line px-2 text-caption-lg text-faint', className)}>
        Não avaliada
      </span>
    )
  }
  return (
    <span
      className={cn(
        'inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-caption-lg font-medium',
        STAGE_TONE[status.stage],
        className,
      )}
    >
      {status.stage === 'dominada' && <Check size={12} aria-hidden />}
      {STAGE_LABEL[status.stage]}
    </span>
  )
}

/** Autoavaliação em 4 níveis. Sem `value` (respostas diferentes no grupo), nenhum fica marcado. */
export function LevelPicker({
  value,
  onChange,
  labelledBy,
  compact,
}: {
  value?: DeclaredLevel
  onChange: (level: DeclaredLevel) => void
  labelledBy: string
  compact?: boolean
}) {
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className={cn('grid gap-1.5', compact ? 'grid-cols-4' : 'grid-cols-2 min-[420px]:grid-cols-4')}>
      {DECLARED_LEVELS.map((level) => (
        <button
          key={level}
          type="button"
          role="radio"
          aria-checked={value === level}
          onClick={() => onChange(level)}
          className={cn(
            'min-h-9 rounded-full border px-2 text-center leading-tight transition-colors',
            compact ? 'text-caption-lg' : 'text-body-sm',
            value === level ? 'border-violet bg-violet/15 text-ink' : 'border-border-control text-mute hover:text-ink',
          )}
        >
          {DECLARED_SHORT[level]}
        </button>
      ))}
    </div>
  )
}

/** Marca liga/desliga (dificuldade, aprofundar). */
export function TogglePill({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        'inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-body-sm transition-[transform,translate,scale,background-color,color,border-color] duration-150 active:scale-[0.97] active:duration-75',
        pressed ? 'border-blue bg-blue/15 text-ink' : 'border-border-control text-mute hover:text-ink',
      )}
    >
      {pressed && <Check size={14} aria-hidden />}
      {children}
    </button>
  )
}
