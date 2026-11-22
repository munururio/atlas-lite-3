import { CalendarDays, Settings } from 'lucide-react'
import { Link, matchPath, useLocation } from 'react-router'
import { cn } from '../lib/cn'

const destinations = [
  { to: '/agenda', label: 'Agenda', icon: CalendarDays },
  { to: '/configuracoes', label: 'Configurações', icon: Settings },
]

function SecondaryNav({ mobile, className }: { mobile: boolean; className?: string }) {
  const { pathname } = useLocation()
  return (
    <nav aria-label="Acesso secundário" className={cn(mobile ? 'flex shrink-0 items-center gap-1 md:hidden' : 'flex w-full flex-col items-center gap-2', className)}>
      {destinations.map(({ to, label, icon: Icon }) => {
        const active = Boolean(matchPath(to, pathname))
        return (
          <Link
            key={to}
            to={to}
            aria-current={active ? 'page' : undefined}
            aria-label={mobile ? label : undefined}
            title={mobile ? label : undefined}
            data-active={active}
            className={cn(
              'flex items-center justify-center transition-colors',
              mobile ? 'size-11 rounded-full' : 'h-14 w-[76px] flex-col gap-1 rounded-2xl text-caption font-semibold',
              active ? 'bg-raised text-ink ring-1 ring-inset ring-border-control' : 'text-mute hover:bg-raised hover:text-ink',
            )}
          >
            <Icon size={20} strokeWidth={active ? 2.2 : 1.8} aria-hidden />
            {!mobile && label}
          </Link>
        )
      })}
    </nav>
  )
}

export function MobileSecondaryNav({ className }: { className?: string }) {
  return <SecondaryNav mobile className={className} />
}

export function SidebarSecondaryNav() {
  return <SecondaryNav mobile={false} className="mt-auto pt-4" />
}
