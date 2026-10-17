import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Link, type LinkProps } from 'react-router'
import { cn } from '../lib/cn'

type Variant = 'primary' | 'secondary' | 'ghost'
type Size = 'md' | 'lg'

const base =
  'inline-flex select-none items-center justify-center gap-2 rounded-full font-medium transition-[transform,background-color,color,border-color,opacity] duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40'

const variants: Record<Variant, string> = {
  primary:
    'bg-[linear-gradient(180deg,#8669ff_0%,#7457fb_45%,#6243ee_100%)] text-white shadow-cta hover:brightness-110',
  secondary: 'border border-line bg-raised text-ink hover:border-[#3a3a4a] hover:bg-[#222230]',
  ghost: 'text-mute hover:bg-white/[0.04] hover:text-ink',
}

const sizes: Record<Size, string> = {
  md: 'h-11 px-4 text-[14px]',
  lg: 'h-[52px] px-6 text-[15px]',
}

export function buttonClass(variant: Variant = 'secondary', size: Size = 'md', className?: string) {
  return cn(base, variants[variant], sizes[size], className)
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
}

export function Button({ variant, size, className, type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={buttonClass(variant, size, className)} {...props} />
}

export function ButtonLink({
  variant,
  size,
  className,
  ...props
}: LinkProps & { variant?: Variant; size?: Size }) {
  return <Link className={buttonClass(variant, size, className)} {...props} />
}

export function IconButton({
  label,
  className,
  children,
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex size-11 shrink-0 items-center justify-center rounded-full text-mute transition-colors hover:bg-white/[0.05] hover:text-ink active:scale-95',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}

export const chipClass =
  'inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-line bg-surface/70 px-3.5 text-[13px] text-mute transition-colors hover:border-[#3a3a4a] hover:text-ink'

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn('rounded-card border border-line/80 bg-surface shadow-card', className)}>{children}</div>
  )
}

export function Page({ width = 'narrow', children }: { width?: 'narrow' | 'wide'; children: ReactNode }) {
  return <div className={cn('mx-auto w-full', width === 'narrow' ? 'max-w-[560px]' : 'max-w-[960px]')}>{children}</div>
}

export function PageTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 pb-6 pt-2">
      <h1 className="font-display text-[28px] font-medium leading-tight tracking-[-0.02em] text-ink">{children}</h1>
      {aside}
    </div>
  )
}

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn('text-[12px] font-medium uppercase tracking-[0.08em] text-faint', className)}>{children}</p>
}

export function EmptyState({
  icon,
  title,
  text,
  action,
}: {
  icon: ReactNode
  title: string
  text?: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <div className="mb-5 flex size-14 items-center justify-center rounded-full border border-line bg-surface text-violet-soft">
        {icon}
      </div>
      <p className="font-display text-[18px] font-medium text-ink">{title}</p>
      {text && <p className="mt-1.5 max-w-[30ch] text-[14px] leading-relaxed text-mute">{text}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  )
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean
  onChange: (value: boolean) => void
  label: string
  description?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex min-h-14 w-full items-center gap-4 rounded-2xl px-1 py-2 text-left"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] text-ink">{label}</span>
        {description && <span className="mt-0.5 block text-[13px] text-faint">{description}</span>}
      </span>
      <span
        aria-hidden
        className={cn(
          'relative h-7 w-12 shrink-0 rounded-full border transition-colors duration-200',
          checked ? 'border-violet bg-violet' : 'border-line bg-raised',
        )}
      >
        <span
          className={cn(
            'absolute top-[3px] size-5 rounded-full shadow transition-transform duration-200',
            checked ? 'translate-x-[23px] bg-white' : 'translate-x-[3px] bg-[#9aa0b8]',
          )}
        />
      </span>
    </button>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-shimmer rounded-2xl bg-surface', className)} />
}

export function PageSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[560px] pt-6" role="status" aria-label="Carregando">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="mt-8 h-40 w-full" />
      <Skeleton className="mt-4 h-24 w-full" />
    </div>
  )
}
