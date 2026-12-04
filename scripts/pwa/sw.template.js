/*
 * Service worker do Atlas (README-apk.md, "Offline").
 *
 * Este arquivo é um molde: o build (scripts/pwa/sw-plugin.ts) gera dist/sw.js com duas constantes antes dele:
 *   BUILD_ID  hash do build (conteúdo de todos os arquivos pré-cacheados + este molde)
 *   PRECACHE  lista de caminhos do app shell, relativos à pasta do sw.js
 * Mudou qualquer arquivo do app, muda o BUILD_ID, muda o sw.js, e o navegador instala a versão nova.
 *
 * O que ele faz:
 *   - instalação: baixa o app shell inteiro num cache com o nome da versão (atlas-shell-<BUILD_ID>);
 *   - documento (navegação para a raiz): rede primeiro, com prazo curto; sem rede, o index.html do cache;
 *   - JS, CSS, fontes e ícones: cache primeiro (os de assets/ têm hash no nome e nunca mudam); os sem hash
 *     (ícones, manifest) se atualizam em segundo plano;
 *   - figuras do banco: guardadas quando aparecem na tela, para abrir de novo sem rede;
 *   - todo o resto (outros domínios, POST, APIs) passa direto: dados não entram no service worker.
 *
 * Atualização: a versão nova instala e fica em espera; só assume quando o app manda SKIP_WAITING
 * (src/lib/serviceWorker.ts decide quando). O cache da versão anterior fica até a próxima troca, para uma aba
 * ainda aberta na versão velha continuar achando os pedaços que carrega sob demanda.
 */

/* global BUILD_ID, PRECACHE */

const SHELL_PREFIX = 'atlas-shell-'
const CACHE = SHELL_PREFIX + BUILD_ID
// guarda o nome do cache da versão que estava ativa antes desta (ver "activate")
const META = 'atlas-meta'
const META_KEY = 'active-shell'
// rede lenta: depois deste prazo, o documento sai do cache (a rede segue em segundo plano)
const NAV_TIMEOUT_MS = 3000

const scope = new URL(self.registration.scope)
const at = (path) => new URL(path, self.location.href).href
const SHELL_URL = at('index.html')
const PRECACHE_URLS = PRECACHE.map(at)
const PRECACHED = new Set(PRECACHE_URLS)
const ASSETS_PREFIX = at('assets/')
const FIGURES_PREFIX = at('figuras/')

/** Só guarda resposta completa do próprio site: nada de redirecionamento (ex.: login expirado), erro ou opaca. */
const cacheable = (res) => !!res && res.ok && res.status === 200 && res.type === 'basic' && !res.redirected

async function fetchForCache(url) {
  // os de assets/ têm hash no nome: o cache HTTP serve; o resto revalida (index.html, ícones, manifest)
  const res = await fetch(url, { cache: url.startsWith(ASSETS_PREFIX) ? 'default' : 'no-cache', credentials: 'same-origin' })
  if (!cacheable(res)) throw new Error(`pré-cache: resposta inválida para ${url} (${res.status})`)
  // um deploy no meio da instalação traria o index.html de outra versão: a instalação falha e tenta de novo depois
  if (url === SHELL_URL && !(await res.clone().text()).includes(`<meta name="atlas-build" content="${BUILD_ID}"`)) {
    throw new Error(`pré-cache: index.html não é da versão ${BUILD_ID}`)
  }
  return res
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE)
      await Promise.all(
        PRECACHE_URLS.map(async (url) => {
          if (await cache.match(url)) return
          // pedaço com hash que a versão anterior já tem (ex.: o do React): copia em vez de baixar de novo
          if (url.startsWith(ASSETS_PREFIX)) {
            const old = await caches.match(url)
            if (cacheable(old)) return cache.put(url, old)
          }
          await cache.put(url, await fetchForCache(url))
        }),
      )
      // sem skipWaiting aqui: a versão nova espera o app pedir (mensagem SKIP_WAITING)
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const meta = await caches.open(META)
      const previousRes = await meta.match(META_KEY)
      const previous = previousRes ? await previousRes.text() : null
      const keep = new Set([CACHE, previous !== CACHE ? previous : null])
      for (const name of await caches.keys()) {
        if (name.startsWith(SHELL_PREFIX) && !keep.has(name)) await caches.delete(name)
      }
      await meta.put(META_KEY, new Response(CACHE))
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable()
      // a página aberta pela primeira vez (ainda sem service worker) passa a ser servida por este
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', (event) => {
  const type = event.data && event.data.type
  if (type === 'SKIP_WAITING') self.skipWaiting()
  else if (type === 'GET_VERSION' && event.ports[0]) event.ports[0].postMessage({ type: 'VERSION', version: BUILD_ID })
})

const timeout = (ms) => new Promise((resolve) => setTimeout(resolve, ms, null))

async function shellFromCache() {
  const cache = await caches.open(CACHE)
  return cache.match(SHELL_URL)
}

async function navigate(event) {
  // a rede vem primeiro: online, o documento é sempre o mais novo (e passa pelo login da Vercel, se houver)
  const network = Promise.resolve(event.preloadResponse).then((preloaded) => preloaded || fetch(event.request))
  // a resposta da rede termina em segundo plano mesmo quando o cache responde antes (e sem erro solto)
  event.waitUntil(network.then(() => {}, () => {}))
  if (self.navigator.onLine !== false) {
    try {
      const res = await Promise.race([network, timeout(NAV_TIMEOUT_MS)])
      if (res) return res
    } catch {
      // sem rede: cai para o cache abaixo
    }
  }
  return (await shellFromCache()) || network
}

async function cacheFirst(event, { revalidate }) {
  const { request } = event
  // procura em todos os caches do Atlas: uma aba ainda na versão anterior acha os pedaços dela
  const cached = await caches.match(request, { ignoreVary: true })
  if (cached && !revalidate) return cached
  const refresh = fetch(request).then(async (res) => {
    if (cacheable(res)) await (await caches.open(CACHE)).put(request, res.clone())
    return res
  })
  if (!cached) return refresh
  // atualização em segundo plano: não prende a resposta e, sem rede, não vira erro
  event.waitUntil(refresh.catch(() => {}))
  return cached
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  // outros domínios (Firestore, links externos, provas): rede pura
  if (url.origin !== scope.origin || !url.href.startsWith(scope.href)) return

  if (request.mode === 'navigate') {
    // só o documento do app (raiz ou index.html); outra página do site segue pela rede
    const path = url.origin + url.pathname
    if (path === scope.href || path === SHELL_URL) event.respondWith(navigate(event))
    return
  }

  if (url.search) return
  const href = url.href
  if (href.startsWith(ASSETS_PREFIX)) {
    // nome com hash: o conteúdo nunca muda (inclui as fontes que não entram no pré-cache)
    event.respondWith(cacheFirst(event, { revalidate: false }))
  } else if (PRECACHED.has(href) || href.startsWith(FIGURES_PREFIX)) {
    // sem hash no nome (ícones, manifest, figuras): serve o guardado e atualiza em segundo plano
    event.respondWith(cacheFirst(event, { revalidate: true }))
  }
})
