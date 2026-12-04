/*
 * Registro do service worker e fluxo de atualização (README-apk.md, "Offline").
 *
 * Quando registra: só no build de produção, em contexto seguro, com suporte a service worker, e fora do APK.
 * No APK (Capacitor) os arquivos já estão dentro do app e o Capacitor injeta o próprio script no index.html:
 * um index.html servido de cache quebraria isso, então ali não se registra nada nem se lê navigator.serviceWorker.
 * Em `npm run dev` não há sw.js; se um ficou registrado neste escopo (ex.: um preview antigo), ele sai.
 *
 * Como uma versão nova entra (ninguém fica preso numa versão velha):
 *   - o documento vem da rede sempre que há rede (o service worker só o serve do cache offline), então abrir ou
 *     recarregar o app online já traz a versão publicada;
 *   - o service worker novo baixa tudo em segundo plano e fica em espera. Com o app aberto, aparece um aviso
 *     discreto ("Versão nova do Atlas pronta", botão Atualizar): tocar troca a versão e recarrega a tela;
 *   - ignorado o aviso, a versão em espera assume na próxima abertura do app, logo no início: se o documento
 *     aberto já é dessa versão (o caso comum, porque ele veio da rede), a troca é invisível; se não é (abriu
 *     offline com o documento antigo do cache), a tela recarrega uma vez, já na versão nova;
 *   - uma versão em espera é oferecida também depois do load (pode ter entrado em espera enquanto o app abria) e ao
 *     voltar para o app (ex.: PWA suspenso no iOS); com o app aberto por muito tempo, voltar confere se há versão nova;
 *   - a aba anuncia ao service worker de que versão é o documento dela (CLIENT_BUILD): o cache dessa versão fica
 *     enquanto ela estiver aberta, e as telas carregadas sob demanda continuam abrindo offline.
 * Tudo fica restrito ao escopo deste app (a pasta do index.html): outra cópia na mesma origem não é tocada.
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
  /** Lido só depois da guarda do APK: o getter de `navigator.serviceWorker` pode lançar (ex.: SecurityError). */
  getSw: () => ServiceWorkerContainer | undefined
  /** Escopo deste app (pasta do index.html): registro e limpeza ficam restritos a ele. */
  scope: string
  reload: () => void
  onLoad: (fn: () => void) => void
  now: () => number
  /** `navigator.onLine`: sem rede, a divergência de versão vira aviso na hora. */
  online: () => boolean
  /** Prazo para a versão deste documento aparecer instalando antes de avisar da divergência (testes encurtam). */
  staleWaitMs?: number
}

