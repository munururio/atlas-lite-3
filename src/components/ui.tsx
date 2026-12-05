import { useRef, type ButtonHTMLAttributes, type ComponentPropsWithoutRef, type HTMLAttributes, type ReactNode } from 'react'
import { Link, NavLink, useLocation, type LinkProps } from 'react-router'
import { cn } from '../lib/cn'
import { notePrimaryPress } from '../lib/motion'
import { SlidingIndicator, type IndicatorHandle } from './SlidingIndicator'

type Variant = 'primary' | 'secondary' | 'ghost'
type Size = 'md' | 'lg'

// pressão: afunda na hora (75 ms, a 0,97) e volta suave (150 ms); a cor também responde, para o toque se ver mesmo num
// botão largo, onde a escala sozinha é sutil
const base =
  'inline-flex select-none items-center justify-center gap-2 rounded-full font-semibold transition-[transform,translate,scale,background-color,color,border-color,opacity,filter] duration-150 active:scale-[0.97] active:duration-75 disabled:pointer-events-none disabled:opacity-40'

const variants: Record<Variant, string> = {
  primary: 'bg-(image:--gradient-cta) font-bold text-on-cta shadow-cta hover:brightness-105 active:brightness-90',
  secondary: 'border border-border-control bg-raised text-ink hover:bg-raised-hover active:bg-raised-hover',
  ghost: 'text-mute hover:bg-white/[0.04] hover:text-ink active:bg-white/[0.07]',
}

const sizes: Record<Size, string> = {
  md: 'h-11 px-4 text-body',
  lg: 'h-[52px] px-6 text-body-lg',
}

export function buttonClass(variant: Variant = 'secondary', size: Size = 'md', className?: string) {
  return cn(base, variants[variant], sizes[size], className)
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
}

/**
 * Todo botão principal leva adiante como o "Começar" do Hoje (rodada 3 do PR3 do APK): o toque marca a próxima
 * navegação (lib/motion, `notePrimaryPress`), e a tela sobe esmaecendo enquanto a próxima entra subindo. A pressão é a
 * mesma de sempre (`base` + `primary`), igual em todos.
 */
const primaryPress = <E extends { defaultPrevented: boolean; button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }>(
  variant: Variant | undefined,
  onClick: ((event: E) => void) | undefined,
) =>
  variant === 'primary'
    ? (event: E) => {
        if (plainClick(event)) notePrimaryPress()
        onClick?.(event)
      }
    : onClick

export function Button({ variant, size, className, type = 'button', onClick, ...props }: ButtonProps) {
  return <button type={type} className={buttonClass(variant, size, className)} onClick={primaryPress(variant, onClick)} {...props} />
}

