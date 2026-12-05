import { CalendarDays, Settings } from 'lucide-react'
import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { Link, matchPath, useLocation } from 'react-router'
import { cn } from '../lib/cn'
import { EASE_OUT_SOFT, reducedMotion } from '../lib/motion'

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

/*
 * O acesso secundário do celular (agenda e configurações, no topo das abas) é PERSISTENTE (rodada 3 do PR3 do APK): um
 * só, fora do palco que anima as telas (AppShell). Antes, cada tela desenhava o seu dentro do próprio cabeçalho, e o
 * cabeçalho está dentro do palco: a cada troca de tela os ícones saíam e entravam junto com a página, como se
 * recarregassem. Agora a tela só reserva o lugar dele no cabeçalho (`MobileSecondaryNav`, um espaço vazio do mesmo
 * tamanho, no mesmo ponto do layout de antes), e o único acesso secundário fica parado sobre esse lugar enquanto o
 * conteúdo transiciona por baixo.
 */
let slot: HTMLElement | null = null
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const setSlot = (element: HTMLElement | null) => {
  if (slot === element) return
  slot = element
  listeners.forEach((listener) => listener())
}

/** O lugar do acesso secundário no cabeçalho de uma tela (celular): o espaço que o acesso persistente ocupa. */
export function MobileSecondaryNav({ className }: { className?: string }) {
  const own = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    setSlot(own.current)
    return () => {
      if (slot === own.current) setSlot(null)
    }
  }, [])
  // o tamanho do acesso: dois botões de 44 px com 4 px entre eles
  return <div ref={own} aria-hidden data-secondary-slot="" className={cn('h-11 w-[92px] shrink-0 md:hidden', className)} />
}

/** A posição de um elemento no documento pelo layout (sem os transforms das transições de tela que estão rodando). */
function layoutPosition(element: HTMLElement) {
  let x = 0
  let y = 0
  let node: HTMLElement | null = element
  while (node) {
    x += node.offsetLeft
    y += node.offsetTop
    node = node.offsetParent as HTMLElement | null
  }
  return { x, y }
}

/**
 * O acesso secundário persistente (AppShell, fora do palco): fica sobre o lugar reservado pela tela que está montada e
 * some nas telas sem ele. Não anima com a tela; só aparece esmaecendo quando a tela anterior não o tinha.
 */
export function PersistentSecondaryNav() {
  const current = useSyncExternalStore(subscribe, () => slot, () => null)
  const box = useRef<HTMLDivElement>(null)
  const shown = useRef<{ x: number; y: number } | null>(null)
  useLayoutEffect(() => {
    const node = box.current
    if (!node) return
    const place = () => {
      // sem lugar, ou lugar escondido (do tablet para cima, a lateral tem o seu): some
      if (!current || !current.isConnected || current.offsetParent === null) {
        node.hidden = true
        shown.current = null
        return
      }
      const { x, y } = layoutPosition(current)
      const before = shown.current
      node.style.left = `${x}px`
      node.style.top = `${y}px`
      node.hidden = false
      shown.current = { x, y }
      if (typeof node.animate !== 'function' || reducedMotion()) return
      // a tela anterior não tinha o acesso: ele aparece esmaecendo, junto com a tela
      if (!before) node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' })
      // o lugar mudou um pouco de uma tela para outra (o Aprender o põe 6 px abaixo): desliza até lá, sem saltar
      else if (Math.abs(before.x - x) > 0.5 || Math.abs(before.y - y) > 0.5)
        node.animate([{ transform: `translate(${before.x - x}px, ${before.y - y}px)` }, { transform: 'none' }], { duration: 200, easing: EASE_OUT_SOFT })
    }
    place()
    if (!current || typeof ResizeObserver === 'undefined') return
    // o layout acima do lugar mudou (largura, fonte, rotação): acompanha
    const observer = new ResizeObserver(place)
    observer.observe(document.documentElement)
    observer.observe(current)
    return () => observer.disconnect()
  }, [current])
  // a moldura cobre a largura da página e corta o que passar dela (`overflow-x: clip`): no meio de uma rotação, o acesso
  // ainda na posição da largura anterior nunca alarga a página (num celular, a área de layout cresceria para contê-lo e
  // não voltaria, e o teclado e a barra de baixo seriam medidos contra essa largura)
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-20 h-0 overflow-x-clip md:hidden">
      <div ref={box} hidden className="pointer-events-auto absolute">
        <SecondaryNav mobile />
      </div>
    </div>
  )
}

export function SidebarSecondaryNav() {
  return <SecondaryNav mobile={false} className="mt-auto pt-4" />
}
