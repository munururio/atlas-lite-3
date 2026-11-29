import { ChartColumn, Route, Sun, Target, type LucideIcon } from 'lucide-react'
import { Suspense, useLayoutEffect } from 'react'
import { Link, Outlet, ScrollRestoration, useLocation } from 'react-router'
import { cn } from '../lib/cn'
import { flushAfterRouterScroll } from '../lib/listRestore'
import { TAB_PATHS, within } from '../lib/nav'
import { Brand } from './Brand'
import { SidebarSecondaryNav } from './SecondaryNav'
import { ToastViewport } from './Toast'
import { PageSkeleton } from './ui'

interface Destination {
  to: string
  label: string
  icon: LucideIcon
  /** telas abertas a partir deste destino, que mantêm a aba acesa */
  also?: string[]
}

const LOOK: Record<string, { label: string; icon: LucideIcon }> = {
  '/': { label: 'Hoje', icon: Sun },
  '/treinar': { label: 'Treinar', icon: Target },
  '/aprender': { label: 'Aprender', icon: Route },
  '/evolucao': { label: 'Evolução', icon: ChartColumn },
}

// as abas e as telas que mantêm cada uma acesa vêm de lib/nav (a mesma regra decide a memória de cada aba)
const destinations: Destination[] = TAB_PATHS.map((tab) => ({ ...tab, ...LOOK[tab.to] }))

/** A aba acesa acompanha a rota e suas subtelas. */
function useIsActive() {
  // A comparação segue o casamento de rotas do React Router, sem diferenciar maiúsculas.
  const pathname = useLocation().pathname.toLowerCase()
  return ({ to, also }: Destination) => within(pathname, to) || !!also?.some((path) => within(pathname, path))
}

function BottomNav() {
  const active = useIsActive()
  return (
    <nav
      aria-label="Principal"
      className="fixed inset-x-0 bottom-0 z-30 px-3 pb-[calc(env(safe-area-inset-bottom)+var(--spacing-safe-inset))] md:hidden"
    >
      <div className="mx-auto flex max-w-[440px] rounded-[30px] bg-nav-surface-translucent p-1 shadow-nav backdrop-blur-xl">
        {destinations.map((destination) => {
          const { to, label, icon: Icon } = destination
          const lit = active(destination)
          return (
            <Link
              key={to}
              to={to}
              aria-current={lit ? 'page' : undefined}
              data-active={lit}
              className={cn(
                'relative flex h-[60px] flex-1 flex-col items-center justify-center gap-0.5 rounded-[26px] text-label font-semibold transition-colors',
                lit ? 'text-ink' : 'text-mute hover:text-ink',
              )}
            >
              <span className={cn('grid h-8 w-14 place-items-center rounded-full transition-colors', lit && 'bg-accent text-on-accent')}>
                <Icon size={20} strokeWidth={lit ? 2.2 : 1.8} aria-hidden />
              </span>
              {label}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}

function Sidebar() {
  const active = useIsActive()
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-sidebar flex-col items-center overflow-y-auto border-r border-line/70 bg-canvas py-6 md:flex">
      <Link to="/" aria-label="atlas — Hoje" className="mb-8 flex h-11 shrink-0 items-center rounded-full">
        <Brand compact />
      </Link>
      <nav aria-label="Principal" className="flex flex-col gap-2">
        {destinations.map((destination) => {
          const { to, label, icon: Icon } = destination
          const lit = active(destination)
          return (
            <Link
              key={to}
              to={to}
              aria-current={lit ? 'page' : undefined}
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
            </Link>
          )
        })}
      </nav>
      <SidebarSecondaryNav />
    </aside>
  )
}

/**
 * Roda, logo depois da rolagem do roteador e no mesmo commit, o primeiro passo das listas que devolvem a própria rolagem
 * (o Treinar): os efeitos de um mesmo pai rodam na ordem, e este vem depois do ScrollRestoration.
 */
function AfterRouterScroll() {
  const location = useLocation()
  useLayoutEffect(() => flushAfterRouterScroll(), [location])
  return null
}

export function AppShell() {
  const { pathname } = useLocation()
  // telas imersivas, sem a barra de baixo: a sessão de estudo do curso e o espaço de resolução de um problema (PR4a)
  const problemScreen = /^\/treinar\/[^/]/.test(pathname.toLowerCase())
  const immersive = within(pathname.toLowerCase(), '/estudar') || problemScreen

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
          {/* um recipiente só, sem chave: trocar de aba troca a tela dentro dele, sem recriá-lo nem reaplicar a entrada
              (que fica só na primeira montagem do app). Cada tela com parâmetro na rota (um problema, uma habilidade, um
              módulo, uma atividade) recomeça sozinha quando o parâmetro muda */}
          <div className="animate-rise">
            <Outlet />
          </div>
        </Suspense>
      </main>
      {!immersive && <BottomNav />}
      <ToastViewport raised={!immersive} aboveBar={problemScreen} />
      <ScrollRestoration />
      {/* depois do ScrollRestoration: o efeito dele já rolou quando este roda (lib/listRestore) */}
      <AfterRouterScroll />
    </div>
  )
}