export function ButtonLink({
  variant,
  size,
  className,
  onClick,
  ...props
}: LinkProps & { variant?: Variant; size?: Size }) {
  return <Link className={buttonClass(variant, size, className)} onClick={primaryPress(variant, onClick)} {...props} />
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
        'inline-flex size-11 shrink-0 items-center justify-center rounded-full text-mute transition-[transform,translate,scale,background-color,color] duration-150 hover:bg-white/[0.05] hover:text-ink active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}

export const chipClass =
  'inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-border-control bg-surface/70 px-3.5 text-body-sm font-medium text-mute transition-[transform,translate,scale,background-color,color,border-color] duration-150 hover:text-ink active:scale-[0.97]'

export function Card({ className, children, morphSource }: {
  className?: string
  children: ReactNode
  /** a questão aberta por um link dentro deste cartão cresce dele (lib/motion, `morph`) */
  morphSource?: boolean
}) {
  return (
    <div data-morph-source={morphSource ? '' : undefined} className={cn('rounded-card border border-line/60 bg-surface shadow-card', className)}>
      {children}
    </div>
  )
}

export function Page({ width = 'narrow', children }: { width?: 'narrow' | 'wide'; children: ReactNode }) {
  return <div className={cn('mx-auto w-full', width === 'narrow' ? 'max-w-[560px]' : 'max-w-[960px]')}>{children}</div>
}

type ScreenHeaderProps = {
  title: ReactNode
  eyebrow?: ReactNode
  aside?: ReactNode
  children?: ReactNode
  className?: string
  titleClassName?: string
  compact?: boolean
} & ({ variant?: 'top'; layout?: 'row' | 'dated' | 'plain' } | { variant: 'detail'; layout?: never })

export function ScreenHeader({
  title,
  eyebrow,
  aside,
  children,
  className,
  titleClassName,
  compact,
  variant = 'top',
  layout = 'row',
}: ScreenHeaderProps) {
  const Container = variant === 'detail' ? 'header' : 'div'
  const dated = variant === 'top' && layout === 'dated'
  const row = variant === 'top' && layout === 'row'
  const titleStyle = dated
    ? cn('mt-1 leading-tight tracking-[-0.025em]', compact ? 'text-heading-md' : 'text-heading-xl')
    : cn(
        'tracking-[-0.02em]',
        variant === 'detail' ? (compact ? 'text-[length:calc(var(--text-heading-lg)-2px)] leading-tight' : 'text-heading-lg leading-[1.15]') : 'text-heading-lg leading-tight',
      )

  return (
    <Container className={cn(row && 'flex items-center justify-between gap-3 pb-6 pt-2', dated && 'pb-2 pt-6', className)}>
      {eyebrow}
      <h1 className={cn('font-display font-bold text-ink', titleStyle, titleClassName)}>{title}</h1>
      {aside}
      {children}
    </Container>
  )
}

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn('text-label font-semibold uppercase tracking-[0.08em] text-faint', className)}>{children}</p>
}

export function Section({
  heading,
  action,
  children,
  ...props
}: ComponentPropsWithoutRef<'section'> & {
  heading?: { id: string; title: ReactNode; className?: string }
  action?: ReactNode
}) {
  const label = heading && (
    <Eyebrow className={heading.className}>
      <span id={heading.id}>{heading.title}</span>
    </Eyebrow>
  )

  return (
    <section aria-labelledby={heading?.id} {...props}>
      {action ? <div className="flex items-center justify-between px-1">{label}{action}</div> : label}
      {children}
    </section>
  )
}

export function ListRow({ divided, className, ...props }: ComponentPropsWithoutRef<'li'> & { divided?: boolean }) {
  return <li className={cn(divided && 'border-t border-line/70', className)} {...props} />
}

export function Notice({
  as: Container = 'div',
  tone = 'neutral',
  className,
  ...props
}: HTMLAttributes<HTMLElement> & { as?: 'div' | 'li'; tone?: 'neutral' | 'warning' }) {
  return (
    <Container
      className={cn(
        'rounded-2xl border text-body-sm leading-relaxed',
        tone === 'warning'
          ? 'flex min-w-0 items-start gap-2 border-warn/50 bg-warn/10 px-3 py-2 text-ink'
          : 'border-line px-4 py-3 text-mute',
        className,
      )}
      {...props}
    />
  )
}

type SegmentedControlProps<T extends string> = { label: string } & (
  | { links: ReadonlyArray<{ to: string; label: string; end?: boolean }> }
  | {
      options: ReadonlyArray<{ value: T; label: string }>
      value: T
      onChange: (value: T) => void
      compact?: boolean
    }
)

/**
 * Controle segmentado (Hoje/Semana, Esta/Próxima, Caminho/Habilidades): o segmento aceso é marcado pelo indicador
 * laranja deslizante (SlidingIndicator), que vai de um segmento ao outro já no toque, antes de a tela mudar.
 */
