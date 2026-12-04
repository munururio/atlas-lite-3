/*
 * Service worker do Atlas (README-apk.md, "Offline na versão web").
 *
 * Este arquivo é um molde: o build (scripts/pwa/sw-plugin.ts) gera dist/sw.js com duas constantes antes dele:
 *   BUILD_ID  hash do build (conteúdo de todos os arquivos pré-cacheados + este molde)
 *   PRECACHE  lista de caminhos do app shell, relativos à pasta do sw.js
 * Mudou qualquer arquivo do app, muda o BUILD_ID, muda o sw.js, e o navegador instala a versão nova.
 *
 * O que ele faz:
 *   - instalação: baixa o app shell inteiro num cache da versão (atlas-shell:<escopo>:<BUILD_ID>), conferindo o tipo
 *     de cada arquivo; qualquer arquivo errado (ex.: o HTML da SPA no lugar de um JS) derruba a instalação;
 *   - documento (navegação para a raiz): rede primeiro, com prazo curto; sem rede, o index.html do cache. Depois de
 *     uma navegação online, repõe o que faltar no pré-cache (ex.: cache apagado à mão);
 *   - JS, CSS e fontes de assets/ (hash no nome, conteúdo imutável): cache primeiro, em qualquer versão deste escopo;
 *   - ícones, manifest e figuras (sem hash): cache desta versão, atualizado em segundo plano;
 *   - todo o resto (outros domínios, POST, APIs) passa direto: dados não entram no service worker.
 *
 * Atualização: a versão nova instala e fica em espera; só assume quando o app manda SKIP_WAITING
 * (src/lib/serviceWorker.ts decide quando). Na ativação, caches de versões antigas saem, exceto os que alguma aba
 * aberta ainda usa (cada aba anuncia a versão dela com CLIENT_BUILD) e o da versão imediatamente anterior.
 * Tudo fica restrito ao escopo deste service worker: outra cópia do Atlas na mesma origem não é tocada.
 */

/* global BUILD_ID, PRECACHE */

const scope = new URL(self.registration.scope)
// o escopo entra no nome: cópias do Atlas em pastas diferentes da mesma origem (/atlas/, /preview/) não se apagam
const SHELL_PREFIX = `atlas-shell:${scope.pathname}:`
const CACHE = SHELL_PREFIX + BUILD_ID
// registro do service worker: versão ativa, ordem de instalação das versões e versão de cada aba aberta
const META = `atlas-meta:${scope.pathname}`
// rede lenta: depois deste prazo, o documento sai do cache (a rede segue em segundo plano)
const NAV_TIMEOUT_MS = 3000

const at = (path) => new URL(path, self.location.href).href
const SHELL_URL = at('index.html')
const PRECACHE_URLS = PRECACHE.map(at)
const PRECACHED = new Set(PRECACHE_URLS)
const ASSETS_PREFIX = at('assets/')
const FIGURES_PREFIX = at('figuras/')
const BUILD_PATTERN = /^[0-9a-f]{12}$/

const metaKey = (kind, id) => new URL(`__atlas-meta/${kind}/${encodeURIComponent(id)}`, scope).href
const META_ACTIVE = metaKey('active', 'shell')
const CLIENT_PREFIX = metaKey('client', '')
const VERSION_PREFIX = metaKey('version', '')

/*
 * Tipo de conteúdo esperado por extensão. Um servidor de SPA pode responder 200 com o index.html no lugar de um
 * arquivo que não existe; guardado como "módulo", isso deixaria a tela em branco até a próxima versão.
 */
const EXPECTED_TYPES = [
  [/\.m?js$/, /^(text|application)\/(javascript|ecmascript|x-javascript)\b/],
  [/\.css$/, /^text\/css\b/],
  [/(\.html|\/)$/, /^text\/html\b/],
  [/\.woff2$/, /^(font\/woff2|application\/(font-woff2|x-font-woff2|octet-stream))\b/],
  [/\.png$/, /^image\/png\b/],
  [/\.svg$/, /^image\/svg\+xml\b/],
  [/\.webmanifest$/, /^application\/(manifest\+json|json)\b/],
]

