import { cn } from '../lib/cn'

export function Brand({ compact, className }: { compact?: boolean; className?: string }) {
  return (
    <span className={cn('font-display text-[21px] font-semibold tracking-[-0.03em] text-ink', className)}>
      {compact ? 'a' : 'atlas'}
      <span className="text-violet">.</span>
    </span>
  )
}
