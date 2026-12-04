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
let pending: { hint: PageHint; until: number; morph?: MorphSource; primary?: boolean } | null = null
// curto, mas com folga para a primeira visita a uma tela sob demanda, que chega pela rede num aparelho lento (a dica do
// cartão ainda confere o destino; as outras nascem no instante da navegação)
const HINT_TTL = 3000

export function hintNextPage(hint: PageHint, morph?: MorphSource, { ttl = HINT_TTL, primary }: { ttl?: number; primary?: boolean } = {}) {
  pending = { hint, until: Date.now() + ttl, morph, primary }
}

/** Quanto vale a dica de um botão principal: a navegação sai do próprio toque (ou logo depois de salvar algo). */
const PRIMARY_TTL = 1000

/**
 * Um botão principal foi tocado (ui.tsx, `Button`/`ButtonLink` primários). Todos levam adiante como o "Começar" do Hoje
 * (rodada 3, a referência): a tela sobe um pouco esmaecendo (`PAGE_EXIT_RISE`) e a próxima entra subindo (`rise`). O
 * "Começar" do Hoje continua com a saída própria (`exitThen`), que deixa a dica sem `primary`.
 */
export function notePrimaryPress() {
  if (!reducedMotion()) hintNextPage('rise', undefined, { ttl: PRIMARY_TTL, primary: true })
}