export function SegmentedControl<T extends string>(props: SegmentedControlProps<T>) {
  const compact = 'compact' in props && props.compact
  const indicator = useRef<IndicatorHandle>(null)
  const { pathname } = useLocation()
  const frame = cn('relative inline-flex rounded-full border border-line p-1', !compact && 'w-full bg-surface')
  // o fundo aceso é o indicador; o segmento troca só a cor do texto (e afunda no toque)
  const item = (active: boolean, className: string) => cn(
    'relative rounded-full font-semibold transition-[transform,translate,scale,color] duration-150 active:scale-[0.97]',
    className,
    active ? 'text-on-accent' : 'text-mute hover:text-ink',
  )
  const wideItem = 'flex h-9 flex-1 items-center justify-center text-body-sm'
  // Hoje e Semana montam cada uma o seu seletor: o deslize começado numa continua na outra (`continuity`)
  const pill = (
    <SlidingIndicator
      handle={indicator}
      active={activeSegment(props, pathname)}
      continuity={'links' in props ? `segmented:${props.label}` : undefined}
      className={cn('rounded-full bg-accent', !compact && 'shadow-card')}
    />
  )

  if ('links' in props) {
    return (
      <nav aria-label={props.label} className={cn(frame, 'max-w-[240px]')}>
        {pill}
        {props.links.map(({ to, label, end }, i) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            data-segment=""
            onClick={(event) => plainClick(event) && indicator.current?.moveTo(i)}
            className={({ isActive }) => item(isActive, cn(wideItem, 'px-4'))}
          >
            {label}
          </NavLink>
        ))}
      </nav>
    )
  }

  const optionClass = compact ? 'h-8 px-3 text-label' : cn(wideItem, 'whitespace-nowrap px-2')
  return (
    <div role="group" aria-label={props.label} className={cn(frame, !compact && 'max-w-[400px]')}>
      {pill}
      {props.options.map(({ value, label }, i) => (
        <button
          key={value}
          type="button"
          data-segment=""
          aria-pressed={props.value === value}
          onClick={() => {
            indicator.current?.moveTo(i)
            props.onChange(value)
          }}
          className={item(props.value === value, optionClass)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

/** O segmento aceso: o da opção escolhida, ou o do link cuja rota está aberta (como o NavLink, sem maiúsculas). */
function activeSegment<T extends string>(props: SegmentedControlProps<T>, pathname: string): number {
  if (!('links' in props)) return props.options.findIndex((option) => option.value === props.value)
  const path = pathname.toLowerCase().replace(/\/+$/, '') || '/'
  return props.links.findIndex(({ to, end }) => (end ? path === to : path === to || path.startsWith(`${to}/`)))
}

/** Um clique comum (botão principal, sem tecla modificadora): o que o link segue no próprio app. */
export const plainClick = (event: { defaultPrevented: boolean; button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }) =>
  !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey

export const inputClass =
  'h-12 w-full rounded-2xl border border-border-control bg-raised px-4 text-body-lg text-ink placeholder:text-faint focus:border-accent'

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-2 block text-body-sm text-mute">{label}</span>
      {children}
    </label>
  )
}

export function ChoiceGroup<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: Array<{ value: T; label: string }>
  onChange: (value: T) => void
}) {
  return (
    <fieldset>
      <legend className="mb-2 block text-body-sm text-mute">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
            className={cn(
              'h-10 rounded-full border px-4 text-body transition-[transform,translate,scale,background-color,color,border-color] duration-150 active:scale-[0.97]',
              value === option.value
                ? 'border-violet bg-violet/15 text-ink'
                : 'border-border-control text-mute hover:text-ink',
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  )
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
      <p className="font-display text-heading-xs font-bold text-ink">{title}</p>
      {text && <p className="mt-1.5 max-w-[30ch] text-body leading-relaxed text-mute">{text}</p>}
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
        <span className="block text-body-lg text-ink">{label}</span>
        {description && <span className="mt-0.5 block text-body-sm text-faint">{description}</span>}
      </span>
      <span
        aria-hidden
        className={cn(
          'relative h-7 w-12 shrink-0 rounded-full border transition-colors duration-200',
          checked ? 'border-violet bg-violet' : 'border-border-control bg-raised',
        )}
      >
        <span
          className={cn(
            'absolute top-xs size-5 rounded-full shadow transition-transform duration-200',
            checked ? 'translate-x-[23px] bg-on-accent' : 'translate-x-[3px] bg-switch-thumb-muted',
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
    // só aparece se a tela demorar: uma tela que chega logo não pisca o esqueleto antes (PR5b)
    <div className="mx-auto w-full max-w-[560px] animate-appear-late pt-6" role="status" aria-label="Carregando">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="mt-8 h-40 w-full" />
      <Skeleton className="mt-4 h-24 w-full" />
    </div>
  )
}