function typeMatches(url, res) {
  const type = (res.headers.get('content-type') || '').trim().toLowerCase()
  const path = new URL(url).pathname
  for (const [extension, expected] of EXPECTED_TYPES) if (extension.test(path)) return expected.test(type)
  // extensão sem regra (ex.: figuras .jpg): só recusa o HTML da SPA no lugar do arquivo
  return !type.startsWith('text/html')
}

/** Só guarda resposta completa do próprio site, do tipo certo: nada de redirecionamento (login expirado), erro ou opaca. */
const cacheable = (url, res) =>
  !!res && res.ok && res.status === 200 && res.type === 'basic' && !res.redirected && typeMatches(url, res)

async function fetchForCache(url) {
  // os de assets/ têm hash no nome: o cache HTTP serve; o resto revalida (index.html, ícones, manifest)
  const res = await fetch(url, { cache: url.startsWith(ASSETS_PREFIX) ? 'default' : 'no-cache', credentials: 'same-origin' })
  if (!cacheable(url, res)) {
    throw new Error(`pré-cache: resposta inválida para ${url} (${res.status}, ${res.headers.get('content-type')})`)
  }
  // um deploy no meio da instalação traria o index.html de outra versão: a instalação falha e tenta de novo depois
  if (url === SHELL_URL && !(await res.clone().text()).includes(`<meta name="atlas-build" content="${BUILD_ID}"`)) {
    throw new Error(`pré-cache: index.html não é da versão ${BUILD_ID}`)
  }
  return res
}

const shellCaches = async () => (await caches.keys()).filter((name) => name.startsWith(SHELL_PREFIX))

/** Arquivo com hash no nome: o desta versão ou o de outra versão deste escopo (o conteúdo é o mesmo). */
async function matchHashed(url) {
  const own = await (await caches.open(CACHE)).match(url, { ignoreVary: true })
  if (own) return own
  for (const name of await shellCaches()) {
    if (name === CACHE) continue
    const hit = await (await caches.open(name)).match(url, { ignoreVary: true })
    if (hit && cacheable(url, hit)) return hit
  }
  return undefined
}

async function precacheOne(cache, url) {
  const existing = await cache.match(url)
  if (existing && cacheable(url, existing)) return
  // pedaço com hash que outra versão já tem (ex.: o do React): copia em vez de baixar de novo
  if (url.startsWith(ASSETS_PREFIX)) {
    const old = await matchHashed(url)
    if (old) return cache.put(url, old)
  }
  await cache.put(url, await fetchForCache(url))
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      // ordem de instalação: a ativação de uma versão nunca apaga o cache de uma versão mais nova em espera
      const meta = await caches.open(META)
      await meta.put(metaKey('version', BUILD_ID), new Response(String(Date.now())))
      const cache = await caches.open(CACHE)
      try {
        await Promise.all(PRECACHE_URLS.map((url) => precacheOne(cache, url)))
      } catch (error) {
        // instalação incompleta não deixa resto: a próxima tentativa começa do zero
        await caches.delete(CACHE)
        throw error
      }
      // sem skipWaiting aqui: a versão nova espera o app pedir (mensagem SKIP_WAITING)
    })(),
  )
})

async function readText(cache, key) {
  const res = await cache.match(key)
  return res ? res.text() : null
}

