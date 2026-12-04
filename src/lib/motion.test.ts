import { afterEach, describe, expect, it, vi } from 'vitest'
import { comparablePath, exitThen, hintNextPage, lockTouches, MORPH_DURATION, PAGE_EXIT, PAGE_MOTION, pageMotion, peekPageHint, takePageHint, type PageMotionContext } from './motion'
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
