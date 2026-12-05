import { afterEach, describe, expect, it, vi } from 'vitest'
import { comparablePath, endPageExit, EXIT_MOTION, exitThen, hintNextPage, lockTouches, MORPH_DURATION, notePageShown, notePrimaryPress, PAGE_EXIT, PAGE_EXIT_RISE, PAGE_MOTION, pageExitGate, pageMotion, pageNavigationStarted, peekPageHint, takePageHint, type PageMotionContext } from './motion'
import { markAppBack, settleAppBack, takeAppBack, TAB_PATHS, tabOf } from './nav'

// PR5b: qual transição cada navegação ganha, e que todas são curtas e só de opacidade/transform. PR3 do APK (transições
// nativas): o eixo horizontal é o da navegação — adiante da direita, voltar da esquerda, abas do lado em que estão
const TABS = TAB_PATHS.map((tab) => tab.to)
const ctx = (extra: Partial<PageMotionContext> = {}): PageMotionContext => ({ tabRoots: TABS, tabOf, ...extra })

/** O deslocamento de um quadro-chave: [x, y] em px (sem transform, [0, 0]). */
function offsetOf(frame: Keyframe): [number, number] {
  const transform = String(frame.transform ?? 'none')
  if (transform === 'none') return [0, 0]
  const x = /translateX\((-?[\d.]+)px\)/.exec(transform)
  const y = /translateY\((-?[\d.]+)px\)/.exec(transform)
  expect(transform.replace(/translate[XY]\(-?[\d.]+px\)/g, '').trim(), `só translateX/translateY em "${transform}"`).toBe('')
  return [x ? Number(x[1]) : 0, y ? Number(y[1]) : 0]
}

