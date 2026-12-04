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
 *   - figuras: guardadas quando aparecem; servidas desta versão ou de uma anterior retida, atualizadas em segundo plano;
 *   - ícones, manifest e index.html (sem hash): só do cache desta versão, atualizados em segundo plano;
 *   - cada gravação confere o tipo de conteúdo exato, e o index.html, a marca da versão;
 *   - todo o resto (outros domínios, POST, APIs) passa direto: dados não entram no service worker.
 *
 * Atualização: a versão nova instala e fica em espera; só assume quando o app manda SKIP_WAITING
 * (src/lib/serviceWorker.ts decide quando). Na ativação, caches de versões antigas saem, exceto os que alguma aba
 * aberta ainda usa (cada aba anuncia a versão dela com CLIENT_BUILD) e o da versão imediatamente anterior.
 * Tudo fica restrito ao escopo deste service worker: outra cópia do Atlas na mesma origem não é tocada.
 */

/* global BUILD_ID, PRECACHE */

const scope = new URL(self.registration.scope)
const BUILD_PATTERN = /^[0-9a-f]{12}$/
// o escopo entra no nome: cópias do Atlas em pastas diferentes da mesma origem (/atlas/, /preview/) não se apagam
const SHELL_PREFIX = `atlas-shell:${scope.pathname}:`
const CACHE = SHELL_PREFIX + BUILD_ID
// é deste escopo só o nome exato "<prefixo><hash>": a pasta /atlas/:lab/ também começa com "atlas-shell:/atlas/:"
const ownsCache = (name) => name.startsWith(SHELL_PREFIX) && BUILD_PATTERN.test(name.slice(SHELL_PREFIX.length))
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
const BUILD_MARK = `<meta name="atlas-build" content="${BUILD_ID}"`

const metaKey = (kind, id) => new URL(`__atlas-meta/${kind}/${encodeURIComponent(id)}`, scope).href
const META_ACTIVE = metaKey('active', 'shell')
const CLIENT_PREFIX = metaKey('client', '')
const VERSION_PREFIX = metaKey('version', '')

/*
 * Tipo de conteúdo esperado por extensão, comparado por igualdade com o tipo sem parâmetros (o que vem antes do ";").
 * Um servidor de SPA pode responder 200 com o index.html no lugar de um arquivo que não existe; guardado como
 * "módulo", isso deixaria a tela em branco até a próxima versão. Nada de casar prefixo: "text/javascript+html" não é JS.
 */
const EXPECTED_TYPES = [
  [/\.m?js$/, ['text/javascript', 'application/javascript', 'application/x-javascript', 'text/ecmascript', 'application/ecmascript']],
  [/\.css$/, ['text/css']],
  [/(\.html|\/)$/, ['text/html']],
  [/\.woff2$/, ['font/woff2', 'application/font-woff2', 'application/x-font-woff2', 'application/octet-stream']],
  [/\.png$/, ['image/png']],
  [/\.jpe?g$/, ['image/jpeg']],
  [/\.gif$/, ['image/gif']],
  [/\.webp$/, ['image/webp']],
  [/\.svg$/, ['image/svg+xml']],
  [/\.webmanifest$/, ['application/manifest+json', 'application/json']],
]

/**
 * Separa o valor de Content-Type nos valores de cada cabeçalho. Com dois cabeçalhos, a Headers API devolve os valores
 * juntos, separados por vírgula ("text/javascript; charset=utf-8, text/html"); uma vírgula entre aspas é parte de um
 * parâmetro (text/javascript; note="a,b") e não separa nada. Aspas sem fechar: null (ambíguo).
 */
function splitContentType(raw) {
  const values = []
  let current = ''
  let quoted = false
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    if (quoted) {
      current += ch
      if (ch === '\\' && i + 1 < raw.length) current += raw[++i]
      else if (ch === '"') quoted = false
    } else if (ch === '"') {
      quoted = true
      current += ch
    } else if (ch === ',') {
      values.push(current)
      current = ''
    } else {
      current += ch
    }
  }
  if (quoted) return null
  values.push(current)
  return values
}

