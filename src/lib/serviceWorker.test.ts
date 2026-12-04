import { afterEach, describe, expect, it, vi } from 'vitest'
import { documentBuild, isNativeApp, startServiceWorker, UPDATE_CHECK_MS, type ServiceWorkerEnv } from './serviceWorker'

type Listener = () => void

/** Service worker de mentira: responde GET_VERSION pelo MessageChannel e anota as mensagens. */
class FakeWorker {
  state: ServiceWorkerState
  messages: unknown[] = []
  private listeners: Listener[] = []
  constructor(public version: string, state: ServiceWorkerState = 'installed') {
    this.state = state
  }
  postMessage(message: { type: string }, ports?: MessagePort[]) {
    this.messages.push(message)
    if (message.type === 'GET_VERSION') ports?.[0]?.postMessage({ type: 'VERSION', version: this.version })
  }
  addEventListener(_type: 'statechange', fn: Listener) {
    this.listeners.push(fn)
  }
  setState(state: ServiceWorkerState) {
    this.state = state
    this.listeners.forEach((fn) => fn())
  }
  get skipped() {
    return this.messages.some((m) => (m as { type: string }).type === 'SKIP_WAITING')
  }
}

class FakeRegistration {
  installing: FakeWorker | null = null
  waiting: FakeWorker | null = null
  updates = 0
  unregistered = false
  private listeners: Listener[] = []
  addEventListener(_type: 'updatefound', fn: Listener) {
    this.listeners.push(fn)
  }
  found(worker: FakeWorker) {
    this.installing = worker
    this.listeners.forEach((fn) => fn())
  }
  update() {
    this.updates++
    return Promise.resolve()
  }
  unregister() {
    this.unregistered = true
    return Promise.resolve(true)
  }
}

class FakeContainer {
  controller: FakeWorker | null = null
  registered: string[] = []
  private listeners: Listener[] = []
  constructor(public registration: FakeRegistration | undefined = undefined) {}
  addEventListener(_type: 'controllerchange', fn: Listener) {
    this.listeners.push(fn)
  }
  changeController(worker: FakeWorker) {
    this.controller = worker
    this.listeners.forEach((fn) => fn())
  }
  getRegistration() {
    return Promise.resolve(this.registration)
  }
  getRegistrations() {
    return Promise.resolve(this.registration ? [this.registration] : [])
  }
  register(url: string) {
    this.registered.push(url)
    this.registration ??= new FakeRegistration()
    return Promise.resolve(this.registration)
  }
}

function setup(opts: { build?: string | null; prod?: boolean; native?: boolean; secure?: boolean; sw?: FakeContainer | null } = {}) {
  const build = opts.build === undefined ? 'v1' : opts.build
  const sw = opts.sw === null ? undefined : (opts.sw ?? new FakeContainer())
  const visibility: Listener[] = []
  let now = 0
  const env = {
    prod: opts.prod ?? true,
    win: { isSecureContext: opts.secure ?? true, ...(opts.native ? { Capacitor: { isNativePlatform: () => true } } : {}) },
    doc: {
      visibilityState: 'visible' as DocumentVisibilityState,
      readyState: 'complete' as DocumentReadyState,
      querySelector: (selector: string) =>
        selector === 'meta[name="atlas-build"]' && build ? { getAttribute: (name: string) => (name === 'content' ? build : null) } : null,
      addEventListener: (_type: 'visibilitychange', fn: Listener) => void visibility.push(fn),
    },
    sw: sw as unknown as ServiceWorkerContainer | undefined,
    reload: vi.fn(),
    onLoad: (fn: () => void) => fn(),
    now: () => now,
  } satisfies ServiceWorkerEnv
  const onUpdateReady = vi.fn<(apply: () => void) => void>()
  return {
    env,
    sw,
    onUpdateReady,
    start: () => startServiceWorker(env, { onUpdateReady }),
    advance: (ms: number) => void (now += ms),
    becomeVisible: () => visibility.forEach((fn) => fn()),
  }
}

