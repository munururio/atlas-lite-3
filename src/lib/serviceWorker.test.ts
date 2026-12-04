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

const SCOPE = 'https://atlas.test/atlas/'

class FakeRegistration {
  constructor(public scope = SCOPE) {}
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
  /** o que a conferência de versão nova encontra (ex.: chama found com o worker novo) */
  onUpdate: (() => void) | undefined
  /** conexão travada: a conferência de versão nova nunca termina */
  updateHangs = false
  update() {
    this.updates++
    this.onUpdate?.()
    return this.updateHangs ? new Promise<void>(() => {}) : Promise.resolve()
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
  /** registros de outras pastas da mesma origem (ex.: /preview/) */
  others: FakeRegistration[] = []
  /** o que `register` devolve, se diferente do registro atual (ex.: versão que entrou em espera antes do load) */
  onRegister: FakeRegistration | undefined
  constructor(public registration: FakeRegistration | undefined = undefined) {}
  addEventListener(_type: 'controllerchange', fn: Listener) {
    this.listeners.push(fn)
  }
  changeController(worker: FakeWorker) {
    this.controller = worker
    this.listeners.forEach((fn) => fn())
  }
  getRegistrations() {
    return Promise.resolve([...this.others, ...(this.registration ? [this.registration] : [])])
  }
  register(url: string, options?: RegistrationOptions) {
    this.registered.push(url)
    expect(options?.scope).toBe(SCOPE)
    this.registration = this.onRegister ?? this.registration ?? new FakeRegistration()
    return Promise.resolve(this.registration)
  }
}

function setup(
  opts: { build?: string | null; prod?: boolean; native?: boolean; secure?: boolean; online?: boolean; sw?: FakeContainer | null; getSw?: () => unknown } = {},
) {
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
    getSw: vi.fn((opts.getSw ?? (() => sw)) as () => ServiceWorkerContainer | undefined),
    scope: SCOPE,
    reload: vi.fn(),
    onLoad: (fn: () => void) => fn(),
    now: () => now,
    online: () => opts.online ?? true,
    staleWaitMs: STALE_WAIT_TEST_MS,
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

/** Prazo do aviso de versão divergente nos testes (o real é STALE_WAIT_MS). */
const STALE_WAIT_TEST_MS = 60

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

  it('no APK (Capacitor) não registra nem lê navigator.serviceWorker', async () => {
    const sw = new FakeContainer(new FakeRegistration())
    const t = setup({ native: true, sw })
    t.start()
    await settle()
    expect(t.env.getSw).not.toHaveBeenCalled()
    expect(sw.registered).toEqual([])
    expect(sw.registration?.unregistered).toBe(false)
  })

  it('getter de navigator.serviceWorker que lança (SecurityError) não vira erro', () => {
    const t = setup({
      getSw: () => {
        throw new DOMException('negado', 'SecurityError')
      },
    })
    expect(() => t.start()).not.toThrow()
  })

  it('em dev não registra e tira só o service worker deste escopo, não o de outras pastas da origem', async () => {
    const reg = new FakeRegistration()
    const sw = new FakeContainer(reg)
    const other = new FakeRegistration('https://atlas.test/preview/')
    const root = new FakeRegistration('https://atlas.test/')
    sw.others = [other, root]
    const t = setup({ prod: false, sw })
    t.start()
    await settle()
    expect(sw.registered).toEqual([])
    expect(reg.unregistered).toBe(true)
    expect(other.unregistered).toBe(false)
    expect(root.unregistered).toBe(false)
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

  it('primeira visita durante um deploy: o service worker que assume é de outra versão e a página avisa', async () => {
    const t = setup({ build: 'v1' })
    t.start()
    await settle()
    t.sw!.changeController(new FakeWorker('v2', 'activated'))
    await settle()
    expect(t.env.reload).not.toHaveBeenCalled()
    expect(t.onUpdateReady).toHaveBeenCalledTimes(1)
    t.onUpdateReady.mock.calls[0][0]()
    expect(t.env.reload).toHaveBeenCalledTimes(1)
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
    const reg = new FakeRegistration()
    const sw = new FakeContainer(reg)
    sw.controller = new FakeWorker('v1', 'activated')
    // a conferência de versão nova acha o sw.js do deploy de que o documento veio
    const next = new FakeWorker('v2', 'installing')
    reg.onUpdate = () => reg.found(next)
    const t = setup({ build: 'v2', sw })
    t.start()
    await settle()
    expect(t.onUpdateReady).not.toHaveBeenCalled()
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

  it('o service worker já assumira a página antes do app rodar, com outra versão e nada a caminho: avisa', async () => {
    const sw = new FakeContainer(new FakeRegistration())
    sw.controller = new FakeWorker('v2', 'activated')
    const t = setup({ build: 'v1', sw })
    t.start()
    await settle()
    expect(sw.registration!.updates, 'confere antes se a versão do documento está a caminho').toBe(1)
    expect(t.onUpdateReady).toHaveBeenCalledTimes(1)
    t.onUpdateReady.mock.calls[0][0]()
    expect(t.env.reload).toHaveBeenCalledTimes(1)
  })

  it('o mesmo, com a conferência de versão nova travada: o aviso sai no fim do prazo, sem esperar a rede', async () => {
    const reg = new FakeRegistration()
    reg.updateHangs = true
    const sw = new FakeContainer(reg)
    sw.controller = new FakeWorker('v2', 'activated')
    const t = setup({ build: 'v1', sw })
    t.start()
    await settle()
    expect(reg.updates).toBe(1)
    expect(t.onUpdateReady, 'ainda dentro do prazo').not.toHaveBeenCalled()
    await new Promise((resolve) => setTimeout(resolve, STALE_WAIT_TEST_MS + 20))
    expect(t.onUpdateReady).toHaveBeenCalledTimes(1)
  })

  it('o mesmo, sem rede: o aviso sai na hora, sem conferir versão nova', async () => {
    const reg = new FakeRegistration()
    const sw = new FakeContainer(reg)
    sw.controller = new FakeWorker('v2', 'activated')
    const t = setup({ build: 'v1', sw, online: false })
    t.start()
    await settle()
    expect(t.onUpdateReady).toHaveBeenCalledTimes(1)
    expect(reg.updates).toBe(0)
    await new Promise((resolve) => setTimeout(resolve, STALE_WAIT_TEST_MS + 20))
    expect(t.onUpdateReady, 'um aviso só').toHaveBeenCalledTimes(1)
  })

  it('o mesmo, sem rede para registrar: o registro existente ainda serve para avisar', async () => {
    const sw = new FakeContainer(new FakeRegistration())
    sw.controller = new FakeWorker('v2', 'activated')
    sw.register = () => Promise.reject(new TypeError('Failed to fetch')) as unknown as Promise<FakeRegistration>
    const t = setup({ build: 'v1', sw })
    t.start()
    await settle()
    expect(t.onUpdateReady).toHaveBeenCalledTimes(1)
  })

  it('controlador de outra versão com a versão do documento instalando: não avisa; se a instalação falhar, avisa', async () => {
    const reg = new FakeRegistration()
    const sw = new FakeContainer(reg)
    sw.controller = new FakeWorker('v1', 'activated')
    const next = new FakeWorker('v2', 'installing')
    reg.onUpdate = () => reg.found(next)
    const t = setup({ build: 'v2', sw })
    t.start()
    await settle()
    expect(t.onUpdateReady).not.toHaveBeenCalled()
    next.setState('redundant')
    expect(t.onUpdateReady).toHaveBeenCalledTimes(1)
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

  it('versão que entrou em espera entre a abertura e o load também gera o aviso', async () => {
    const sw = new FakeContainer(new FakeRegistration())
    sw.controller = new FakeWorker('v1', 'activated')
    const later = new FakeRegistration()
    const waiting = new FakeWorker('v2', 'installed')
    later.waiting = waiting
    sw.onRegister = later
    const t = setup({ sw })
    t.start()
    await settle()
    expect(t.onUpdateReady).toHaveBeenCalledTimes(1)
    t.onUpdateReady.mock.calls[0][0]()
    expect(waiting.skipped).toBe(true)
  })

  it('ao voltar para o app (ex.: PWA suspenso no iOS), a versão em espera é oferecida de novo', async () => {
    const sw = new FakeContainer(new FakeRegistration())
    sw.controller = new FakeWorker('v1', 'activated')
    const t = setup({ sw })
    t.start()
    await settle()
    const next = new FakeWorker('v2', 'installing')
    sw.registration!.found(next)
    next.setState('installed')
    sw.registration!.waiting = next
    await settle()
    expect(t.onUpdateReady).toHaveBeenCalledTimes(1)
    t.becomeVisible()
    await settle()
    expect(t.onUpdateReady).toHaveBeenCalledTimes(2)
    // depois de aceita, a versão não é oferecida outra vez
    t.onUpdateReady.mock.calls[1][0]()
    t.becomeVisible()
    await settle()
    expect(t.onUpdateReady).toHaveBeenCalledTimes(2)
  })

  it('a aba anuncia ao service worker de que versão é o documento dela', async () => {
    const sw = new FakeContainer(new FakeRegistration())
    const controller = new FakeWorker('v1', 'activated')
    sw.controller = controller
    setup({ build: 'v1', sw }).start()
    await settle()
    expect(controller.messages).toContainEqual({ type: 'CLIENT_BUILD', build: 'v1' })
    const next = new FakeWorker('v2', 'activated')
    sw.changeController(next)
    expect(next.messages).toContainEqual({ type: 'CLIENT_BUILD', build: 'v1' })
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