/**
 * Tipo de conteúdo sem parâmetros, ou null se for ambíguo. Com mais de um cabeçalho, o navegador usa o último: cortar
 * no primeiro ";" aceitaria um HTML como JS. Vários valores só valem se todos tiverem o mesmo tipo.
 */
function mediaType(res) {
  const values = splitContentType(res.headers.get('content-type') || '')
  if (!values) return null
  const types = values.map((value) => value.split(';')[0].trim().toLowerCase()).filter(Boolean)
  if (!types.length) return ''
  return types.every((type) => type === types[0]) ? types[0] : null
}

function typeMatches(url, res) {
  const type = mediaType(res)
  if (type === null) return false
  const path = new URL(url).pathname
  for (const [extension, accepted] of EXPECTED_TYPES) if (extension.test(path)) return accepted.includes(type)
  // extensão sem regra: só recusa HTML (o da SPA) no lugar do arquivo
  return !!type && !type.includes('html')
}

/** Só guarda resposta completa do próprio site, do tipo certo: nada de redirecionamento (login expirado), erro ou opaca. */
const cacheable = (url, res) =>
  !!res && res.ok && res.status === 200 && res.type === 'basic' && !res.redirected && typeMatches(url, res)

/** Para o index.html, além do tipo: tem de ser o documento desta versão (marca do build). */
async function validEntry(url, res) {
  if (!cacheable(url, res)) return false
  return url !== SHELL_URL || (await res.clone().text()).includes(BUILD_MARK)
}

async function fetchForCache(url) {
  // sempre revalida com o servidor: uma resposta recusada que ficou no cache HTTP (ex.: HTML com max-age no lugar de
  // um JS) não pode ser reaproveitada na próxima tentativa
  const res = await fetch(url, { cache: 'no-cache', credentials: 'same-origin' })
  // um deploy no meio da instalação traria o index.html de outra versão: a instalação falha e tenta de novo depois
  if (!(await validEntry(url, res))) {
    throw new Error(`pré-cache: resposta inválida para ${url} (${res.status}, ${res.headers.get('content-type')})`)
  }
  return res
}

const shellCaches = async () => (await caches.keys()).filter(ownsCache)

/** Caches retidos de outras versões deste escopo, do mais novo para o mais velho (ordem de instalação). */
async function retainedCaches() {
  const meta = await caches.open(META)
  const names = (await shellCaches()).filter((name) => name !== CACHE)
  const installed = await Promise.all(
    names.map(async (name) => Number(await readText(meta, metaKey('version', name.slice(SHELL_PREFIX.length)))) || 0),
  )
  return names.map((name, i) => ({ name, at: installed[i] })).sort((a, b) => b.at - a.at).map(({ name }) => name)
}

/**
 * O desta versão ou, sem ele, o da versão retida mais nova deste escopo que tiver o arquivo: arquivos com hash no
 * nome (o conteúdo é o mesmo) e figuras, que não entram no pré-cache (a guardada numa versão anterior serve offline
 * até a desta chegar). `own` diz se veio do cache desta versão.
 */
async function matchRetained(url) {
  const own = await (await caches.open(CACHE)).match(url, { ignoreVary: true })
  if (own) return { res: own, own: true }
  for (const name of await retainedCaches()) {
    const hit = await (await caches.open(name)).match(url, { ignoreVary: true })
    if (hit && cacheable(url, hit)) return { res: hit, own: false }
  }
  return { res: undefined, own: false }
}