/** Apaga caches de versões antigas deste escopo que nenhuma aba aberta usa mais. */
async function prune() {
  const meta = await caches.open(META)
  const previous = await readText(meta, META_ACTIVE)
  const alive = new Set((await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).map((client) => client.id))
  const keep = new Set([CACHE])
  if (previous) keep.add(previous)
  const installedAt = new Map()
  for (const request of await meta.keys()) {
    if (request.url.startsWith(CLIENT_PREFIX)) {
      const id = decodeURIComponent(request.url.slice(CLIENT_PREFIX.length))
      if (alive.has(id)) keep.add(SHELL_PREFIX + (await readText(meta, request)))
      else await meta.delete(request)
    } else if (request.url.startsWith(VERSION_PREFIX)) {
      installedAt.set(decodeURIComponent(request.url.slice(VERSION_PREFIX.length)), Number(await readText(meta, request)))
    }
  }
  const mine = installedAt.get(BUILD_ID) ?? Infinity
  for (const name of await shellCaches()) {
    if (keep.has(name)) continue
    const version = name.slice(SHELL_PREFIX.length)
    // instalada depois desta (está em espera ou instalando): não é velha
    if ((installedAt.get(version) ?? 0) > mine) continue
    await caches.delete(name)
    await meta.delete(metaKey('version', version))
  }
  await meta.put(META_ACTIVE, new Response(CACHE))
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      await prune()
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable()
      // a página aberta pela primeira vez (ainda sem service worker) passa a ser servida por este
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', (event) => {
  const data = event.data || {}
  if (data.type === 'SKIP_WAITING') self.skipWaiting()
  else if (data.type === 'GET_VERSION' && event.ports[0]) event.ports[0].postMessage({ type: 'VERSION', version: BUILD_ID })
  else if (data.type === 'CLIENT_BUILD' && event.source && event.source.id && BUILD_PATTERN.test(data.build)) {
    // a aba avisa de que versão é o documento dela: o cache dessa versão fica enquanto ela estiver aberta
    event.waitUntil(caches.open(META).then((meta) => meta.put(metaKey('client', event.source.id), new Response(data.build))))
  }
})

const timeout = (ms) => new Promise((resolve) => setTimeout(resolve, ms, null))

async function shellFromCache() {
  return (await caches.open(CACHE)).match(SHELL_URL)
}

/** Repõe o que falta no pré-cache desta versão (ex.: cache apagado à mão), sem derrubar nada se falhar. */
async function repair() {
  const cache = await caches.open(CACHE)
  const have = new Set((await cache.keys()).map((request) => request.url))
  const missing = PRECACHE_URLS.filter((url) => !have.has(url))
  if (missing.length) await Promise.allSettled(missing.map((url) => precacheOne(cache, url)))
}

async function navigate(event) {
  // a rede vem primeiro: online, o documento é sempre o mais novo (e passa pelo login da Vercel, se houver)
  const network = Promise.resolve(event.preloadResponse).then((preloaded) => preloaded || fetch(event.request))
  // a rede termina em segundo plano mesmo quando o cache responde antes; com rede, confere o pré-cache
  event.waitUntil(network.then(() => repair(), () => {}).catch(() => {}))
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

function keepAlive(event, promise) {
  try {
    event.waitUntil(promise.catch(() => {}))
  } catch {
    // o evento já terminou: a gravação segue sem prender nada
  }
}

async function cacheFirst(event, { hashed }) {
  const { request } = event
  // com hash: qualquer versão deste escopo serve (uma aba na versão anterior acha os pedaços dela);
  // sem hash: só o cache desta versão (o manifest da versão nova não pode sair do cache da antiga)
  const cached = hashed ? await matchHashed(request.url) : await (await caches.open(CACHE)).match(request, { ignoreVary: true })
  if (cached && hashed) return cached
  const refresh = fetch(request).then((res) => {
    // a resposta vai para a página já; a gravação no cache é em segundo plano e pode falhar sem afetar o pedido
    if (cacheable(request.url, res)) {
      const copy = res.clone()
      keepAlive(event, caches.open(CACHE).then((cache) => cache.put(request, copy)))
    }
    return res
  })
  if (!cached) return refresh
  // atualização em segundo plano: não prende a resposta e, sem rede, não vira erro
  keepAlive(event, refresh)
  return cached
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  // outros domínios (Firestore, links externos, provas) e outras pastas da origem: rede pura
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
    event.respondWith(cacheFirst(event, { hashed: true }))
  } else if (PRECACHED.has(href) || href.startsWith(FIGURES_PREFIX)) {
    // sem hash no nome (ícones, manifest, figuras): serve o guardado e atualiza em segundo plano
    event.respondWith(cacheFirst(event, { hashed: false }))
  }
})