describe('pageMotion', () => {
  it('trocar de aba pela barra: desliza do lado em que a aba está; para a aba da própria tela, só esmaece', () => {
    // substituição declarada (PR3 do APK): 'tab' (só esmaecer) vira 'tab-next' / 'tab-prev' conforme o lado da aba
    expect(pageMotion('/', '/treinar', 'PUSH', ctx())).toBe('tab-next')
    expect(pageMotion('/treinar', '/evolucao', 'PUSH', ctx())).toBe('tab-next')
    expect(pageMotion('/aprender', '/', 'REPLACE', ctx())).toBe('tab-prev')
    expect(pageMotion('/evolucao', '/treinar', 'PUSH', ctx())).toBe('tab-prev')
    // a Semana pertence ao Hoje; a habilidade, ao Aprender
    expect(pageMotion('/semana', '/aprender', 'PUSH', ctx())).toBe('tab-next')
    expect(pageMotion('/habilidade/cnt.pfc', '/treinar', 'PUSH', ctx())).toBe('tab-prev')
    // sem aba de origem (a questão, a aula) ou para a aba de que a tela já faz parte: só esmaecer
    expect(pageMotion('/treinar/x', '/aprender', 'PUSH', ctx())).toBe('tab')
    expect(pageMotion('/habilidade/cnt.pfc', '/aprender', 'PUSH', ctx())).toBe('tab')
  })

  it('abrir um detalhe (questão, habilidade, módulo, biblioteca) entra da direita; trocar de questão também', () => {
    expect(pageMotion('/treinar', '/treinar/exemplo-1', 'PUSH', ctx())).toBe('enter')
    expect(pageMotion('/aprender', '/habilidade/cnt.pfc', 'PUSH', ctx())).toBe('enter')
    expect(pageMotion('/aprender', '/aprender/biblioteca', 'PUSH', ctx())).toBe('enter')
    expect(pageMotion('/treinar/a', '/treinar/b', 'REPLACE', ctx())).toBe('enter')
  })

  it('voltar (o Voltar do app, o do sistema, o gesto) volta da esquerda; a primeira tela do app só esmaece', () => {
    expect(pageMotion('/treinar/exemplo-1', '/treinar', 'POP', ctx())).toBe('back')
    expect(pageMotion('/evolucao', '/', 'POP', ctx())).toBe('back')
    // substituição declarada (PR3 do APK): a primeira tela deixa de usar 'back' (que agora desliza) e ganha 'first'
    expect(pageMotion(null, '/', 'POP', ctx())).toBe('first')
  })

  it('o Avançar do navegador (um POP para a frente) entra como ida, não como volta', () => {
    expect(pageMotion('/treinar', '/treinar/exemplo-1', 'POP', ctx({ forward: true }))).toBe('enter')
    expect(pageMotion('/', '/treinar', 'POP', ctx({ forward: true }))).toBe('tab-next')
  })

  it('as dicas da tela que sai: voltar sem histórico, a aula pelo Hoje, a questão pelo cartão', () => {
    // o Voltar sem tela anterior troca a tela no lugar (REPLACE), e ainda assim volta da esquerda
    expect(pageMotion('/treinar/exemplo-1', '/treinar', 'REPLACE', ctx({ hint: 'back' }))).toBe('back')
    expect(pageMotion('/', '/estudar/x', 'PUSH', ctx({ hint: 'rise' }))).toBe('rise')
    expect(pageMotion('/treinar', '/treinar/exemplo-1', 'PUSH', ctx({ hint: 'morph' }))).toBe('morph')
    // dicas de entrada não valem para uma aba nem para um retorno
    expect(pageMotion('/', '/treinar', 'PUSH', ctx({ hint: 'rise' }))).toBe('tab-next')
    expect(pageMotion('/treinar/exemplo-1', '/treinar', 'POP', ctx({ hint: 'morph' }))).toBe('back')
    // nem para a mesma tela
    expect(pageMotion('/', '/semana', 'PUSH', ctx({ hint: 'back' }))).toBe('none')
  })

  it('Hoje ⇄ Semana e a mesma tela (filtros na URL, maiúsculas, barra final) não animam', () => {
    expect(pageMotion('/', '/semana', 'PUSH', ctx())).toBe('none')
    expect(pageMotion('/semana', '/', 'POP', ctx())).toBe('none')
    expect(pageMotion('/treinar', '/treinar', 'REPLACE', ctx())).toBe('none')
    expect(pageMotion('/Treinar/', '/treinar', 'PUSH', ctx())).toBe('none')
  })

  it('as transições: curtas (≤ 250 ms), só de opacidade e transform, e terminando no lugar', () => {
    for (const { keyframes, duration } of Object.values(PAGE_MOTION)) {
      expect(duration).toBeLessThanOrEqual(250)
      // (a curva por trecho, `easing`, não anima nada: só diz como o trecho anda)
      for (const frame of keyframes) for (const key of Object.keys(frame)) expect(['opacity', 'transform', 'offset', 'easing']).toContain(key)
      expect(keyframes.at(-1)).toEqual({ opacity: 1, ...(keyframes.some((f) => 'transform' in f) ? { transform: 'none' } : {}) })
      expect(keyframes[0].opacity, 'começa esmaecida').toBeLessThan(1)
    }
    // o cartão crescendo até a questão cabe no mesmo teto
    expect(MORPH_DURATION).toBeLessThanOrEqual(250)
  })

  it('o eixo da navegação: abas, detalhes e voltar só na horizontal, em sentidos opostos', () => {
    const start = (motion: keyof typeof PAGE_MOTION) => offsetOf(PAGE_MOTION[motion].keyframes[0])
    // substituição declarada (PR3 do APK): "voltar, trocar de aba e abrir um detalhe não deslocam nada" vira "só
    // deslocam na horizontal" — a devolução da rolagem (PR5a) mede alturas, que um deslize lateral não muda; e o palco
    // não recebe toques enquanto desliza (data-page-moving), o que mantém a garantia da 8ª rodada (e2e)
    for (const motion of ['tab-next', 'tab-prev', 'enter', 'back'] as const) expect(start(motion)[1], motion).toBe(0)
    expect(start('enter')[0], 'ir adiante: da direita').toBeGreaterThan(0)
    expect(start('back')[0], 'voltar: da esquerda, o mesmo caminho ao contrário').toBe(-start('enter')[0])
    expect(start('tab-next')[0]).toBeGreaterThan(0)
    expect(start('tab-prev')[0]).toBe(-start('tab-next')[0])
    // deslizes pequenos: as abas menos que um detalhe
    expect(Math.abs(start('tab-next')[0])).toBeLessThan(start('enter')[0])
    expect(start('enter')[0]).toBeLessThanOrEqual(40)
    // a primeira tela, a aba da própria tela e a questão que cresce do cartão: só esmaecer
    for (const motion of ['first', 'tab', 'morph'] as const) expect(PAGE_MOTION[motion].keyframes.every((f) => !('transform' in f)), motion).toBe(true)
    // a aula pelo Hoje: sobe (como a entrada do Hoje, `today-in`), na direção da saída do Hoje
    expect(start('rise')).toEqual([0, 8])
  })
})

