import { ChartColumn, Route, Sun, Target, type LucideIcon } from 'lucide-react'
import { Suspense, useLayoutEffect, useRef, type ReactNode } from 'react'
import { Link, Outlet, ScrollRestoration, useLocation, useNavigationType } from 'react-router'
import { cn } from '../lib/cn'
import { useEditing, useKeepFocusedVisible } from '../lib/keyboard'
import { flushAfterRouterScroll } from '../lib/listRestore'
import { EASE_OUT_SOFT, PAGE_MOTION, pageMotion, reducedMotion } from '../lib/motion'
import { TAB_PATHS, within } from '../lib/nav'
import { Brand } from './Brand'
import { SidebarSecondaryNav } from './SecondaryNav'
import { SheetBackGuard } from './Sheet'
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
  // digitando num aparelho de toque, a barra sai do caminho do teclado (e volta ao terminar), sem mexer no layout
  const editing = useEditing()
  return (
    <nav
      aria-label="Principal"
      inert={editing}
      data-editing={editing || undefined}
      className={cn(
        'fixed inset-x-0 bottom-0 z-30 px-3 pb-[calc(env(safe-area-inset-bottom)+var(--spacing-safe-inset))] transition-[transform,translate,scale,opacity] duration-200 ease-out md:hidden',
        editing && 'pointer-events-none translate-y-full opacity-0',
      )}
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
                'group relative flex h-[60px] flex-1 flex-col items-center justify-center gap-0.5 rounded-[26px] text-label font-semibold transition-colors',
                lit ? 'text-ink' : 'text-mute hover:text-ink',
              )}
            >
              <span className={cn('grid h-8 w-14 place-items-center rounded-full transition-[background-color,color,transform,translate,scale] duration-150 group-active:scale-[0.97]', lit && 'bg-accent text-on-accent')}>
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
                'group relative flex size-16 flex-col items-center justify-center gap-1 rounded-2xl text-caption-lg font-semibold transition-colors',
                lit ? 'text-ink' : 'text-mute hover:bg-white/[0.04] hover:text-ink',
              )}
            >
              <span className={cn('grid h-8 w-12 place-items-center rounded-full transition-[background-color,color,transform,translate,scale] duration-150 group-active:scale-[0.97]', lit && 'bg-accent text-on-accent')}>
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

const TAB_ROOTS = TAB_PATHS.map((tab) => tab.to)

/**
 * O palco das telas (PR5b): a tela nova entra com um movimento curto, conforme a navegação (lib/motion: trocar de aba,
 * abrir um detalhe, voltar). Animado pela Web Animations API, sem recriar nada: o palco e o recipiente acima dele são os
 * mesmos de sempre (PR5a). Só uma animação por vez (a anterior é cancelada), só opacidade e transform, sem preencher o
 * fim (nada fica aplicado depois) e nenhuma para quem pediu menos movimento.
 */
function PageStage({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const navigationType = useNavigationType()
  const stage = useRef<HTMLDivElement>(null)
  const previous = useRef<string | null>(null)
  const running = useRef<Animation | null>(null)
  useLayoutEffect(() => {
    const motion = pageMotion(previous.current, pathname, navigationType, TAB_ROOTS)
    previous.current = pathname
    const element = stage.current
    // a transição anterior nunca passa para a tela seguinte: cancela também quando esta não tem transição (Hoje ⇄
    // Semana logo depois de trocar de aba)
    running.current?.cancel()
    running.current = null
    if (motion === 'none' || !element || typeof element.animate !== 'function' || reducedMotion()) return
    const { keyframes, duration } = PAGE_MOTION[motion]
    // sem `fill`: terminada, nada fica aplicado (nem transform, que mudaria medidas e o posicionamento de filhos)
    running.current = element.animate(keyframes, { duration, easing: EASE_OUT_SOFT })
  }, [pathname, navigationType])
  return (
    <div ref={stage} data-page-stage="">
      {children}
    </div>
  )
}

export function AppShell() {
  const { pathname } = useLocation()
  // com o teclado abrindo ou fechando, o campo focado e o botão dele voltam à vista (lib/keyboard)
  useKeepFocusedVisible()
  // telas imersivas, sem a barra de baixo: a sessão de estudo do curso e o espaço de resolução de um problema (PR4a)
  const problemScreen = /^\/treinar\/[^/]/.test(pathname.toLowerCase())
  const immersive = within(pathname.toLowerCase(), '/estudar') || problemScreen

  return (
    <div className="min-h-dvh md:pl-sidebar">
      <Sidebar />
      <main
        className={cn(
          'w-full px-5 pt-[calc(env(safe-area-inset-top)+var(--spacing-safe-inset))] md:px-10 md:pt-10',
          // a reserva do fim da página: a altura da barra de baixo + o safe-area-inset (uma vez) + respiro; nas telas
          // imersivas, só o inset + respiro, que o rodapé fixo delas (resolução, aula) ocupa quando existe (PR5b). Com o
          // teclado aberto, mais o que ele cobre: o último campo da página consegue subir acima dele (lib/keyboard)
          immersive
            ? 'pb-[calc(env(safe-area-inset-bottom)+var(--spacing-page-end)+var(--keyboard-inset,0px))]'
            : 'pb-[calc(var(--spacing-nav-bar)+env(safe-area-inset-bottom)+48px+var(--keyboard-inset,0px))] md:pb-[calc(4rem+var(--keyboard-inset,0px))]',
        )}
      >
        <Suspense fallback={<PageSkeleton />}>
          {/* um recipiente só, sem chave: trocar de aba troca a tela dentro dele, sem recriá-lo (PR5a). Cada tela com
              parâmetro na rota (um problema, uma habilidade, um módulo, uma atividade) recomeça sozinha quando o parâmetro
              muda. O movimento de entrada fica no palco, por navegação (PR5b) */}
          <div>
            <PageStage>
              <Outlet />
            </PageStage>
          </div>
        </Suspense>
      </main>
      {!immersive && <BottomNav />}
      <ToastViewport raised={!immersive} aboveBar={problemScreen} />
      <ScrollRestoration />
      {/* depois do ScrollRestoration: o efeito dele já rolou quando este roda (lib/listRestore) */}
      <AfterRouterScroll />
      {/* o Voltar do sistema com um painel aberto fecha o painel: um bloqueio só, registrado desde o início (Sheet) */}
      <SheetBackGuard />
    </div>
  )
}