/** Deixa as promessas e as mensagens do MessageChannel andarem. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

afterEach(() => vi.restoreAllMocks())

describe('guarda do registro', () => {
  it('registra no build de produção, com suporte e contexto seguro', async () => {
    const t = setup()
    t.start()
    await settle()
    expect(t.sw?.registered).toEqual(['./sw.js'])
  })

  it('no APK (Capacitor) não registra nem consulta a API', async () => {
    const sw = new FakeContainer(new FakeRegistration())
    const spy = vi.spyOn(sw, 'getRegistrations')
    const t = setup({ native: true, sw })
    t.start()
    await settle()
    expect(sw.registered).toEqual([])
    expect(spy).not.toHaveBeenCalled()
    expect(sw.registration?.unregistered).toBe(false)
  })

  it('em dev não registra e tira um service worker que tenha ficado na origem', async () => {
    const reg = new FakeRegistration()
    const t = setup({ prod: false, sw: new FakeContainer(reg) })
    t.start()
    await settle()
    expect(t.sw?.registered).toEqual([])
    expect(reg.unregistered).toBe(true)
  })

  it('sem a marca de versão no index.html (build sem sw.js) não registra', async () => {
    const t = setup({ build: null })
    t.start()
    await settle()
    expect(t.sw?.registered).toEqual([])
  })

  it('sem suporte ou fora de contexto seguro não registra', async () => {
    expect(() => setup({ sw: null }).start()).not.toThrow()
    const t = setup({ secure: false })
    t.start()
    await settle()
    expect(t.sw?.registered).toEqual([])
  })

  it('navegador que bloqueia service workers: registro vazio ou recusado não vira erro', async () => {
    const errors: unknown[] = []
    const onError = (error: unknown) => errors.push(error)
    process.on('unhandledRejection', onError)
    try {
      for (const result of [() => Promise.resolve(undefined), () => Promise.reject(new Error('bloqueado'))]) {
        const sw = new FakeContainer()
        sw.register = () => result() as unknown as Promise<FakeRegistration>
        setup({ sw }).start()
        await settle()
      }
      expect(errors).toEqual([])
    } finally {
      process.off('unhandledRejection', onError)
    }
  })

  it('lê a versão do documento e detecta o APK', () => {
    expect(documentBuild(setup({ build: 'abc' }).env.doc)).toBe('abc')
    expect(documentBuild(setup({ build: null }).env.doc)).toBeNull()
    expect(isNativeApp({ isSecureContext: true })).toBe(false)
    expect(isNativeApp({ isSecureContext: true, Capacitor: { isNativePlatform: () => false } })).toBe(false)
    expect(isNativeApp({ isSecureContext: true, Capacitor: { isNativePlatform: () => true } })).toBe(true)
  })
})

describe('fluxo de atualização', () => {
  it('primeira visita: o service worker assume a página sem aviso e sem recarregar', async () => {
    const t = setup()
    t.start()
    await settle()
    const worker = new FakeWorker('v1', 'installing')
    t.sw!.registration!.found(worker)
    worker.setState('installed')
    t.sw!.changeController(new FakeWorker('v1', 'activated'))
    await settle()
    expect(t.onUpdateReady).not.toHaveBeenCalled()
    expect(t.env.reload).not.toHaveBeenCalled()
    expect(worker.skipped).toBe(false)
  })

  it('versão nova com o app aberto: aviso; tocar em Atualizar troca a versão e recarrega', async () => {
    const sw = new FakeContainer(new FakeRegistration())
    sw.controller = new FakeWorker('v1', 'activated')
    const t = setup({ sw })
    t.start()
    await settle()
    const next = new FakeWorker('v2', 'installing')
    sw.registration!.found(next)
    next.setState('installed')
    await settle()
    expect(t.onUpdateReady).toHaveBeenCalledTimes(1)
    expect(next.skipped).toBe(false)

    t.onUpdateReady.mock.calls[0][0]()
    expect(next.skipped).toBe(true)
    sw.changeController(next)
    await settle()
    expect(t.env.reload).toHaveBeenCalledTimes(1)
  })

  it('o documento aberto já é da versão nova (veio da rede): troca sem aviso e sem recarregar', async () => {
    const sw = new FakeContainer(new FakeRegistration())
    sw.controller = new FakeWorker('v1', 'activated')
    const t = setup({ build: 'v2', sw })
    t.start()
    await settle()
    const next = new FakeWorker('v2', 'installing')
    sw.registration!.found(next)
    next.setState('installed')
    await settle()
    expect(t.onUpdateReady).not.toHaveBeenCalled()
    expect(next.skipped).toBe(true)
    sw.changeController(next)
    await settle()
    expect(t.env.reload).not.toHaveBeenCalled()
  })

  it('aviso ignorado: a versão em espera assume na próxima abertura; documento velho recarrega uma vez', async () => {
    const reg = new FakeRegistration()
    const waiting = new FakeWorker('v2', 'installed')
    reg.waiting = waiting
    const sw = new FakeContainer(reg)
    sw.controller = new FakeWorker('v1', 'activated')
    const t = setup({ build: 'v1', sw })
    t.start()
    await settle()
    expect(waiting.skipped).toBe(true)
    sw.changeController(waiting)
    sw.changeController(waiting)
    await settle()
    expect(t.env.reload).toHaveBeenCalledTimes(1)
    expect(t.onUpdateReady).not.toHaveBeenCalled()
  })

  it('na abertura, se o documento já é da versão em espera, a troca é invisível', async () => {
    const reg = new FakeRegistration()
    const waiting = new FakeWorker('v2', 'installed')
    reg.waiting = waiting
    const sw = new FakeContainer(reg)
    sw.controller = new FakeWorker('v1', 'activated')
    const t = setup({ build: 'v2', sw })
    t.start()
    await settle()
    expect(waiting.skipped).toBe(true)
    sw.changeController(waiting)
    await settle()
    expect(t.env.reload).not.toHaveBeenCalled()
  })

  it('outra aba trocou a versão: esta não recarrega sozinha, recebe o aviso', async () => {
    const sw = new FakeContainer(new FakeRegistration())
    sw.controller = new FakeWorker('v1', 'activated')
    const t = setup({ sw })
    t.start()
    await settle()
    sw.changeController(new FakeWorker('v2', 'activated'))
    await settle()
    expect(t.env.reload).not.toHaveBeenCalled()
    expect(t.onUpdateReady).toHaveBeenCalledTimes(1)
    t.onUpdateReady.mock.calls[0][0]()
    expect(t.env.reload).toHaveBeenCalledTimes(1)
  })

  it('voltar para o app confere se há versão nova, no máximo a cada 30 min', async () => {
    const t = setup()
    t.start()
    await settle()
    const reg = t.sw!.registration!
    t.becomeVisible()
    expect(reg.updates).toBe(0)
    t.advance(UPDATE_CHECK_MS)
    t.becomeVisible()
    t.becomeVisible()
    expect(reg.updates).toBe(1)
  })
})
