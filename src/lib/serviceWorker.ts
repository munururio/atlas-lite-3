/*
 * Registro do service worker e fluxo de atualização (README-apk.md, "Offline").
 *
 * Quando registra: só no build de produção, em contexto seguro, com suporte a service worker, e fora do APK.
 * No APK (Capacitor) os arquivos já estão dentro do app e o Capacitor injeta o próprio script no index.html:
 * um index.html servido de cache quebraria isso, então ali não se registra nada nem se toca na API.
 * Em `npm run dev` não há sw.js; se um ficou registrado nesta origem (ex.: um preview antigo), ele sai.
 *
 * Como uma versão nova entra (ninguém fica preso numa versão velha):
 *   - o documento vem da rede sempre que há rede (o service worker só o serve do cache offline), então abrir ou
 *     recarregar o app online já traz a versão publicada;
 *   - o service worker novo baixa tudo em segundo plano e fica em espera. Com o app aberto, aparece um aviso
 *     discreto ("Versão nova do Atlas pronta", botão Atualizar): tocar troca a versão e recarrega a tela;
 *   - ignorado o aviso, a versão em espera assume na próxima abertura do app, logo no início: se o documento
 *     aberto já é dessa versão (o caso comum, porque ele veio da rede), a troca é invisível; se não é (abriu
 *     offline com o documento antigo do cache), a tela recarrega uma vez, já na versão nova;
 *   - com o app aberto por muito tempo (celular), voltar para ele confere se há versão nova.
 */

export interface ServiceWorkerHooks {
  /** Há uma versão nova pronta; `apply` troca a versão e recarrega a tela. */
  onUpdateReady: (apply: () => void) => void
}

/** O que este módulo usa do navegador: injetável nos testes. */
export interface ServiceWorkerEnv {
  prod: boolean
  win: { isSecureContext: boolean; Capacitor?: { isNativePlatform?: () => boolean } }
  doc: {
    readonly visibilityState: DocumentVisibilityState
    readonly readyState: DocumentReadyState
    querySelector: (selector: string) => { getAttribute: (name: string) => string | null } | null
    addEventListener: (type: 'visibilitychange', fn: () => void) => void
  }
  sw: ServiceWorkerContainer | undefined
  reload: () => void
  onLoad: (fn: () => void) => void
  now: () => number
}

export const SW_URL = './sw.js'
/** Intervalo mínimo entre as conferências de versão nova ao voltar para o app. */
export const UPDATE_CHECK_MS = 30 * 60 * 1000
const VERSION_TIMEOUT_MS = 3000

/** Versão do build deste documento (marca que scripts/pwa/sw-plugin.ts põe no index.html). */
export const documentBuild = (doc: ServiceWorkerEnv['doc']) =>
  doc.querySelector('meta[name="atlas-build"]')?.getAttribute('content') || null

/** Dentro do APK: o Capacitor injeta `window.Capacitor` no index.html antes do app rodar. */
export const isNativeApp = (win: ServiceWorkerEnv['win']) => win.Capacitor?.isNativePlatform?.() === true

/** Pergunta a versão a um service worker (resposta pelo MessageChannel; sem resposta, null). */
export function askVersion(worker: ServiceWorker | null): Promise<string | null> {
  if (!worker) return Promise.resolve(null)
  return new Promise((resolve) => {
    const channel = new MessageChannel()
    const done = (version: string | null) => {
      clearTimeout(timer)
      channel.port1.close()
      resolve(version)
    }
    const timer = setTimeout(() => done(null), VERSION_TIMEOUT_MS)
    channel.port1.onmessage = (event: MessageEvent<{ version?: unknown }>) =>
      done(typeof event.data?.version === 'string' ? event.data.version : null)
    worker.postMessage({ type: 'GET_VERSION' }, [channel.port2])
  })
}

export function startServiceWorker(env: ServiceWorkerEnv, hooks: ServiceWorkerHooks): void {
  // APK: comportamento idêntico ao de antes, sem nem consultar a API
  if (isNativeApp(env.win)) return
  const sw = env.sw
  if (!sw) return
  const build = documentBuild(env.doc)
  if (!env.prod || !build || !env.win.isSecureContext) {
    // dev (ou build sem service worker): nada de cache servindo código velho
    sw.getRegistrations().then((regs) => regs.forEach((reg) => void reg.unregister()), () => {})
    return
  }

  let hadController = !!sw.controller
  // a troca de versão foi pedida por esta aba (aviso ou abertura do app): recarrega se o documento ficou velho
  let applying = false
  let reloading = false
  const reload = () => {
    if (reloading) return
    reloading = true
    env.reload()
  }
  const activate = (worker: ServiceWorker) => {
    applying = true
    worker.postMessage({ type: 'SKIP_WAITING' })
  }

  sw.addEventListener('controllerchange', () => {
    // primeira visita: o service worker acabou de assumir a página que ele mesmo não serviu; nada muda
    if (!hadController) {
      hadController = true
      return
    }
    void askVersion(sw.controller).then((version) => {
      if (!version || version === build) return
      // outra aba trocou a versão: esta continua funcionando (o cache anterior fica) e só recebe o aviso
      if (applying) reload()
      else hooks.onUpdateReady(reload)
    })
  })

  const watch = (reg: ServiceWorkerRegistration) => {
    const track = (worker: ServiceWorker | null) => {
      if (!worker) return
      let seen = false
      const ready = () => {
        // sem controlador é a primeira instalação, não uma versão nova
        if (seen || worker.state !== 'installed' || !sw.controller) return
        seen = true
        void askVersion(worker).then((version) => {
          // o documento aberto já é desta versão (veio da rede): troca sem aviso e sem recarregar
          if (version === build) activate(worker)
          else hooks.onUpdateReady(() => activate(worker))
        })
      }
      if (worker.state === 'installed') ready()
      else worker.addEventListener('statechange', ready)
    }
    track(reg.installing)
    reg.addEventListener('updatefound', () => track(reg.installing))

    let lastCheck = env.now()
    env.doc.addEventListener('visibilitychange', () => {
      if (env.doc.visibilityState !== 'visible' || env.now() - lastCheck < UPDATE_CHECK_MS) return
      lastCheck = env.now()
      reg.update().catch(() => {})
    })
  }

  // logo na abertura: a versão que ficou em espera da visita anterior assume já
  sw.getRegistration().then((reg) => {
    if (reg?.waiting) activate(reg.waiting)
  }, () => {})

  // depois do load: registra (ou confere a versão do sw.js) sem disputar banda com a abertura do app
  env.onLoad(() => {
    // `reg` pode vir vazio quando o navegador bloqueia service workers (ex.: política do navegador, automação)
    sw.register(SW_URL).then((reg: ServiceWorkerRegistration | undefined) => reg && watch(reg), () => {})
  })
}

/** Liga o service worker com os objetos reais do navegador. */
export function registerServiceWorker(hooks: ServiceWorkerHooks): void {
  if (typeof window === 'undefined') return
  startServiceWorker(
    {
      prod: import.meta.env.PROD,
      win: window as ServiceWorkerEnv['win'],
      doc: document,
      sw: 'serviceWorker' in navigator ? navigator.serviceWorker : undefined,
      reload: () => window.location.reload(),
      onLoad: (fn) => (document.readyState === 'complete' ? fn() : window.addEventListener('load', fn, { once: true })),
      now: () => Date.now(),
    },
    hooks,
  )
}
