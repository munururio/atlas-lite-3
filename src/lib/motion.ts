/*
 * Movimento do app (PR5b; transições nativas no PR3 do APK): curto, discreto, só opacidade e transform, e nenhum para
 * quem pediu menos movimento. As animações em CSS já obedecem à regra global de `prefers-reduced-motion` (index.css); as que nascem em
 * JavaScript (Web Animations, rolagem suave) perguntam aqui.
 */

/** A pessoa pediu menos movimento ao sistema. */
export function reducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Rolagem suave só para quem não pediu menos movimento. */
export function scrollBehavior(): ScrollBehavior {
  return reducedMotion() ? 'auto' : 'smooth'
}

/** A curva de saída suave do app (a mesma de `--ease-out-soft`). */
export const EASE_OUT_SOFT = 'cubic-bezier(0.2, 0.7, 0.2, 1)'

/**
 * Como a tela nova entra, conforme a navegação (transições nativas, PR3 do APK). O eixo horizontal é o da navegação,
 * como num app do sistema: ir adiante traz a tela da direita, voltar traz a anterior da esquerda (o mesmo caminho, no
 * sentido contrário), e as abas vêm do lado em que estão na barra.
 * - `first`: a primeira tela do app: só um esmaecer curto;
 * - `tab-next` / `tab-prev`: troca de aba pela barra, para uma aba à direita ou à esquerda da atual: esmaecer curto com
 *   um deslize pequeno (16 px) do lado da aba;
 * - `tab`: troca para a aba de que a tela já faz parte (de uma habilidade para Aprender): só esmaecer;
 * - `enter`: abrir um detalhe (a questão, uma habilidade, um módulo): esmaecer e deslizar 32 px da direita;
 * - `back`: voltar (o Voltar do app, o do sistema, o gesto): a tela anterior volta da esquerda, mais curta;
 * - `rise`: entrar na aula pelo "Começar" do Hoje: segue a saída do Hoje (que sobe esmaecendo), subindo 8 px — o mesmo
 *   gesto da entrada escalonada do Hoje (`today-in`);
 * - `morph`: abrir a questão a partir do cartão dela: o cartão cresce até o cabeçalho da questão (`morphGhost`) e a tela
 *   só esmaece por baixo, sem deslizar (o movimento é o do cartão);
 * - `none`: sem transição (Hoje ⇄ Semana, que dividem o cabeçalho; a mesma tela).
 *
 * Só na horizontal (fora a `rise`, numa tela nova, rolada ao topo): nada que mude a altura medida pela devolução da
 * rolagem quando a lista volta (PR5a). Durante a entrada, o palco não recebe toques (`data-page-moving`, index.css),
 * como num app do sistema durante a transição: um toque começado nela não termina em outro alvo (8ª rodada).
 */
export type PageMotion = 'first' | 'tab' | 'tab-next' | 'tab-prev' | 'enter' | 'back' | 'rise' | 'morph' | 'none'

const slideX = (from: number, opacity: number): Keyframe[] => [
  { opacity, transform: `translateX(${from}px)` },
  { opacity: 1, transform: 'none' },
]

/**
 * A curva do cartão crescendo: começa mais devagar que a de saída suave, para o olho acompanhar o cartão saindo do lugar
 * (a de saída suave faz quase todo o trajeto no primeiro quinto do tempo).
 */
export const EASE_EMPHASIZED = 'cubic-bezier(0.2, 0, 0, 1)'

/** Cada transição: quadros-chave, duração e a curva do todo (por padrão, a de saída suave). */
export const PAGE_MOTION: Record<Exclude<PageMotion, 'none'>, { keyframes: Keyframe[]; duration: number; easing?: string }> = {
  first: { keyframes: [{ opacity: 0.5 }, { opacity: 1 }], duration: 140 },
  tab: { keyframes: [{ opacity: 0.35 }, { opacity: 1 }], duration: 160 },
  'tab-next': { keyframes: slideX(16, 0.35), duration: 180 },
  'tab-prev': { keyframes: slideX(-16, 0.35), duration: 180 },
  enter: { keyframes: slideX(32, 0), duration: 220 },
  back: { keyframes: slideX(-32, 0.4), duration: 200 },
  rise: {
    keyframes: [
      { opacity: 0, transform: 'translateY(8px)' },
      { opacity: 1, transform: 'none' },
    ],
    duration: 220,
  },
  // a tela por baixo do cartão só aparece depois que ele já saiu do lugar (a curva por trecho: o todo é linear)
  morph: { keyframes: [{ opacity: 0 }, { opacity: 0, offset: 0.3, easing: EASE_OUT_SOFT }, { opacity: 1 }], duration: 250, easing: 'linear' },
}

