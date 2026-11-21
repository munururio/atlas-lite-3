import { CalendarDays, RotateCcw, Route, Sun, type LucideIcon } from 'lucide-react'
import { Suspense } from 'react'
import { NavLink, Outlet, ScrollRestoration, useLocation } from 'react-router'
import { cn } from '../lib/cn'
import { useCatalog, splitReviews } from '../state/catalog'
import { useAtlasState } from '../state/store'
import { Brand } from './Brand'
import { ToastViewport } from './Toast'
import { PageSkeleton } from './ui'

interface Destination {
  to: string
  label: string
  icon: LucideIcon
  end?: boolean
  /** telas abertas a partir deste destino, que mantêm a aba acesa */
  also?: string[]
}

// quatro destinos: a Agenda escolar é uma aba própria, sem passar por Hoje
// (o Progresso abre pelo topo do Hoje e mantém a aba Hoje acesa)
const destinations: Destination[] = [
  { to: '/', label: 'Hoje', icon: Sun, end: true, also: ['/semana', '/progresso'] },
  { to: '/trilha', label: 'Trilha', icon: Route, also: ['/habilidade', '/ponto-de-partida', '/desafios'] },
  { to: '/agenda', label: 'Agenda', icon: CalendarDays },
  { to: '/revisao', label: 'Revisão', icon: RotateCcw },
]

function useIsActive() {
  const { pathname } = useLocation()
  return (to: string, isActive: boolean) =>
    isActive || !!destinations.find((d) => d.to === to)?.also?.some((path) => pathname.startsWith(path))
}

function useDueCount() {
  const state = useAtlasState()
  const catalog = useCatalog()
  return splitReviews(state, catalog).due.length
}

function BottomNav() {
  const due = useDueCount()
  const active = useIsActive()
  return (
    <nav
      aria-label="Principal"
      className="fixed inset-x-0 bottom-0 z-30 px-4 pb-[calc(env(safe-area-inset-bottom)+var(--spacing-safe-inset))] md:hidden"
    >
      <div className="mx-auto flex max-w-[420px] rounded-full border border-line/90 bg-nav-surface-translucent p-1.5 shadow-card backdrop-blur-xl">
        {destinations.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              cn(
                'relative flex h-[52px] flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-caption-lg font-medium transition-colors',
                active(to, isActive) ? 'bg-raised text-ink' : 'text-faint hover:text-mute',
              )
            }
          >
            {({ isActive }) => (
              <>
                <span className="relative">
                  <Icon size={20} strokeWidth={active(to, isActive) ? 2 : 1.7} className={active(to, isActive) ? 'text-violet-soft' : ''} aria-hidden />
                  {to === '/revisao' && due > 0 && (
                    <span className="absolute -right-1 -top-0.5 size-2 rounded-full bg-violet ring-2 ring-nav-surface" aria-hidden />
                  )}
                </span>
                {label}
                {to === '/revisao' && due > 0 && <span className="sr-only">, {due} pendentes</span>}
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  )
}

function Sidebar() {
  const due = useDueCount()
  const active = useIsActive()
  return (
    <nav
      aria-label="Principal"
      className="fixed inset-y-0 left-0 z-30 hidden w-[88px] flex-col items-center border-r border-line/70 bg-canvas py-6 md:flex"
    >
      <NavLink to="/" aria-label="atlas — Hoje" className="mb-8 flex h-11 items-center">
        <Brand compact />
      </NavLink>
      <div className="flex flex-col gap-2">
        {destinations.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              cn(
                'relative flex size-16 flex-col items-center justify-center gap-1 rounded-2xl text-caption-lg font-medium transition-colors',
                active(to, isActive) ? 'bg-raised text-ink' : 'text-faint hover:bg-white/[0.03] hover:text-mute',
              )
            }
          >
            {({ isActive }) => (
              <>
                <Icon size={20} strokeWidth={active(to, isActive) ? 2 : 1.7} className={active(to, isActive) ? 'text-violet-soft' : ''} aria-hidden />
                {label}
                {to === '/revisao' && due > 0 && (
                  <span className="absolute right-3 top-3 size-2 rounded-full bg-violet" aria-label={`${due} pendentes`} />
                )}
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  )
}

export function AppShell() {
  const { pathname } = useLocation()
  const immersive = pathname.startsWith('/estudar')

  return (
    <div className="min-h-dvh md:pl-sidebar">
      <Sidebar />
      <main
        className={cn(
          'w-full px-5 pt-[calc(env(safe-area-inset-top)+var(--spacing-safe-inset))] md:px-10 md:pt-10',
          immersive ? 'pb-6' : 'pb-32 md:pb-16',
        )}
      >
        <Suspense fallback={<PageSkeleton />}>
          <div key={pathname} className="animate-rise">
            <Outlet />
          </div>
        </Suspense>
      </main>
      {!immersive && <BottomNav />}
      <ToastViewport raised={!immersive} />
      <ScrollRestoration />
    </div>
  )
}