describe('dica para a próxima entrada', () => {
  afterEach(() => vi.useRealTimers())

  it('vale para a próxima navegação, uma vez, por pouco tempo', () => {
    vi.useFakeTimers()
    expect(takePageHint()).toBeNull()
    hintNextPage('back')
    expect(takePageHint()?.hint).toBe('back')
    expect(takePageHint(), 'consumida').toBeNull()
    hintNextPage('rise')
    vi.advanceTimersByTime(3001)
    expect(takePageHint(), 'expirada').toBeNull()
  })

  it('a saída do Hoje (exitThen) navega depois da animação e pede a entrada que sobe', async () => {
    let finish = () => {}
    const finished = new Promise<void>((resolve) => (finish = resolve))
    const animate = vi.fn(() => ({ finished, cancel: vi.fn() }))
    const element = { animate } as unknown as HTMLElement
    const go = vi.fn()
    exitThen(element, go)
    expect(animate).toHaveBeenCalledTimes(1)
    expect(go, 'só depois da saída').not.toHaveBeenCalled()
    finish()
    await finished
    await Promise.resolve()
    expect(go).toHaveBeenCalledTimes(1)
    expect(takePageHint()?.hint).toBe('rise')
  })

  it('o destino do cartão, comparável ao caminho do roteador', () => {
    expect(comparablePath('#/treinar/p-5?de=habilidade&habilidade=cnt.pfc')).toBe('/treinar/p-5')
    expect(comparablePath('/Treinar/a%20b/')).toBe('/treinar/a b')
    expect(comparablePath('#/')).toBe('/')
    expect(comparablePath('/treinar/%E0%A4%A')).toBe('/treinar/%e0%a4%a')
  })
})

describe('Voltar pedido pelo app', () => {
  afterEach(() => vi.useRealTimers())

  it('a marca vale para o próximo retorno, uma vez, por pouco tempo', () => {
    vi.useFakeTimers()
    expect(takeAppBack()).toBe(false)
    markAppBack('k1')
    expect(takeAppBack()).toBe(true)
    expect(takeAppBack(), 'consumida').toBe(false)
    markAppBack('k1')
    vi.advanceTimersByTime(1500)
    expect(takeAppBack(), 'expirada').toBe(false)
  })

  it('achado 2: a marca não sobrevive a uma navegação que nenhum painel consumiu', () => {
    markAppBack('questao')
    // o roteador avisa outras mudanças ainda na mesma entrada: a marca continua
    settleAppBack('questao')
    expect(takeAppBack()).toBe(true)
    markAppBack('questao')
    // o retorno chegou à lista sem painel aberto: ninguém consumiu, e a marca sai
    settleAppBack('lista')
    expect(takeAppBack(), 'um Voltar do sistema logo depois, com um painel aberto, não é confundido').toBe(false)
  })
})

describe('saída da tela no instante da navegação (rodada 2)', () => {
  it('sai para o lado oposto ao de onde a nova entra, curta, só opacidade e transform', () => {
    const dx = (frame: Keyframe) => Number(/translateX\((-?\d+)px\)/.exec(String(frame.transform ?? ''))?.[1] ?? 0)
    for (const [motion, exit] of Object.entries(PAGE_EXIT)) {
      expect(exit!.duration, motion).toBeLessThanOrEqual(150)
      for (const frame of exit!.keyframes) for (const key of Object.keys(frame)) expect(['opacity', 'transform']).toContain(key)
      expect(exit!.keyframes[0]).toMatchObject({ opacity: 1 })
      const entry = PAGE_MOTION[motion as keyof typeof PAGE_MOTION]
      const enterFrom = Number(/translateX\((-?\d+)px\)/.exec(String(entry.keyframes[0].transform ?? ''))?.[1] ?? 0)
      const exitTo = dx(exit!.keyframes.at(-1)!)
      if (enterFrom) expect(Math.sign(exitTo), `${motion}: sai para o lado oposto`).toBe(-Math.sign(enterFrom))
      else expect(exitTo, `${motion}: sem deslize`).toBe(0)
    }
    // ir adiante sai pela esquerda; voltar, pela direita
    expect(dx(PAGE_EXIT.enter!.keyframes[1])).toBeLessThan(0)
    expect(dx(PAGE_EXIT.back!.keyframes[1])).toBeGreaterThan(0)
    // a questão pelo cartão: só esmaece pela metade (o cartão continua à vista para o fantasma partir dele)
    expect(PAGE_EXIT.morph!.keyframes.at(-1)).toEqual({ opacity: 0.5 })
    // a aula pelo "Começar" (o Hoje já saiu), a primeira tela e a mesma tela: sem saída
    expect(PAGE_EXIT.rise).toBeUndefined()
    expect(PAGE_EXIT.first).toBeUndefined()
    expect(PAGE_EXIT.none).toBeUndefined()
  })

  it('a dica pode ser lida pela saída sem ser consumida (quem consome é a entrada)', () => {
    hintNextPage('back')
    expect(peekPageHint()?.hint).toBe('back')
    expect(peekPageHint()?.hint).toBe('back')
    expect(takePageHint()?.hint).toBe('back')
    expect(peekPageHint()).toBeNull()
  })
})

