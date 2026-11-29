import { describe, expect, it } from 'vitest'
import { restoreListScroll, type RestoreEnv } from './listRestore'

// PR5a (achado 5): a devolução da rolagem do Treinar não disputa com o roteador, com o foco nem com o StrictMode
function fakePage({ height = 5000, viewport = 800 } = {}) {
  let y = 0
  let anchoring = ''
  const frames = new Map<number, () => void>()
  const listeners = new Map<string, Set<() => void>>()
  let next = 0
  const env: RestoreEnv = {
    scrollY: () => y,
    scrollTo: (to) => void (y = Math.max(0, Math.min(to, height - viewport))),
    scrollHeight: () => height,
    frame: (callback) => (frames.set(++next, callback), next),
    cancelFrame: (handle) => void frames.delete(handle),
    listen: (type, callback) => void (listeners.get(type) ?? listeners.set(type, new Set()).get(type)!).add(callback),
    unlisten: (type, callback) => void listeners.get(type)?.delete(callback),
    setAnchoring: (value) => {
      const previous = anchoring
      anchoring = value
      return previous
    },
  }
  /** o primeiro passo fica na mão do teste: `true` = logo depois da rolagem do roteador */
  let first: ((afterRouter: boolean) => void) | undefined
  const schedule = (step: (afterRouter: boolean) => void) => {
    first = step
    return () => void (first = undefined)
  }
  return {
    env,
    schedule,
    get y() { return y },
    set y(value: number) { y = value },
    get anchoring() { return anchoring },
    runFirst: (afterRouter: boolean) => first?.(afterRouter),
    hasFirst: () => !!first,
    /** um quadro: roda os passos pendidos */
    tick() {
      const pendingFrames = [...frames.values()]
      frames.clear()
      for (const callback of pendingFrames) callback()
    },
    frames: () => frames.size,
    fire: (type: string) => listeners.get(type)?.forEach((callback) => callback()),
    listening: () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0),
  }
}

describe('devolução da rolagem da lista', () => {
  it('logo depois do roteador: rola até o alvo, mantém a ancoragem desligada enquanto roda e termina quando assenta', () => {
    const page = fakePage()
    let done = 0
    restoreListScroll({ target: () => 1200, onDone: () => done++, env: page.env, schedule: page.schedule })
    page.y = 1180 // o roteador devolveu a posição salva
    page.runFirst(true)
    expect(page.y).toBe(1200)
    expect(page.anchoring).toBe('none')
    for (let i = 0; i < 10; i++) page.tick()
    expect(done).toBe(1)
    expect(page.anchoring, 'a ancoragem volta ao que era').toBe('')
    expect(page.frames()).toBe(0)
    expect(page.listening()).toBe(0)
  })

  it('o foco (ou um script) que rola antes do primeiro passo, fora da rolagem do roteador, encerra sem puxar a lista', () => {
    const page = fakePage()
    page.y = 900
    let done = 0
    restoreListScroll({ target: () => 1200, onDone: () => done++, env: page.env, schedule: page.schedule })
    page.y = 0 // o foco levou a página ao topo
    page.runFirst(false)
    expect(page.y, 'a rolagem fica com o foco').toBe(0)
    expect(done).toBe(1)
    expect(page.anchoring, 'nem chegou a desligar a ancoragem').toBe('')
  })

  it('depois do primeiro passo, outra rolagem também encerra; um toque, a roda ou uma tecla idem', () => {
    const page = fakePage()
    let done = 0
    restoreListScroll({ target: () => 1200, onDone: () => done++, env: page.env, schedule: page.schedule })
    page.runFirst(true)
    page.y = 40
    page.tick()
    expect(page.y).toBe(40)
    expect(done).toBe(1)

    const other = fakePage()
    let otherDone = 0
    restoreListScroll({ target: () => 1200, onDone: () => otherDone++, env: other.env, schedule: other.schedule })
    other.fire('touchstart')
    expect(otherDone, 'um toque antes do primeiro passo').toBe(1)
    other.runFirst(true)
    expect(other.y, 'o passo cancelado não roda').toBe(0)
  })

  it('StrictMode: cancelar (a limpeza do efeito) não encerra; a montagem seguinte recomeça e faz o primeiro passo', () => {
    const page = fakePage()
    let done = 0
    const memory = { y: 1500 }
    let restore: typeof memory | undefined = memory
    const effect = () => {
      const current = restore
      if (!current) return () => {}
      return restoreListScroll({ target: () => current.y, onDone: () => { done++; restore = undefined }, env: page.env, schedule: page.schedule })
    }
    // 1ª montagem, limpeza e 2ª montagem, como o StrictMode faz em desenvolvimento, antes do primeiro passo
    const cleanup = effect()
    cleanup()
    expect(done, 'cancelar não é terminar').toBe(0)
    expect(restore, 'a memória continua').toBe(memory)
    expect(page.anchoring).toBe('')
    effect()
    page.runFirst(true)
    expect(page.y, 'o primeiro passo da 2ª montagem roda').toBe(1500)
    for (let i = 0; i < 10; i++) page.tick()
    expect(done).toBe(1)
    expect(restore).toBeUndefined()
  })

  it('a página ainda curta: fica no limite e segue até a lista crescer', () => {
    const page = fakePage({ height: 1000 })
    let done = 0
    restoreListScroll({ target: () => 1200, onDone: () => done++, env: page.env, schedule: page.schedule })
    page.runFirst(true)
    expect(page.y).toBe(200)
    page.tick()
    expect(done, 'não para por estar limitada pela altura').toBe(0)
  })
})
