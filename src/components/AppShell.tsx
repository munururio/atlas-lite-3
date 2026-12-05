import { ChartColumn, Route, Sun, Target, type LucideIcon } from 'lucide-react'
import { Suspense, use, useEffect, useLayoutEffect, useRef, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { Link, Outlet, ScrollRestoration, useLocation, useNavigate, useNavigationType } from 'react-router'
import { cn } from '../lib/cn'
import { useEditing, useKeepFocusedVisible } from '../lib/keyboard'
import { afterRouterScroll, flushAfterRouterScroll } from '../lib/listRestore'
import { comparablePath, EASE_OUT_SOFT, endPageExit, lockTouches, LOCK_SLACK, morphGhost, noteMorphSource, notePageRenderStart, notePageShown, PAGE_MOTION, pageExitGate, pageMotion, reducedMotion, takePageHint } from '../lib/motion'
import { historyIndex, TAB_PATHS, tabOf, within } from '../lib/nav'
import { Brand } from './Brand'
import { PersistentSecondaryNav, SidebarSecondaryNav } from './SecondaryNav'
import { SheetBackGuard } from './Sheet'
import { SlidingIndicator, type IndicatorHandle } from './SlidingIndicator'
import { ToastViewport } from './Toast'
import { PageSkeleton, plainClick } from './ui'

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

/** O arraste começa depois de o dedo andar isto na horizontal (e mais que na vertical): antes disso, é um toque. */
const DRAG_START = 10
/** O clique que o navegador manda depois de soltar um arraste chega logo; passado isto, um clique é um clique. */
const SWALLOW_WINDOW = 600

/**
 * A barra de abas. O indicador laranja desliza da aba atual para a tocada já no toque (a tela nova chega depois). Segurar
 * o dedo na bolha a faz crescer um pouco (a pressão), já no toque. Arrastar o dedo pela barra leva a bolha junto,
 * esticando com a velocidade, sem trocar de tela; ao soltar, ela encaixa na aba mais perto, e só então a tela troca (com
 * a transição). Um toque continua um toque: o arraste só começa depois de {DRAG_START} px na horizontal.
 */
function BottomNav() {
  const active = useIsActive()
  const navigate = useNavigate()
  const indicator = useRef<IndicatorHandle>(null)
  const drag = useRef<{ id: number; x: number; y: number; dragging: boolean; lastX: number; lastT: number; velocity: number } | null>(null)
  /** o clique que vem do ponteiro que acabou de encerrar um arraste (só esse) não é um toque numa aba */
  const swallow = useRef<{ pointerId: number; until: number } | null>(null)
  const lit = destinations.findIndex((destination) => active(destination))
  // digitando num aparelho de toque, a barra sai do caminho do teclado (e volta ao terminar), sem mexer no layout
  const editing = useEditing()

  /** encerra o gesto: `point` é onde o dedo soltou (encaixa na aba mais perto); sem ponto, cancelado (volta à acesa) */
  const finish = (point: number | null, pointerId: number) => {
    const state = drag.current
    drag.current = null
    if (!state) return
    if (!state.dragging) return indicator.current?.release()
    // só um pointerup gera clique: o cancelado não deixa nada para engolir (o próximo Enter na aba vale)
    swallow.current = point === null ? null : { pointerId, until: performance.now() + SWALLOW_WINDOW }
    const target = point === null ? lit : (indicator.current?.nearest(point) ?? lit)
    indicator.current?.settle(target)
    if (target >= 0 && target !== lit) navigate(destinations[target].to)
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !event.isPrimary) return
    swallow.current = null
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false, lastX: event.clientX, lastT: event.timeStamp, velocity: 0 }
    // o dedo na bolha (a aba acesa): ela cresce já, antes de qualquer arraste
    if (lit >= 0 && indicator.current?.nearest(event.clientX) === lit) indicator.current.press()
  }
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const state = drag.current
    if (!state || state.id !== event.pointerId) return
    // o botão já foi solto sem o pointerup chegar aqui (soltou fora da janela, por exemplo): o gesto acabou
    if (event.pointerType === 'mouse' && event.buttons === 0) return finish(null, event.pointerId)
    if (!state.dragging) {
      const dx = Math.abs(event.clientX - state.x)
      if (dx < DRAG_START || dx < Math.abs(event.clientY - state.y)) return
      state.dragging = true
      event.currentTarget.setPointerCapture(event.pointerId)
    }
    const dt = Math.max(1, event.timeStamp - state.lastT)
    // a velocidade suavizada (px/ms): a bolha estica com o movimento e volta a encolher quando o dedo para
    state.velocity = state.velocity * 0.6 + ((event.clientX - state.lastX) / dt) * 0.4
    state.lastX = event.clientX
    state.lastT = event.timeStamp
    indicator.current?.drag(event.clientX, state.velocity)
  }
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id === event.pointerId) finish(event.clientX, event.pointerId)
  }
  const onPointerCancel = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id === event.pointerId) finish(null, event.pointerId)
  }
  // o dedo saiu da barra antes de virar arraste (sem captura): o gesto é esquecido, e a bolha volta
  const onPointerLeave = (event: PointerEvent<HTMLDivElement>) => {
    const state = drag.current
    if (state?.id === event.pointerId && !state.dragging) finish(null, event.pointerId)
  }
  // a captura se perdeu no meio do arraste (o sistema tomou o gesto, o elemento saiu): cancela, sem trocar de tela
  const onLostPointerCapture = (event: PointerEvent<HTMLDivElement>) => {
    // só a captura da própria barra (a captura implícita do toque, que o link perde quando a barra a toma, sobe até aqui
    // e não é o fim de nada)
    if (event.target !== event.currentTarget) return
    const state = drag.current
    if (state?.id === event.pointerId && state.dragging) finish(null, event.pointerId)
  }
  const onClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    const pending = swallow.current
    if (!pending) return
    swallow.current = null
    const pointerId = (event.nativeEvent as globalThis.PointerEvent).pointerId
    // o clique do mesmo ponteiro, logo depois de soltar; sem pointerId (navegador antigo), só um clique de ponteiro
    // (detail > 0; o Enter do teclado tem detail 0)
    const same = pointerId === undefined ? event.detail > 0 : pointerId === pending.pointerId
    if (!same || performance.now() > pending.until) return
    event.preventDefault()
    event.stopPropagation()
  }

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
      <div
        // `pan-y`: o arraste horizontal fica com a barra (sem o navegador tomar o gesto); a rolagem vertical continua
        className="relative mx-auto flex max-w-[440px] touch-pan-y rounded-[30px] bg-nav-surface-translucent p-1 shadow-nav backdrop-blur-xl"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={onPointerLeave}
        onLostPointerCapture={onLostPointerCapture}
        onClickCapture={onClickCapture}
      >
        <SlidingIndicator handle={indicator} active={lit} className="rounded-full bg-accent" />
        {destinations.map((destination, i) => {
          const { to, label, icon: Icon } = destination
          const on = i === lit
          return (
            <Link
              key={to}
              to={to}
              draggable={false}
              aria-current={on ? 'page' : undefined}
              data-active={on}
              data-segment=""
              onClick={(event) => plainClick(event) && indicator.current?.moveTo(i)}
              className={cn(
                'group relative flex h-[60px] flex-1 select-none flex-col items-center justify-center gap-0.5 rounded-[26px] text-label font-semibold transition-colors',
                on ? 'text-ink' : 'text-mute hover:text-ink',
              )}
            >
              {/* a forma acesa: pintada pelo indicador deslizante, atrás do ícone */}
              <span data-pill="" className={cn('grid h-8 w-14 place-items-center rounded-full transition-[color,transform,translate,scale] duration-150 group-active:scale-[0.97]', on && 'text-on-accent')}>
                <Icon size={20} strokeWidth={on ? 2.2 : 1.8} aria-hidden />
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
  const indicator = useRef<IndicatorHandle>(null)
  const lit = destinations.findIndex((destination) => active(destination))
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-sidebar flex-col items-center overflow-y-auto border-r border-line/70 bg-canvas py-6 md:flex">
      <Link to="/" aria-label="atlas — Hoje" className="mb-8 flex h-11 shrink-0 items-center rounded-full">
        <Brand compact />
      </Link>
      <nav aria-label="Principal" className="relative flex flex-col gap-2">
        {/* a mesma pílula deslizante da barra de baixo, na vertical */}
        <SlidingIndicator handle={indicator} active={lit} axis="y" className="rounded-full bg-accent" />
        {destinations.map((destination, i) => {
          const { to, label, icon: Icon } = destination
          const on = i === lit
          return (
            <Link
              key={to}
              to={to}
              aria-current={on ? 'page' : undefined}
              data-active={on}
              data-segment=""
              onClick={(event) => plainClick(event) && indicator.current?.moveTo(i)}
              className={cn(
                'group relative flex size-16 flex-col items-center justify-center gap-1 rounded-2xl text-caption-lg font-semibold transition-colors',
                on ? 'text-ink' : 'text-mute hover:bg-white/[0.04] hover:text-ink',
              )}
            >
              <span data-pill="" className={cn('grid h-8 w-12 place-items-center rounded-full transition-[color,transform,translate,scale] duration-150 group-active:scale-[0.97]', on && 'text-on-accent')}>
                <Icon size={20} strokeWidth={on ? 2.2 : 1.8} aria-hidden />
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
 * O palco das telas (PR5b; transições nativas no PR3 do APK): a tela nova entra com um movimento curto, conforme a
 * navegação (lib/motion: trocar de aba para um lado ou outro, abrir um detalhe, voltar, entrar na aula pelo Hoje, abrir
 * a questão crescendo do cartão). Animado pela Web Animations API, sem recriar nada: o palco e o recipiente acima dele
 * são os mesmos de sempre (PR5a). Só uma animação por vez (a anterior é cancelada), só opacidade e transform, sem
 * preencher o fim (nada fica aplicado depois) e nenhuma para quem pediu menos movimento. Enquanto a tela entra, o palco
 * não recebe toques (`data-page-moving`): nada desliza sob um toque que começou no meio da entrada.
 */
function PageStage({ children }: { children: ReactNode }) {
  const { pathname, key } = useLocation()
  const navigationType = useNavigationType()
  const stage = useRef<HTMLDivElement>(null)
  const previous = useRef<string | null>(null)
  const previousIndex = useRef(0)
  const running = useRef<Animation | null>(null)
  const unlock = useRef<() => void>(() => {})
  const ghost = useRef<{ animation: Animation | null; unschedule: () => void } | null>(null)
  // o cartão de onde a questão vai abrir: anotado no toque, antes de o link navegar (um ouvinte só, para a lista toda)
  useEffect(() => {
    document.addEventListener('click', noteMorphSource, { capture: true })
    return () => document.removeEventListener('click', noteMorphSource, { capture: true })
  }, [])
  // desmontado (o app trocado pela tela de erro): nada fica rodando nem travando toques
  useLayoutEffect(
    () => () => {
      running.current?.cancel()
      ghost.current?.unschedule()
      ghost.current?.animation?.cancel()
      unlock.current()
      endPageExit()
    },
    [],
  )
  useLayoutEffect(() => {
    // a posição no histórico diz se um POP foi para trás (Voltar) ou para a frente (o Avançar do navegador). Acompanhada
    // a CADA entrada (também as da mesma tela, como um painel aberto ou a busca na URL): a direção do próximo POP sai
    // da entrada em que você está de fato, e não da última tela diferente
    const index = historyIndex()
    const forward = index > previousIndex.current
    previousIndex.current = index
    // a tela montada agora é a origem da próxima saída; a saída da navegação que chegou (ou de outra tela) termina
    notePageShown(pathname, key, index)
    endPageExit({ pathname, key })
    const from = previous.current
    // a mesma tela (outra entrada dela): nenhuma transição nova, e a que estiver rodando continua
    if (from !== null && from === pathname) return
    previous.current = pathname
    const hint = from === null ? null : takePageHint()
    let motion = pageMotion(from, pathname, navigationType, { tabRoots: TAB_ROOTS, tabOf, forward, hint: hint?.hint })
    const element = stage.current
    // a tela nova chegou: a saída da anterior (App.tsx → lib/motion) termina aqui, e a entrada toma o lugar no mesmo
    // quadro. A transição anterior nunca passa para a tela seguinte: cancela também quando esta não tem transição (Hoje
    // ⇄ Semana logo depois de trocar de aba)
    endPageExit()
    running.current?.cancel()
    running.current = null
    unlock.current()
    ghost.current?.unschedule()
    ghost.current?.animation?.cancel()
    ghost.current = null
    if (motion === 'none' || !element || typeof element.animate !== 'function' || reducedMotion()) return
    // a questão cresce do cartão só se ela é mesmo o destino do cartão tocado e já está na tela; senão, entra como um
    // detalhe qualquer
    const morph = hint?.morph
    const target = motion === 'morph' ? element.querySelector<HTMLElement>('[data-morph-target]') : null
    if (motion === 'morph' && (!morph || !target || morph.path !== comparablePath(pathname))) motion = 'enter'
    const { keyframes, duration, easing = EASE_OUT_SOFT } = PAGE_MOTION[motion]
    // sem `fill`: terminada, nada fica aplicado (nem transform, que mudaria medidas e o posicionamento de filhos)
    const animation = element.animate(keyframes, { duration, easing, id: 'page-enter' })
    running.current = animation
    // sem toques enquanto a tela entra; a trava sai no fim da animação, no cancelamento ou, no máximo, no prazo
    const release = lockTouches(element, duration + LOCK_SLACK)
    unlock.current = release
    const settle = () => {
      if (running.current === animation) running.current = null
      release()
    }
    animation.finished.then(settle, settle)
    if (motion === 'morph' && morph && target) {
      // medido depois da rolagem do roteador (a questão abre no topo), no mesmo commit, antes de pintar
      const landing: { animation: Animation | null; unschedule: () => void } = { animation: null, unschedule: () => {} }
      landing.unschedule = afterRouterScroll(() => {
        landing.animation = morphGhost(morph, target)
      })
      ghost.current = landing
    }
  }, [key, pathname, navigationType])
  return (
    <div ref={stage} data-page-stage="">
      {/* a saída da tela, no instante da navegação, anima esta camada (e não o palco, que é o da entrada) */}
      <div data-page-leave="">
        <RenderStart navigation={key} />
        {children}
        <ExitGate navigation={key} />
      </div>
    </div>
  )
}

/** Marca o início da renderização da tela nova (antes da página): a espera de `ExitGate` desconta só a renderização. */
function RenderStart({ navigation }: { navigation: string }) {
  notePageRenderStart(navigation)
  return null
}

/**
 * Troca de aba: a tela nova espera a saída da atual chegar ao ponto de passagem (lib/motion, `handoff`). Fica DEPOIS da
 * tela, para a tela nova renderizar enquanto a saída corre: dentro da transição do roteador, suspender aqui só segura o
 * commit (a tela atual continua saindo) até max(tela pronta, ponto de passagem), sem atrasar a renderização.
 */
function ExitGate({ navigation }: { navigation: string }) {
  const gate = pageExitGate(navigation)
  if (gate) use(gate)
  return null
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
      {/* agenda e configurações do celular: um só, fora do palco (não transiciona com a tela; cada tela reserva o lugar) */}
      <PersistentSecondaryNav />
      <main
        className={cn(
          // `overflow-x: clip`: a tela que entra deslizando não abre rolagem lateral (e, sem virar um contêiner de
          // rolagem, não muda nada para o `sticky` dos rodapés)
          'w-full overflow-x-clip px-5 pt-[calc(env(safe-area-inset-top)+var(--spacing-safe-inset))] md:px-10 md:pt-10',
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
