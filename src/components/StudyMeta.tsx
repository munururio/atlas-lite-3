import { BookOpen, CirclePlay, Lightbulb, ListChecks, PenLine, Trophy, type LucideIcon } from 'lucide-react'
import { KIND_BY_TYPE, type ActivityKind } from '../curriculum/activities'
import type { ModuleOrigin, StudyItemType, StudyStatus } from '../data/types'
import { cn } from '../lib/cn'

export const TYPE_META: Record<StudyItemType, { label: string; plural: string; icon: LucideIcon }> = {
  lesson: { label: 'Aula', plural: 'Aulas', icon: CirclePlay },
  example: { label: 'Exemplo', plural: 'Exemplos', icon: Lightbulb },
  exercise: { label: 'Exercício', plural: 'Exercícios', icon: PenLine },
  list: { label: 'Lista', plural: 'Listas', icon: ListChecks },
  review: { label: 'Revisão', plural: 'Revisões', icon: BookOpen },
}

/** Rótulo pedagógico das atividades do curso: Fixação é o nível 1, Embasamento o nível 2. */
export const KIND_META: Record<ActivityKind, { label: string; plural: string; icon: LucideIcon }> = {
  aula: { label: 'Aula', plural: 'Aulas', icon: CirclePlay },
  exemplo: { label: 'Exemplo', plural: 'Exemplos', icon: Lightbulb },
  fixacao: { label: 'Fixação', plural: 'Fixação', icon: PenLine },
  embasamento: { label: 'Embasamento', plural: 'Embasamento', icon: ListChecks },
  resumo: { label: 'Resumo', plural: 'Resumos', icon: BookOpen },
  desafio: { label: 'Desafio olímpico', plural: 'Desafios', icon: Trophy },
}

/** Rótulo de uma atividade: pedagógico para o material do curso, genérico para o que você criou. */
export function typeMeta(type: StudyItemType, custom?: boolean) {
  return custom ? TYPE_META[type] : KIND_META[KIND_BY_TYPE[type]]
}

export const STATUS_LABEL: Record<StudyStatus, string> = {
  pending: 'Pendente',
  in_progress: 'Em andamento',
  done: 'Concluída',
}

export const ORIGIN_META: Record<ModuleOrigin, { short: string; label: string; hint: string }> = {
  course: { short: 'Curso', label: 'Confirmado no curso', hint: 'Veio do material do curso.' },
  complement: { short: 'Complemento', label: 'Complemento proposto', hint: 'Adicionado depois, fora do guia.' },
  catalog: { short: 'Catálogo', label: 'Confirmado no catálogo do curso', hint: 'Existe no catálogo atual do curso.' },
}

export function StatusIcon({ status, size = 22 }: { status: StudyStatus; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden className="shrink-0">
      {status === 'done' ? (
        <>
          <circle cx="11" cy="11" r="10" fill="var(--color-success)" />
          <path d="M6.6 11.3l2.9 2.9 5.9-6" fill="none" stroke="var(--color-on-accent)" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : status === 'in_progress' ? (
        <>
          <circle cx="11" cy="11" r="9.25" fill="none" stroke="var(--color-info)" strokeWidth="1.5" />
          <path d="M11 4.5a6.5 6.5 0 0 1 0 13z" fill="var(--color-info)" />
        </>
      ) : (
        <circle cx="11" cy="11" r="9.25" fill="none" stroke="var(--color-border-idle)" strokeWidth="1.5" />
      )}
    </svg>
  )
}

export function TypeTag({ type, custom, className }: { type: StudyItemType; custom?: boolean; className?: string }) {
  const { label, icon: Icon } = typeMeta(type, custom)
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-body-sm text-faint', className)}>
      <Icon size={14} strokeWidth={1.8} aria-hidden />
      {label}
    </span>
  )
}

/** Barra fina segmentada: um traço por atividade, com o estado real. */
export function ProgressStrip({ statuses, className }: { statuses: StudyStatus[]; className?: string }) {
  return (
    <div className={cn('flex h-1.5 gap-xs', className)} aria-hidden>
      {statuses.map((status, i) => (
        <span
          key={i}
          className={cn(
            'h-full min-w-[3px] flex-1 rounded-full transition-colors duration-300',
            status === 'done' ? 'bg-success' : status === 'in_progress' ? 'bg-blue/70' : 'bg-line',
          )}
        />
      ))}
    </div>
  )
}