async function precacheOne(cache, url) {
  const existing = await cache.match(url)
  if (existing && (await validEntry(url, existing))) return
  // pedaço com hash que outra versão já tem (ex.: o do React): copia em vez de baixar de novo
  if (url.startsWith(ASSETS_PREFIX)) {
    const { res: old } = await matchRetained(url)
    if (old && cacheable(url, old)) return cache.put(url, old)
  }
  await cache.put(url, await fetchForCache(url))
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      // ordem de instalação: a ativação de uma versão nunca apaga o cache de uma versão mais nova em espera
      const meta = await caches.open(META)
      const versionKey = metaKey('version', BUILD_ID)
      const installedBefore = await readText(meta, versionKey)
      await meta.put(versionKey, new Response(String(Date.now())))
      // reinstalar uma versão (ex.: rollback) reabre o cache que uma aba antiga ainda usa: esse não pode sumir
      const existed = await caches.has(CACHE)
      const cache = await caches.open(CACHE)
      try {
        await Promise.all(PRECACHE_URLS.map((url) => precacheOne(cache, url)))
      } catch (error) {
        // instalação incompleta não deixa resto, mas só apaga o cache que ela mesma criou (o que ela gravou num cache
        // que já existia passou pelas mesmas conferências e pode ficar)
        if (!existed) await caches.delete(CACHE)
        // e a ordem de instalação volta ao que era (uma reinstalação recusada não passa a contar como a mais nova)
        if (installedBefore) await meta.put(versionKey, new Response(installedBefore))
        else await meta.delete(versionKey)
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
  // o que falta, e o index.html se o guardado não for desta versão
  const broken = PRECACHE_URLS.filter((url) => !have.has(url))
  if (have.has(SHELL_URL) && !(await validEntry(SHELL_URL, await cache.match(SHELL_URL)))) broken.push(SHELL_URL)
  if (broken.length) await Promise.allSettled(broken.map((url) => precacheOne(cache, url)))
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

// URLs que a rede já gravou no cache desta versão nesta execução do service worker: uma promoção (cópia emprestada de
// uma versão anterior) nunca passa por cima de uma resposta da rede
const writtenFromNetwork = new Set()

/** Promove a cópia de uma versão anterior ao cache desta, só se a entrada continuar ausente. */
async function promote(request, borrowed) {
  if (writtenFromNetwork.has(request.url)) return
  const cache = await caches.open(CACHE)
  if (await cache.match(request, { ignoreVary: true })) return
  // confere de novo logo antes de gravar: uma gravação da rede iniciada depois desta fica na fila depois dela
  if (writtenFromNetwork.has(request.url)) return
  await cache.put(request, borrowed)
}

async function cacheFirst(event, { retained }) {
  const { request } = event
  const url = request.url
  // com hash e figuras: desta versão ou da retida mais nova deste escopo (uma aba na versão anterior acha os pedaços
  // dela; uma figura vista na versão anterior abre offline). Ícones, manifest e index.html: só desta versão (o
  // manifest da versão nova não pode sair do cache da antiga)
  const found = retained
    ? await matchRetained(url)
    : { res: await (await caches.open(CACHE)).match(request, { ignoreVary: true }), own: true }
  const cached = found.res
  if (cached && url.startsWith(ASSETS_PREFIX)) return cached
  // a cópia de uma versão anterior, guardada para promover ao cache desta se a rede falhar
  const borrowed = cached && !found.own ? cached.clone() : null
  const refresh = fetch(request).then(
    (res) => {
      // a resposta vai para a página já; a gravação no cache é em segundo plano e pode falhar sem afetar o pedido.
      // O index.html só é gravado se for desta versão (um GET comum pode trazer o documento de um deploy novo)
      const copy = res.clone()
      keepAlive(
        event,
        validEntry(url, copy).then(async (valid) => {
          if (!valid) return
          writtenFromNetwork.add(url)
          await (await caches.open(CACHE)).put(request, copy)
        }),
      )
      return res
    },
    (error) => {
      // sem rede, a figura servida de uma versão anterior passa para o cache desta: a próxima limpeza pode levar
      // aquela versão, e esta continua tendo a figura. Se outra requisição já gravou a resposta da rede, ela vence
      if (borrowed) keepAlive(event, promote(request, borrowed))
      throw error
    },
  )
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
    event.respondWith(cacheFirst(event, { retained: true }))
  } else if (href.startsWith(FIGURES_PREFIX)) {
    // figuras: serve a guardada (desta versão ou de uma anterior retida) e atualiza em segundo plano
    event.respondWith(cacheFirst(event, { retained: true }))
  } else if (PRECACHED.has(href)) {
    // sem hash no nome (ícones, manifest, index.html): só o desta versão, atualizado em segundo plano
    event.respondWith(cacheFirst(event, { retained: false }))
  }
})