describe('trava de toque do palco (achado B do Codex)', () => {
  afterEach(() => vi.useRealTimers())
  const element = () => ({ dataset: {} as Record<string, string> }) as unknown as HTMLElement

  it('sai no prazo mesmo sem ninguém soltar (uma animação que nunca termina)', () => {
    vi.useFakeTimers()
    const stage = element()
    lockTouches(stage, 370)
    expect('pageMoving' in stage.dataset).toBe(true)
    vi.advanceTimersByTime(369)
    expect('pageMoving' in stage.dataset).toBe(true)
    vi.advanceTimersByTime(1)
    expect('pageMoving' in stage.dataset, 'o prazo soltou').toBe(false)
  })

  it('soltar pode rodar quantas vezes for (fim, cancelamento, desmontagem) e não tira a trava de outra transição', () => {
    vi.useFakeTimers()
    const stage = element()
    const first = lockTouches(stage, 1000)
    first()
    first()
    expect('pageMoving' in stage.dataset).toBe(false)
    const older = lockTouches(stage, 1000)
    const newer = lockTouches(stage, 1000)
    older()
    expect('pageMoving' in stage.dataset, 'a trava nova continua').toBe(true)
    newer()
    expect('pageMoving' in stage.dataset).toBe(false)
    // o prazo de uma trava antiga (não solta) também não tira a nova
    lockTouches(stage, 300)
    const latest = lockTouches(stage, 1000)
    vi.advanceTimersByTime(600)
    expect('pageMoving' in stage.dataset, 'passou o prazo da antiga; a nova continua').toBe(true)
    latest()
    expect('pageMoving' in stage.dataset).toBe(false)
    vi.advanceTimersByTime(5000)
    expect('pageMoving' in stage.dataset).toBe(false)
  })
})