/** Hoje e Semana são a mesma tela para o movimento: dividem o cabeçalho, que não pisca na alternância. */
const samePage = (pathname: string) => {
  const path = pathname.toLowerCase().replace(/\/+$/, '') || '/'
  return path === '/semana' ? '/' : path
}

/**
 * O que a tela que sai pede para a próxima entrada, quando o tipo da navegação não basta para saber: voltar por um
 * `replace` (o Voltar sem tela anterior no histórico), entrar na aula pela saída do Hoje, abrir a questão pelo cartão.
 */
export type PageHint = 'back' | 'rise' | 'morph'

export interface PageMotionContext {
  /** as raízes das abas, na ordem da barra */
  tabRoots: readonly string[]
  /** a aba a que uma tela pertence (lib/nav `tabOf`), ou nada para as telas de detalhe compartilhadas */
  tabOf: (pathname: string) => string | undefined
  /** num `POP`, se ele foi para a frente no histórico (o Avançar do navegador) e não para trás */
  forward?: boolean
  hint?: PageHint
}

/** A transição de uma tela para outra (ver `PageMotion`). `from` nulo: a primeira tela do app. */
export function pageMotion(from: string | null, to: string, navigationType: string, { tabRoots, tabOf, forward = false, hint }: PageMotionContext): PageMotion {
  if (from === null) return 'first'
  if (samePage(from) === samePage(to)) return 'none'
  if (navigationType === 'POP' && !forward) return 'back'
  if (hint === 'back') return 'back'
  const target = tabRoots.indexOf(samePage(to))
  if (target < 0) return hint === 'rise' || hint === 'morph' ? hint : 'enter'
  const origin = tabRoots.indexOf(tabOf(from) ?? '')
  if (origin < 0 || origin === target) return 'tab'
  return target > origin ? 'tab-next' : 'tab-prev'
}

/**
 * A dica para a próxima entrada: vale para a primeira navegação que vier, uma vez, e por pouco tempo (uma dica que
 * nenhuma navegação consumiu não sobra para uma navegação qualquer depois).
 */
let pending: { hint: PageHint; until: number; morph?: MorphSource } | null = null
// curto, mas com folga para a primeira visita a uma tela sob demanda, que chega pela rede num aparelho lento (a dica do
// cartão ainda confere o destino; as outras nascem no instante da navegação)
const HINT_TTL = 3000

export function hintNextPage(hint: PageHint, morph?: MorphSource) {
  pending = { hint, until: Date.now() + HINT_TTL, morph }
}

/** A dica para esta navegação (e a consome). */
export function takePageHint(): { hint: PageHint; morph?: MorphSource } | null {
  const taken = pending && Date.now() <= pending.until ? pending : null
  pending = null
  return taken
}

/** O cartão de onde a questão abre: onde ele estava na tela, e o fundo e o raio dele, para o fantasma começar igual. */
export interface MorphSource {
  /** para onde o cartão leva (o caminho do link, sem a busca): a dica só vale chegando lá */
  path: string
  rect: { x: number; y: number; width: number; height: number }
  background: string
  radius: string
}

