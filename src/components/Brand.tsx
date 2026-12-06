import { cn } from '../lib/cn'

export function Brand({ compact, className }: { compact?: boolean; className?: string }) {
  return (
    <span className={cn('font-display text-[length:calc(var(--text-heading-sm)+1px)] font-extrabold tracking-[-0.03em] text-ink', className)}>
      {compact ? 'a' : 'atlas lite'}
      <span className="text-accent">.</span>
    </span>
  )
}