/** A dica pendente, sem consumi-la (a saída começa antes de a tela nova chegar; quem consome é a entrada). */
export function peekPageHint(): { hint: PageHint; morph?: MorphSource; primary?: boolean } | null {
  return pending && Date.now() <= pending.until ? pending : null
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
 * O palco sem receber toques enquanto se move (`data-page-moving`, index.css), com um prazo de segurança: a trava sai
 * quando quem a pôs a solta ou, no máximo, em `ms` — nunca depende de uma animação terminar ou ser cancelada. Uma trava
 * nova toma o lugar da anterior (soltar a antiga não tira a nova). Devolve a liberação, que pode rodar quantas vezes for
 * (no fim da animação, no cancelamento, na desmontagem).
 */
const touchLocks = new WeakMap<HTMLElement, symbol>()
export function lockTouches(element: HTMLElement, ms: number): () => void {
  const token = Symbol('trava')
  touchLocks.set(element, token)
  element.dataset.pageMoving = ''
  let released = false
  const release = () => {
    if (released) return
    released = true
    clearTimeout(timer)
    if (touchLocks.get(element) !== token) return
    touchLocks.delete(element)
    delete element.dataset.pageMoving
  }
  const timer = setTimeout(release, ms)
  return release
}

/** Folga do prazo da trava além da duração da animação (um quadro atrasado, um aparelho lento). */
export const LOCK_SLACK = 150

/**
 * A saída da tela atual, no instante da navegação (o caminho do "Começar" para todas): o roteador já mudou, mas a tela
 * nova ainda vai ser montada pelo React (o Treinar, com centenas de cartões, leva centenas de milissegundos num
 * celular). Em vez de a tela velha ficar parada esse tempo todo, ela sai já, para o lado oposto ao de onde a nova vai
 * entrar (ir adiante: sai pela esquerda; voltar: sai pela direita, como num app do sistema), curta, e fica parada no
 * fim (`fill`) até a tela nova chegar e a entrada tomar o lugar. Só opacidade e transform.
 * - `morph`: a tela só esmaece pela metade, sem deslizar: o cartão tocado continua no lugar de onde o fantasma parte;
 * - `rise`: nada (o Hoje já saiu sozinho, subindo); `first` e `none`: nada.
 *
 * `handoff` (as trocas de aba): a tela nova não toma o lugar antes deste ponto da saída, mesmo que fique pronta antes.
 * É a troca Hoje → Treinar, a referência (rodada 3): o Treinar leva ~100 ms para montar, a saída do Hoje chega a ~0,3 de
 * opacidade, e a entrada do Treinar (a partir de 0,35) continua dali — um cruzamento inteiro, sem salto. As outras abas
 * ficavam prontas em 20–50 ms, cortavam a saída ainda em ~0,9 e a entrada começava em 0,35: um piscar. Agora toda troca
 * de aba passa a vez no mesmo ponto (ou depois, se a tela nova demorar mais).
 */
export const PAGE_EXIT: Partial<Record<PageMotion, { keyframes: Keyframe[]; duration: number; handoff?: number }>> = {
  'tab-next': { keyframes: [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-8px)' }], duration: 120, handoff: 100 },
  'tab-prev': { keyframes: [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(8px)' }], duration: 120, handoff: 100 },
  tab: { keyframes: [{ opacity: 1 }, { opacity: 0 }], duration: 120, handoff: 100 },
  enter: { keyframes: [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-16px)' }], duration: 140 },
  back: { keyframes: [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(16px)' }], duration: 140 },
  morph: { keyframes: [{ opacity: 1 }, { opacity: 0.5 }], duration: 140 },
}

/**
 * A saída de um botão principal (`notePrimaryPress`): a mesma do "Começar" do Hoje (`EXIT_MOTION`, subindo 6 px e
 * esmaecendo em 140 ms), e a tela nova só toma o lugar no fim dela, como lá (onde a navegação só começa depois da
 * saída) — mas aqui a tela nova já vai sendo montada enquanto isso.
 */
export const PAGE_EXIT_RISE = {
  keyframes: [
    { opacity: 1, transform: 'none' },
    { opacity: 0, transform: 'translateY(-6px)' },
  ] as Keyframe[],
  duration: 140,
  handoff: 140,
}

/** Quanto a saída espera a tela nova antes de desistir e devolver a tela como estava (a navegação não chegou). */
export const PAGE_EXIT_GIVE_UP = 2500

/** A tela que está de fato na tela (a última que o palco montou): a origem de toda saída. */
let shownPage: { pathname: string; key: string; index: number } | null = null

/** O palco montou esta tela (AppShell): é dela que a próxima navegação sai. */
export function notePageShown(pathname: string, key: string, index: number) {
  shownPage = { pathname, key, index }
}

interface Leaving {
  animation: Animation
  release: () => void
  timer: ReturnType<typeof setTimeout>
  /** a tela que está saindo (a que está montada) */
  from: string
  /** a navegação a que esta saída pertence: a mais recente que saiu desta tela */
  key: string
  /** quando a saída começou e o ponto de passagem (ms depois), nas trocas de aba */
  startedAt: number
  handoff?: number
  /** quando a tela nova começou a renderizar (a primeira vez, `notePageRenderStart`) */
  renderStart?: number
  /** a espera em curso da tela nova, e quem a cumpre */
  gate: Promise<void> | null
  open: () => void
  /** a tela nova já pode tomar o lugar */
  opened: boolean
}
let leaving: Leaving | null = null

/**
 * O roteador começou uma navegação (App.tsx, antes de a tela nova renderizar). A saída parte da tela que está montada,
 * não da última rota publicada: um toque de ida e outro de volta antes de a tela nova chegar (Hoje → Treinar → Hoje)
 * não sai de novo da própria Hoje, e sim encerra a saída e devolve a Hoje inteira.
 */
export function pageNavigationStarted(
  location: { pathname: string; key: string },
  navigationType: string,
  context: Omit<PageMotionContext, 'hint' | 'forward'> & { index: number },
) {
  const shown = shownPage
  if (!shown) return
  // de volta à tela que está montada (ou a outra entrada dela): nada sai, e a saída em curso termina
  if (location.pathname === shown.pathname) return endPageExit()
  // a tela montada já está saindo (dois toques seguidos): a saída continua, agora pela navegação mais recente
  if (leaving && leaving.from === shown.pathname) {
    leaving.key = location.key
    return
  }
  beginPageExit(shown.pathname, location.pathname, navigationType, { ...context, forward: context.index > shown.index }, location.key)
}

/**
 * Começa a saída (ver `PAGE_EXIT`) da tela no `[data-page-leave]`, dentro do palco, vinculada à navegação `key`. A
 * entrada da tela nova (AppShell) a encerra com `endPageExit`.
 */
export function beginPageExit(from: string, to: string, navigationType: string, context: Omit<PageMotionContext, 'hint'>, key = '') {
  endPageExit()
  if (reducedMotion() || typeof document === 'undefined') return
  const element = document.querySelector<HTMLElement>('[data-page-leave]')
  const stage = document.querySelector<HTMLElement>('[data-page-stage]')
  if (!element || !stage || typeof element.animate !== 'function') return
  const hint = peekPageHint()
  const motion = pageMotion(from, to, navigationType, { ...context, hint: hint?.hint })
  // `rise` de um botão principal: a saída do "Começar"; a do próprio "Começar" do Hoje já aconteceu (`exitThen`)
  const exit = motion === 'rise' ? (hint?.primary ? PAGE_EXIT_RISE : undefined) : PAGE_EXIT[motion]
  if (!exit) return
  const animation = element.animate(exit.keyframes, { duration: exit.duration, easing: 'ease-in', fill: 'forwards', id: 'page-exit' })
  // a tela que sai não recebe toques (um segundo toque não navega de novo, como no "Começar")
  const release = lockTouches(stage, PAGE_EXIT_GIVE_UP + LOCK_SLACK)
  // a tela nova não chegou (a navegação foi recusada): a tela volta ao normal em vez de ficar invisível
  const timer = setTimeout(() => endPageExit(), PAGE_EXIT_GIVE_UP)
  const current: Leaving = { animation, release, timer, from, key, startedAt: performance.now(), handoff: exit.handoff, gate: null, open: () => {}, opened: exit.handoff === undefined }
  leaving = current
}

/** A tela nova da navegação `key` começou a renderizar (AppShell, antes da página): só a primeira vez conta. */
export function notePageRenderStart(key: string) {
  const current = leaving
  if (current && current.key === key && current.renderStart === undefined && !current.opened) current.renderStart = performance.now()
}

/**
 * A espera da tela nova pela saída da navegação `key` (AppShell, `ExitGate`, com `use`: dentro da transição do roteador,
 * o React mantém a tela atual até a promessa cumprir). Nada a esperar: `null`.
 *
 * Chamada quando a tela nova acabou de renderizar. Suspender faz o React renderizá-la de novo ao retomar, então a espera
 * desconta esse tempo: se a tela levou `r` ms para renderizar (desde `notePageRenderStart`; o roteamento e o carregamento
 * antes disso não se repetem), a passagem é marcada para `handoff − r` depois do início da saída (a nova renderização,
 * de duração parecida, termina perto do ponto de passagem). Uma tela que já demorou isso (o Treinar) não espera nada:
 * passa a vez assim que fica pronta, como na referência.
 */
export function pageExitGate(key: string): Promise<void> | null {
  const current = leaving
  if (!current || current.key !== key || current.opened) return null
  if (current.gate) return current.gate
  const now = performance.now()
  const render = now - (current.renderStart ?? current.startedAt)
  const wait = current.startedAt + (current.handoff ?? 0) - render - now
  if (wait <= 0) {
    current.opened = true
    return null
  }
  let resolve = () => {}
  const gate = new Promise<void>((done) => (resolve = done))
  current.gate = gate
  current.open = () => {
    if (current.opened) return
    current.opened = true
    current.gate = null
    // cumprida também para quem já a tem nas mãos: o `use` do React lê o estado e segue sem suspender de novo
    Object.assign(gate, { status: 'fulfilled', value: undefined })
    resolve()
  }
  setTimeout(current.open, wait)
  return gate
}

/**
 * Encerra a saída em curso (a tela nova chegou, a navegação voltou à tela montada, ou desistiu): a tela que sai volta ao
 * normal. Com `committed`, só se a tela montada agora é a da navegação da saída ou outra tela (o palco chama a cada
 * commit; um commit intermediário da mesma tela não encerra a saída de uma navegação mais nova).
 */
export function endPageExit(committed?: { pathname: string; key: string }) {
  if (!leaving) return
  if (committed && committed.key !== leaving.key && committed.pathname === leaving.from) return
  const { animation, release, timer } = leaving
  leaving.open()
  leaving = null
  clearTimeout(timer)
  animation.cancel()
  release()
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