/** O caminho de um destino, comparável ao `pathname` do roteador: sem `#`, sem busca, decodificado, minúsculo. */
export function comparablePath(href: string): string {
  const path = href.replace(/^#/, '').split(/[?#]/)[0]
  let decoded = path
  try {
    decoded = decodeURIComponent(path)
  } catch {
    // um caminho malformado fica como veio
  }
  return decoded.toLowerCase().replace(/\/+$/, '') || '/'
}

/**
 * Anota o cartão `[data-morph-source]` de um toque num link dentro dele, para a questão abrir crescendo dele. Um
 * ouvinte só, no documento (na captura, antes de o link navegar): nada por cartão, numa lista de centenas.
 */
export function noteMorphSource(event: MouseEvent) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  const target = event.target instanceof Element ? event.target : null
  const link = target?.closest<HTMLAnchorElement>('a[href]')
  const source = link?.closest<HTMLElement>('[data-morph-source]')
  if (!link || !source || reducedMotion()) return
  // leituras com o layout limpo (a página parada, esperando o toque): nada de layout forçado
  const rect = source.getBoundingClientRect()
  const style = getComputedStyle(source)
  hintNextPage('morph', {
    path: comparablePath(link.getAttribute('href') ?? ''),
    rect: { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
    background: style.backgroundColor,
    radius: style.borderRadius,
  })
}

export const MORPH_DURATION = 250

/**
 * O cartão crescendo até `target` (o cabeçalho da questão): um fantasma com o fundo e o raio do cartão, fixo sobre a
 * tela, vai do lugar do cartão ao do cabeçalho só com transform (translate + scale, a partir do canto) e some no fim,
 * enquanto a tela esmaece por baixo. Um elemento só, criado e removido aqui; uma leitura do alvo (depois da rolagem do
 * roteador, no mesmo quadro) e nenhuma escrita de layout. Devolve a animação, para quem chama cancelá-la.
 */
export function morphGhost(source: MorphSource, target: HTMLElement): Animation | null {
  const to = target.getBoundingClientRect()
  if (to.width < 1 || to.height < 1 || source.rect.width < 1 || source.rect.height < 1) return null
  const ghost = document.createElement('div')
  ghost.setAttribute('aria-hidden', 'true')
  ghost.dataset.morphGhost = ''
  Object.assign(ghost.style, {
    position: 'fixed',
    left: '0px',
    top: '0px',
    width: `${to.width}px`,
    height: `${to.height}px`,
    background: source.background,
    borderRadius: source.radius,
    transformOrigin: '0 0',
    pointerEvents: 'none',
    zIndex: '25',
    willChange: 'transform, opacity',
  } satisfies Partial<CSSStyleDeclaration>)
  document.body.append(ghost)
  const { x, y, width, height } = source.rect
  // a curva por trecho (o todo é linear): o deslocamento inteiro com a curva enfática; a opacidade fica cheia até o
  // cartão quase chegar e só então some, acelerando, revelando o cabeçalho de verdade no mesmo lugar
  const animation = ghost.animate(
    [
      { opacity: 1, transform: `translate(${x}px, ${y}px) scale(${width / to.width}, ${height / to.height})`, offset: 0, easing: EASE_EMPHASIZED },
      { opacity: 1, offset: 0.6, easing: 'ease-in' },
      { opacity: 0, transform: `translate(${to.left}px, ${to.top}px) scale(1, 1)`, offset: 1 },
    ],
    { duration: MORPH_DURATION, easing: 'linear', fill: 'forwards' },
  )
  const remove = () => ghost.remove()
  animation.finished.then(remove, remove)
  return animation
}

/**
 * A saída de Hoje para dentro da aula (o "Começar"): a tela segue o caminho da entrada escalonada (que sobe 8 px
 * esmaecendo) — sobe mais um pouco e esmaece, curta. A aula entra pelo palco continuando o mesmo gesto: subindo 8 px
 * enquanto aparece (`rise`), a mesma subida da entrada do Hoje. Fica parada no fim (`fill`) até a tela nova substituí-la,
 * para não piscar de volta enquanto a aula chega.
 */
export const EXIT_MOTION = {
  keyframes: [
    { opacity: 1, transform: 'none' },
    { opacity: 0, transform: 'translateY(-6px)' },
  ] as Keyframe[],
  duration: 140,
}

/** Quanto a saída espera a tela nova antes de desistir e devolver a tela como estava (a navegação não aconteceu). */
const EXIT_GIVE_UP = 1500

/**
 * Toca a saída em `element` e, terminada, chama `go` (a navegação). Sem elemento, sem Web Animations ou com menos
 * movimento, navega na hora. Devolve um cancelamento, para a tela que sai limpar o que deixou agendado.
 */
export function exitThen(element: HTMLElement | null, go: () => void): () => void {
  if (!element || typeof element.animate !== 'function' || reducedMotion()) {
    go()
    return () => {}
  }
  const animation = element.animate(EXIT_MOTION.keyframes, { duration: EXIT_MOTION.duration, easing: 'ease-in', fill: 'forwards' })
  let giveUp: ReturnType<typeof setTimeout> | undefined
  let cancelled = false
  animation.finished.then(
    () => {
      if (cancelled) return
      // a aula entra continuando a subida (`rise`), e não como um detalhe qualquer
      hintNextPage('rise')
      go()
      // a tela continua aqui (a navegação foi recusada ou não mudou de tela): volta ao normal em vez de ficar invisível
      giveUp = setTimeout(() => animation.cancel(), EXIT_GIVE_UP)
    },
    () => undefined,
  )
  return () => {
    cancelled = true
    clearTimeout(giveUp)
  }
}