describe('rodada 3: a saída pertence à tela montada e à navegação que a começou (bloqueante do Codex r2)', () => {
  afterEach(() => {
    endPageExit()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  /** um palco de mentira: o elemento que sai, com as animações que recebeu */
  function stage() {
    const animations: { keyframes: Keyframe[]; options: KeyframeAnimationOptions; cancel: ReturnType<typeof vi.fn> }[] = []
    const leave = {
      animate: vi.fn((keyframes: Keyframe[], options: KeyframeAnimationOptions) => {
        const animation = { keyframes, options, cancel: vi.fn() }
        animations.push(animation)
        return animation
      }),
    }
    const box = { dataset: {} as DOMStringMap }
    vi.stubGlobal('document', { querySelector: (selector: string) => (selector === '[data-page-leave]' ? leave : selector === '[data-page-stage]' ? box : null) })
    return { animations, box }
  }
  const nav = (index: number) => ({ tabRoots: TABS, tabOf, index })

  it('Hoje → Treinar → Hoje antes de o Treinar montar: a saída termina e a Hoje fica inteira (sem sair de novo dela mesma)', () => {
    vi.useFakeTimers()
    const { animations, box } = stage()
    notePageShown('/', 'k0', 0)
    pageNavigationStarted({ pathname: '/treinar', key: 'k1' }, 'PUSH', nav(1))
    expect(animations).toHaveLength(1)
    expect(box.dataset.pageMoving, 'a Hoje saindo não recebe toques').toBe('')
    // o segundo toque, de volta à tela montada (o roteador publicou /treinar, mas a tela é a Hoje)
    pageNavigationStarted({ pathname: '/', key: 'k2' }, 'PUSH', nav(2))
    expect(animations[0].cancel, 'a saída é desfeita').toHaveBeenCalled()
    expect(animations, 'nenhuma saída nova da própria Hoje').toHaveLength(1)
    expect(box.dataset.pageMoving, 'e a Hoje volta a receber toques').toBeUndefined()
  })

  it('dois toques seguidos para fora: uma saída só, agora da navegação mais recente; um commit da navegação velha não a encerra', () => {
    const { animations } = stage()
    notePageShown('/', 'k0', 0)
    pageNavigationStarted({ pathname: '/treinar', key: 'k1' }, 'PUSH', nav(1))
    pageNavigationStarted({ pathname: '/aprender', key: 'k2' }, 'PUSH', nav(2))
    expect(animations).toHaveLength(1)
    // o palco recomita a Hoje (a mesma tela) com a entrada antiga: a saída continua
    endPageExit({ pathname: '/', key: 'k0' })
    expect(animations[0].cancel).not.toHaveBeenCalled()
    // a tela nova chegou
    endPageExit({ pathname: '/aprender', key: 'k2' })
    expect(animations[0].cancel).toHaveBeenCalled()
  })

  it('a espera da tela nova é só da navegação da saída, e acaba no ponto de passagem', async () => {
    vi.useFakeTimers()
    stage()
    notePageShown('/', 'k0', 0)
    pageNavigationStarted({ pathname: '/treinar', key: 'k1' }, 'PUSH', nav(1))
    expect(pageExitGate('outra'), 'outra navegação não espera').toBeNull()
    const gate = pageExitGate('k1')
    expect(gate).not.toBeNull()
    expect(pageExitGate('k1'), 'a mesma espera').toBe(gate)
    vi.advanceTimersByTime(PAGE_EXIT['tab-next']!.handoff!)
    await expect(gate).resolves.toBeUndefined()
    expect((gate as Promise<void> & { status?: string }).status, 'cumprida também para o use() do React').toBe('fulfilled')
    expect(pageExitGate('k1'), 'cumprida: nada mais a esperar').toBeNull()
  })
})

describe('rodada 3: toda troca de aba como Hoje → Treinar; todo botão principal como o "Começar" do Hoje', () => {
  afterEach(() => vi.useRealTimers())

  it('item 2: as trocas de aba passam a vez no mesmo ponto da saída (perto do fim); as outras saídas, quando a tela chega', () => {
    for (const motion of ['tab-next', 'tab-prev', 'tab'] as const) {
      const exit = PAGE_EXIT[motion]!
      expect(exit.handoff, motion).toBe(100)
      expect(exit.handoff! / exit.duration, `${motion}: a saída já quase no fim (~0,3 de opacidade com ease-in)`).toBeGreaterThanOrEqual(0.8)
      expect(exit.handoff!).toBeLessThanOrEqual(exit.duration)
    }
    for (const motion of ['enter', 'back', 'morph'] as const) expect(PAGE_EXIT[motion]!.handoff, motion).toBeUndefined()
  })

  it('item 6: a saída de um botão principal é a do "Começar" do Hoje, e a tela nova só entra no fim dela', () => {
    expect(PAGE_EXIT_RISE.keyframes).toEqual(EXIT_MOTION.keyframes)
    expect(PAGE_EXIT_RISE.duration).toBe(EXIT_MOTION.duration)
    expect(PAGE_EXIT_RISE.handoff).toBe(EXIT_MOTION.duration)
    // e a entrada que vem depois é a mesma subida
    expect(pageMotion('/aprender', '/ponto-de-partida', 'PUSH', ctx({ hint: 'rise' }))).toBe('rise')
  })

  it('item 6: tocar num botão principal deixa a dica da subida, marcada como de botão principal, por pouco tempo', () => {
    vi.useFakeTimers()
    takePageHint()
    notePrimaryPress()
    expect(peekPageHint()).toMatchObject({ hint: 'rise', primary: true })
    vi.advanceTimersByTime(1001)
    expect(peekPageHint(), 'um toque que não navegou não sobra para depois').toBeNull()
    // o "Começar" do Hoje (exitThen) deixa a dica sem a marca: a saída dele já aconteceu
    hintNextPage('rise')
    expect(peekPageHint()?.primary).toBeUndefined()
    takePageHint()
  })
})