export const SW_URL = './sw.js'
/** Intervalo mínimo entre as conferências de versão nova ao voltar para o app. */
export const UPDATE_CHECK_MS = 30 * 60 * 1000
const VERSION_TIMEOUT_MS = 3000
/** Com rede, quanto o aviso de versão divergente espera pela conferência de versão nova. */
export const STALE_WAIT_MS = 3000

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
  // APK: comportamento idêntico ao de antes, sem nem ler navigator.serviceWorker
  if (isNativeApp(env.win)) return
  let sw: ServiceWorkerContainer | undefined
  try {
    sw = env.getSw()
  } catch {
    return
  }
  if (!sw) return
  const container = sw
  // só o registro deste escopo: outra cópia do Atlas na mesma origem (/preview/, /dev/) não é tocada
  const ownRegistration = () =>
    container.getRegistrations().then((regs) => regs.find((reg) => reg.scope === env.scope))

  const build = documentBuild(env.doc)
  if (!env.prod || !build || !env.win.isSecureContext) {
    // dev (ou build sem service worker): nada de cache servindo código velho neste escopo
    ownRegistration().then((reg) => void reg?.unregister(), () => {})
    return
  }

  // a troca de versão foi pedida por esta aba (aviso ou abertura do app): recarrega se o documento ficou velho
  let applying = false
  let reloading = false
  // workers que já receberam SKIP_WAITING: não viram aviso de novo
  const activated = new WeakSet<ServiceWorker>()
  const reload = () => {
    if (reloading) return
    reloading = true
    env.reload()
  }
  const activate = (worker: ServiceWorker) => {
    applying = true
    activated.add(worker)
    worker.postMessage({ type: 'SKIP_WAITING' })
  }
  /** Versão instalada em espera: troca sem aviso se o documento já é dela; senão, aviso. */
  const offer = (worker: ServiceWorker) => {
    if (activated.has(worker) || !container.controller) return
    void askVersion(worker).then((version) => {
      if (activated.has(worker)) return
      // o documento aberto já é desta versão (veio da rede): troca sem aviso e sem recarregar
      if (version === build) activate(worker)
      else hooks.onUpdateReady(() => activate(worker))
    })
  }
  // a aba conta ao service worker de que versão é o documento dela: o cache dessa versão fica enquanto ela existir
  const announce = () => {
    try {
      container.controller?.postMessage({ type: 'CLIENT_BUILD', build })
    } catch {
      // sem controlador ativo: nada a anunciar
    }
  }
  announce()

  container.addEventListener('controllerchange', () => {
    announce()
    // compara sempre, inclusive na primeira visita: se um deploy acontece enquanto a página abre, o service worker que
    // assume pode ser de outra versão (e ter guardado só os arquivos dela)
    void askVersion(container.controller).then((version) => {
      if (!version || version === build) return
      // pedida por esta aba: recarrega já na versão nova. Primeira visita ou outra aba: esta continua funcionando
      // (o cache que ela usa fica) e recebe o aviso
      if (applying) reload()
      else hooks.onUpdateReady(reload)
    })
  })

  /*
   * O service worker pode ter assumido a página antes deste código rodar (ex.: outra aba ativou uma versão nova
   * enquanto o JS desta carregava), sem controllerchange para ouvir: compara a versão do controlador atual. Se diverge,
   * ou o documento é mais novo (veio da rede depois de um deploy; a versão dele está para instalar, e offer() troca sem
   * aviso) ou é mais velho (avisa). O aviso não espera a rede: sem rede sai já; com rede, sai quando a conferência de
   * versão nova termina sem achar a deste documento, ou no fim de um prazo curto, o que vier antes (uma conexão travada
   * não segura o aviso).
   */
  const checkStale = (reg: ServiceWorkerRegistration) => {
    void askVersion(container.controller).then((version) => {
      if (!version || version === build || applying) return
      let settled = false
      const warn = () => {
        if (settled || applying) return
        settled = true
        clearTimeout(timer)
        hooks.onUpdateReady(reload)
      }
      const standDown = () => {
        settled = true
        clearTimeout(timer)
      }
      const timer = setTimeout(warn, env.staleWaitMs ?? STALE_WAIT_MS)
      if (!env.online()) return warn()
      reg
        .update()
        .catch(() => {})
        .then(async () => {
          if (settled || applying) return
          const pending = reg.installing || reg.waiting
          if (!pending) {
            // nada a caminho: confere se o controlador não mudou para a versão deste documento enquanto isso
            const current = await askVersion(container.controller)
            if (current === build) standDown()
            else warn()
            return
          }
          // a versão a caminho é a deste documento: offer() troca sem aviso; se a instalação falhar, avisa
          if ((await askVersion(pending)) !== build) return warn()
          standDown()
          pending.addEventListener('statechange', () => {
            if (pending.state === 'redundant' && !applying) hooks.onUpdateReady(reload)
          })
        })
    })
  }

  const watch = (reg: ServiceWorkerRegistration) => {
    const track = (worker: ServiceWorker | null) => {
      if (!worker) return
      let seen = false
      const ready = () => {
        // sem controlador é a primeira instalação, não uma versão nova
        if (seen || worker.state !== 'installed' || !container.controller) return
        seen = true
        offer(worker)
      }
      if (worker.state === 'installed') ready()
      else worker.addEventListener('statechange', ready)
    }
    track(reg.installing)
    reg.addEventListener('updatefound', () => track(reg.installing))
    // uma versão pode ter entrado em espera entre a abertura e o load (instalada por outra aba)
    if (reg.waiting) offer(reg.waiting)

    checkStale(reg)

    let lastCheck = env.now()
    env.doc.addEventListener('visibilitychange', () => {
      if (env.doc.visibilityState !== 'visible') return
      // ao voltar (ex.: PWA suspenso no iOS), a versão que já estava em espera é oferecida de novo
      if (reg.waiting) offer(reg.waiting)
      if (env.now() - lastCheck < UPDATE_CHECK_MS) return
      lastCheck = env.now()
      reg.update().catch(() => {})
    })
  }

  // logo na abertura: a versão que ficou em espera da visita anterior assume já
  ownRegistration().then((reg) => {
    if (reg?.waiting) activate(reg.waiting)
  }, () => {})

  // depois do load: registra (ou confere a versão do sw.js) sem disputar banda com a abertura do app
  env.onLoad(() => {
    // `reg` pode vir vazio quando o navegador bloqueia service workers (ex.: política do navegador, automação)
    container.register(SW_URL, { scope: env.scope }).then(
      (reg: ServiceWorkerRegistration | undefined) => reg && watch(reg),
      // sem rede o registro pode falhar; o registro que já existe ainda serve para avisar de versão divergente
      () => ownRegistration().then((reg) => reg && watch(reg), () => {}),
    )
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
      getSw: () => ('serviceWorker' in navigator ? navigator.serviceWorker : undefined),
      scope: new URL('./', document.baseURI).href,
      reload: () => window.location.reload(),
      onLoad: (fn) => (document.readyState === 'complete' ? fn() : window.addEventListener('load', fn, { once: true })),
      now: () => Date.now(),
      online: () => navigator.onLine !== false,
    },
    hooks,
  )
}
