import { Check } from 'lucide-react'
import { DECLARED_LEVELS, DECLARED_SHORT, STAGE_LABEL, type DeclaredLevel, type SkillStatus } from '../curriculum/knowledge'
import { useRef } from 'react'
import { cn } from '../lib/cn'
import { SlidingIndicator, type IndicatorHandle } from './SlidingIndicator'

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

/**
 * Autoavaliação em 4 níveis: UMA escolha (o nível declarado da habilidade). Um trilho só, com os quatro lado a lado e a
 * escolha marcada pelo indicador deslizante (o mesmo componente das pílulas do app, em violeta): a forma já diz "escolha
 * um". Sem `value` (respostas diferentes no grupo), nenhum fica marcado. Os marcadores (`SkillMarkers`), que se
 * combinam, ficam fora do trilho, como interruptores separados.
 */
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
  const indicator = useRef<IndicatorHandle>(null)
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      data-level-track=""
      className={cn('relative grid gap-1 rounded-[22px] border border-line p-1', compact ? 'grid-cols-4' : 'grid-cols-2 min-[420px]:grid-cols-4')}
    >
      <SlidingIndicator handle={indicator} active={value ? DECLARED_LEVELS.indexOf(value) : -1} className="rounded-full border border-violet bg-violet/15" />
      {DECLARED_LEVELS.map((level, i) => (
        <button
          key={level}
          type="button"
          role="radio"
          aria-checked={value === level}
          data-segment=""
          onClick={() => {
            indicator.current?.moveTo(i)
            onChange(level)
          }}
          className={cn(
            'relative min-h-9 rounded-full px-2 text-center leading-tight transition-[transform,translate,scale,color] duration-150 active:scale-[0.97] active:duration-75',
            compact ? 'text-caption-lg' : 'text-body-sm',
            value === level ? 'text-ink' : 'text-mute hover:text-ink',
          )}
        >
          {DECLARED_SHORT[level]}
        </button>
      ))}
    </div>
  )
}

/**
 * Os dois marcadores da habilidade (dificuldade, aprofundar): independentes entre si e do nível, cada um liga e desliga
 * sozinho. Interruptores separados, de largura igual, alinhados à grade do trilho de níveis acima (cada um cobre duas
 * colunas dele), com uma caixinha que se preenche ao ligar: a forma diz "marque quantos quiser".
 */
export function SkillMarkers({ difficulty, deepen, onToggle }: {
  difficulty: boolean
  deepen: boolean
  onToggle: (flag: 'difficulty' | 'deepen', value: boolean) => void
}) {
  const markers = [
    { flag: 'difficulty', label: 'Tenho dificuldade', on: difficulty },
    { flag: 'deepen', label: 'Quero aprofundar', on: deepen },
  ] as const
  return (
    // a mesma grade do trilho (borda + respiro de 5 px, vão de 4 px): cada marcador cobre exatamente duas colunas
    <div className="grid grid-cols-2 gap-1 px-[5px]">
      {markers.map(({ flag, label, on }) => (
        <button
          key={flag}
          type="button"
          aria-pressed={on}
          onClick={() => onToggle(flag, !on)}
          className={cn(
            'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full border px-2 text-center text-body-sm leading-tight transition-[transform,translate,scale,background-color,color,border-color] duration-150 active:scale-[0.97] active:duration-75',
            on ? 'border-blue bg-blue/15 text-ink' : 'border-border-control text-mute hover:text-ink',
          )}
        >
          <span
            aria-hidden
            className={cn(
              'grid size-4 shrink-0 place-items-center rounded-[5px] border transition-[background-color,border-color] duration-150',
              on ? 'border-blue bg-blue text-on-accent' : 'border-border-control',
            )}
          >
            {on && <Check size={12} strokeWidth={3} className="animate-pop" />}
          </span>
          {label}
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
