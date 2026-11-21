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

/** A aba acesa: a própria rota (como o NavLink decide) ou uma das telas abertas a partir dela (`also`). */
function useIsActive() {
  // o roteador casa rotas sem diferenciar maiúsculas (/#/AGENDA abre a Agenda); a aba acesa segue a mesma regra
  const pathname = useLocation().pathname.toLowerCase()
  return ({ to, end, also }: Destination) =>
    (end ? pathname === to : pathname === to || pathname.startsWith(`${to}/`)) || !!also?.some((path) => pathname.startsWith(path))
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
      className="fixed inset-x-0 bottom-0 z-30 px-3 pb-[calc(env(safe-area-inset-bottom)+var(--spacing-safe-inset))] md:hidden"
    >
      <div className="mx-auto flex max-w-[440px] rounded-[30px] bg-nav-surface-translucent p-1 shadow-nav backdrop-blur-xl">
        {destinations.map((destination) => {
          const { to, label, icon: Icon, end } = destination
          const lit = active(destination)
          return (
            <NavLink
              key={to}
              to={to}
              end={end}
              data-active={lit}
              className={cn(
                'relative flex h-[60px] flex-1 flex-col items-center justify-center gap-0.5 rounded-[26px] text-label font-semibold transition-colors',
                lit ? 'text-ink' : 'text-mute hover:text-ink',
              )}
            >
              <span className={cn('relative grid h-8 w-14 place-items-center rounded-full transition-colors', lit && 'bg-accent text-on-accent')}>
                <Icon size={20} strokeWidth={lit ? 2.2 : 1.8} aria-hidden />
                {to === '/revisao' && due > 0 && (
                  <span className="absolute right-3 top-0.5 size-2 rounded-full bg-accent-soft ring-2 ring-nav-surface" aria-hidden />
                )}
              </span>
              {label}
              {to === '/revisao' && due > 0 && <span className="sr-only">, {due} pendentes</span>}
            </NavLink>
          )
        })}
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
      <NavLink to="/" aria-label="atlas — Hoje" className="mb-8 flex h-11 items-center rounded-full">
        <Brand compact />
      </NavLink>
      <div className="flex flex-col gap-2">
        {destinations.map((destination) => {
          const { to, label, icon: Icon, end } = destination
          const lit = active(destination)
          return (
            <NavLink
              key={to}
              to={to}
              end={end}
              data-active={lit}
              className={cn(
                'relative flex size-16 flex-col items-center justify-center gap-1 rounded-2xl text-caption-lg font-semibold transition-colors',
                lit ? 'text-ink' : 'text-mute hover:bg-white/[0.04] hover:text-ink',
              )}
            >
              <span className={cn('grid h-8 w-12 place-items-center rounded-full transition-colors', lit && 'bg-accent text-on-accent')}>
                <Icon size={20} strokeWidth={lit ? 2.2 : 1.8} aria-hidden />
              </span>
              {label}
              {to === '/revisao' && due > 0 && (
                <span className="absolute right-2.5 top-2 size-2 rounded-full bg-accent-soft" aria-label={`${due} pendentes`} />
              )}
            </NavLink>
          )
        })}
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
