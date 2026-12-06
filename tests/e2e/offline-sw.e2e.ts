import { readdirSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'

// Service worker (README-apk.md, "Offline na versão web"): o resto da suíte roda com ele bloqueado
// (playwright.config.ts).
test.use({ serviceWorkers: 'allow' })

const UPDATE_TOAST = 'Versão nova do Atlas pronta.'
const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name, level: 1 })
const documentBuild = (page: Page) => page.locator('meta[name="atlas-build"]').getAttribute('content')
const updateToast = (page: Page) => page.getByRole('status').filter({ hasText: UPDATE_TOAST })
const shellCache = (scope: string, build: string) => `atlas-shell:${scope}:${build}`

/** Espera o service worker instalar, ativar e assumir a página. */
async function waitForControl(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }))
    }
  })
}

/** Abre o app numa URL e espera o service worker assumir a página. */
async function openControlled(page: Page, url: string) {
  await page.goto(url)
  await heading(page, /.+/).waitFor()
  await waitForControl(page)
  return (await documentBuild(page))!
}

/** Versão do service worker que controla a página (mensagem GET_VERSION). */
const controllerVersion = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string | null>((resolve) => {
        const worker = navigator.serviceWorker.controller
        if (!worker) return resolve(null)
        const channel = new MessageChannel()
        channel.port1.onmessage = (event) => resolve(event.data?.version ?? null)
        worker.postMessage({ type: 'GET_VERSION' }, [channel.port2])
      }),
  )

const cacheNames = (page: Page) => page.evaluate(() => caches.keys())

/** Confere se há sw.js novo e espera a instalação terminar (em espera, ou recusada). */
const checkForUpdate = (page: Page) =>
  page.evaluate(async () => {
    const reg = (await navigator.serviceWorker.getRegistration())!
    await reg.update()
    while (reg.installing) await new Promise((resolve) => setTimeout(resolve, 50))
    return reg.waiting ? 'waiting' : 'none'
  })

/** Toca em Atualizar no aviso e espera a tela recarregar. */
async function acceptUpdate(page: Page) {
  await page.evaluate(() => {
    ;(window as unknown as { marcador: boolean }).marcador = true
  })
  await updateToast(page).getByRole('button', { name: 'Atualizar' }).click()
  await page.waitForFunction(() => !(window as unknown as { marcador?: boolean }).marcador)
  await heading(page, /.+/).waitFor()
}

async function openOffline(context: BrowserContext, page: Page) {
  await context.setOffline(true)
  await page.reload()
}

/*
 * Servidor de teste. "Publicar" uma versão pede trocar o sw.js servido, e o pedido de atualização do service worker
 * não passa por context.route. Este servidor serve o dist/ (que o webServer acabou de gerar) e simula versões:
 * a versão `v` muda o BUILD_ID do sw.js, a marca do index.html e o name do manifest, e renomeia o JS de entrada e o
 * pedaço da Semana (`<nome>-<v>.js`, mesmo conteúdo), para cada versão ter arquivos próprios no pré-cache.
 */
const DIST = path.resolve('dist')
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
}
/*
 * Figura de teste e uma "versão nova" dela (outra imagem no mesmo URL, de tamanho diferente). O Atlas Lite não traz
 * figuras no dist/: o servidor de teste serve em /figuras/ dois PNGs do próprio app (ícones de tamanhos diferentes).
 */
const FIGURE = 'figuras/teste/figura.png'
const FIGURE_V1 = readFileSync(path.join(DIST, 'icons/icon-192.png'))
const FIGURE_V2 = readFileSync(path.join(DIST, 'icons/icon-512.png'))
const FIGURE_V1_SIZE = FIGURE_V1.length
const assetNamed = (prefix: string) => {
  const file = readdirSync(path.join(DIST, 'assets')).find((name) => name.startsWith(prefix) && name.endsWith('.js'))
  if (!file) throw new Error(`dist/assets/${prefix}*.js não encontrado`)
  return `assets/${file}`
}

interface Forged {
  status?: number
  /** um valor em lista sai como cabeçalhos repetidos */
  headers?: Record<string, string | string[]>
  body?: string | Buffer
}

interface SiteOptions {
  /** pastas servidas, cada uma com uma cópia do app (padrão: só a raiz) */
  mounts?: string[]
  /** versão publicada em cada pasta (null: a do build) */
  version?: (mount: string) => string | null
  /** pastas cujo index.html sai sem a marca de versão (uma cópia "dev", sem service worker) */
  bare?: string[]
  /** resposta forjada para um caminho relativo à pasta; `body` ausente usa o arquivo do dist */
  forge?: (rel: string, mount: string) => Forged | undefined
  /** segura um pedido até a promessa resolver; 'abort' derruba a conexão em vez de responder */
  hold?: (rel: string) => Promise<'abort' | void> | undefined
}

async function serveSite(options: SiteOptions = {}) {
  const mounts = options.mounts ?? ['/']
  const renamed = [assetNamed('index-'), assetNamed('WeekPage-')]
  const rename = (source: string, v: string) => renamed.reduce((text, file) => text.replaceAll(file, file.replace(/\.js$/, `-${v}.js`)), source)

  // pedidos por caminho (relativo à pasta), para esperar uma revalidação em segundo plano
  const hits = new Map<string, number>()
  // a pasta mais específica primeiro (/atlas/:lab/ antes de /atlas/)
  const byDepth = [...mounts].sort((a, b) => b.length - a.length)
  const server: Server = createServer(async (req, res) => {
    const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)
    const mount = byDepth.find((m) => pathname.startsWith(m))
    if (!mount) return void res.writeHead(404).end()
    const rel = pathname.slice(mount.length)
    hits.set(rel, (hits.get(rel) ?? 0) + 1)
    const held = options.hold?.(rel)
    if (held && (await held) === 'abort') {
      // responde bytes que não são HTTP e derruba: o pedido falha (resposta inválida), e com bytes já recebidos o
      // navegador não o repete sozinho numa conexão nova
      req.socket.write('interrompido\r\n\r\n')
      return void req.socket.destroy()
    }
    const v = options.version?.(mount) ?? null
    const forged = options.forge?.(rel, mount)
    if (forged?.body !== undefined) {
      res.writeHead(forged.status ?? 200, forged.headers ?? {})
      return void res.end(forged.body)
    }
    // a figura de teste não está no dist/: sai da memória, como um arquivo comum
    if (rel === FIGURE) {
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-cache', ...forged?.headers })
      return void res.end(FIGURE_V1)
    }
    // pedaço renomeado de uma versão: mesmo conteúdo do original
    const original = rel.replace(/^(assets\/.+)-[0-9a-f]{12}\.js$/, '$1.js')
    const file = path.join(DIST, rel === '' ? 'index.html' : original)
    if (!file.startsWith(DIST + path.sep)) return void res.writeHead(403).end()
    try {
      let body: Buffer | string = await readFile(file)
      if (rel === '' || rel === 'index.html') {
        let html = body.toString('utf8')
        if (options.bare?.includes(mount)) html = html.replace(/\s*<meta name="atlas-build"[^>]*>/, '')
        else if (v) html = rename(html.replace(/<meta name="atlas-build" content="[0-9a-f]+"/, `<meta name="atlas-build" content="${v}"`), v)
        body = html
      } else if (rel === 'sw.js' && v) {
        body = rename(body.toString('utf8').replace(/const BUILD_ID = "[0-9a-f]+"/, `const BUILD_ID = "${v}"`), v)
      } else if (rel === 'manifest.webmanifest' && v) {
        body = body.toString('utf8').replace('"name": "Atlas Lite"', `"name": "Atlas Lite ${v}"`)
      }
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache', ...forged?.headers })
      res.end(body)
    } catch {
      res.writeHead(404).end()
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://localhost:${(server.address() as AddressInfo).port}`
  return {
    origin,
    url: (mount = '/') => `${origin}${mount}#/`,
    entry: renamed[0],
    hits: (rel: string) => hits.get(rel) ?? 0,
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

test('offline: com a rede desligada o app abre inteiro, inclusive as telas carregadas sob demanda', async ({ context, page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))

  const build = await openControlled(page, '/#/')
  expect(build, 'o build marca o index.html com a versão').toMatch(/^[0-9a-f]{12}$/)
  expect(await controllerVersion(page), 'o service worker é da mesma versão do documento').toBe(build)
  expect(await cacheNames(page)).toContain(shellCache('/', build))

  // o pré-cache tem o app shell inteiro: documento, JS, CSS, fontes e ícones, só do próprio site
  const cached = await page.evaluate(async (name) => {
    const cache = await caches.open(name)
    return (await cache.keys()).map((request) => new URL(request.url).pathname)
  }, shellCache('/', build))
  expect(cached).toContain('/index.html')
  expect(cached).toContain('/manifest.webmanifest')
  expect(cached.some((p) => /^\/assets\/index-.+\.css$/.test(p))).toBe(true)
  expect(cached.some((p) => /^\/assets\/SettingsPage-.+\.js$/.test(p))).toBe(true)
  expect(cached.some((p) => /^\/assets\/sora-.+\.woff2$/.test(p))).toBe(true)
  expect(cached.filter((p) => p.startsWith('/figuras/')), 'figuras ficam fora do pré-cache').toEqual([])

  await openOffline(context, page)
  await heading(page, /.+/).waitFor()
  expect(await documentBuild(page)).toBe(build)

  for (const [route, title] of [
    ['/#/configuracoes', /.+/],
    ['/#/treinar', 'Banco olímpico'],
    ['/#/evolucao', 'Progresso'],
    ['/#/semana', 'Semana'],
  ] as const) {
    await page.goto(route)
    await expect(heading(page, title), `${route} abre offline`).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Falha ao carregar a tela' })).toHaveCount(0)
  }
  expect(errors).toEqual([])
})

test('atualização: versão nova instala em espera, o aviso troca a versão e recarrega; o cache anterior fica', async ({ page }) => {
  let next: string | null = null
  const site = await serveSite({ version: () => next })
  try {
    const build = await openControlled(page, site.url())

    next = 'feedfacecafe'
    expect(await checkForUpdate(page)).toBe('waiting')
    await expect(updateToast(page)).toBeVisible()
    // enquanto o aviso não é tocado, a versão antiga continua no controle (a nova espera)
    expect(await controllerVersion(page)).toBe(build)

    await acceptUpdate(page)
    expect(await controllerVersion(page), 'a página recarregou servida pela versão nova').toBe(next)
    expect(await documentBuild(page), 'o documento recarregado é da versão nova').toBe(next)
    const names = await cacheNames(page)
    expect(names).toContain(shellCache('/', next))
    expect(names, 'o cache da versão anterior fica até a próxima troca').toContain(shellCache('/', build))
  } finally {
    await site.close()
  }
})

test('atualização: aviso ignorado, a versão em espera assume na próxima abertura do app', async ({ browser }) => {
  let next: string | null = null
  const site = await serveSite({ version: () => next })
  const context = await browser.newContext({ serviceWorkers: 'allow' })
  try {
    const page = await context.newPage()
    await openControlled(page, site.url())
    next = 'c0ffee00beef'
    expect(await checkForUpdate(page)).toBe('waiting')
    await expect(updateToast(page)).toBeVisible()
    // fecha o app sem tocar no aviso e abre de novo
    await page.close()
    const reopened = await context.newPage()
    await reopened.goto(site.url())
    await heading(reopened, /.+/).waitFor()
    await expect.poll(() => controllerVersion(reopened)).toBe(next)
    await expect(updateToast(reopened)).toHaveCount(0)
  } finally {
    await context.close()
    await site.close()
  }
})

// o HTML da SPA no URL do JS de entrada da versão nova, com 200: com o tipo de HTML, com um tipo que só parece JS
// ("text/javascript+html", que o navegador recusa para módulos) e com dois cabeçalhos Content-Type (o navegador usa o
// último, text/html). Com max-age, para a resposta recusada ficar no cache HTTP: a tentativa seguinte tem de consultar
// o servidor de novo
const POISONED_TYPES: { label: string; contentType: string | string[] }[] = [
  { label: 'text/html', contentType: 'text/html; charset=utf-8' },
  { label: 'text/javascript+html', contentType: 'text/javascript+html' },
  { label: 'dois Content-Type (JS e depois HTML)', contentType: ['text/javascript; charset=utf-8', 'text/html'] },
]
for (const { label, contentType } of POISONED_TYPES) {
  test(`pré-cache: HTML com 200 e ${label} no lugar de um JS derruba a instalação; corrigido, a versão entra inteira`, async ({ page }) => {
    let next: string | null = null
    let poisoned = false
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    const site = await serveSite({
      version: () => next,
      forge: (rel) =>
        poisoned && next && rel === site.entry.replace(/\.js$/, `-${next}.js`)
          ? { headers: { 'content-type': contentType, 'cache-control': 'public, max-age=3600' }, body: '<!doctype html><html></html>' }
          : undefined,
    })
    try {
      const build = await openControlled(page, site.url())

      next = 'badc0debadc0'
      poisoned = true
      expect(await checkForUpdate(page), 'a instalação com o JS trocado por HTML é recusada').toBe('none')
      await expect(updateToast(page)).toHaveCount(0)
      expect(await cacheNames(page), 'instalação recusada não deixa cache pela metade').not.toContain(shellCache('/', next))
      expect(await controllerVersion(page)).toBe(build)

      // servidor corrigido: a mesma versão instala (sem reaproveitar a resposta recusada) e entra com o JS certo
      poisoned = false
      expect(await checkForUpdate(page)).toBe('waiting')
      await acceptUpdate(page)
      expect(await controllerVersion(page)).toBe(next)
      expect(await documentBuild(page)).toBe(next)
      await page.evaluate(() => (location.hash = '#/configuracoes'))
      await expect(heading(page, /.+/)).toBeVisible()
      expect(errors).toEqual([])
    } finally {
      await site.close()
    }
  })
}

test('pré-cache: vírgula entre aspas num parâmetro do Content-Type não é cabeçalho repetido; a versão instala', async ({ page }) => {
  let next: string | null = null
  const entry = readFileSync(path.join(DIST, assetNamed('index-')))
  const site = await serveSite({
    version: () => next,
    // um único cabeçalho, válido: text/javascript com um parâmetro que tem vírgula entre aspas
    forge: (rel) =>
      next && rel === site.entry.replace(/\.js$/, `-${next}.js`)
        ? { headers: { 'content-type': 'text/javascript; charset=utf-8; note="a,b"' }, body: entry }
        : undefined,
  })
  try {
    await openControlled(page, site.url())
    next = 'c0aa0aa0aa0a'
    expect(await checkForUpdate(page), 'o JS com o parâmetro entre aspas é aceito').toBe('waiting')
    await acceptUpdate(page)
    expect(await controllerVersion(page)).toBe(next)
    await page.evaluate(() => (location.hash = '#/configuracoes'))
    await expect(heading(page, /.+/)).toBeVisible()
  } finally {
    await site.close()
  }
})

test('aba antiga: depois de duas versões ativadas por outra aba, a tela sob demanda ainda abre offline', async ({ context, page }) => {
  let next: string | null = null
  const site = await serveSite({ version: () => next })
  try {
    // aba A: aberta na versão do build, sem nunca ter aberto a Semana
    const build = await openControlled(page, site.url())
    const other = await context.newPage()
    await openControlled(other, site.url())

    for (const version of ['b0b0b0b0b0b0', 'c1c1c1c1c1c1']) {
      next = version
      expect(await checkForUpdate(other)).toBe('waiting')
      await acceptUpdate(other)
      expect(await controllerVersion(other)).toBe(version)
    }
    // a aba A não recarregou sozinha: continua no documento da versão do build
    expect(await documentBuild(page)).toBe(build)
    expect(await cacheNames(page), 'o cache que a aba A usa fica enquanto ela estiver aberta').toContain(shellCache('/', build))

    await context.setOffline(true)
    await page.evaluate(() => (location.hash = '#/semana'))
    await expect(heading(page, 'Semana')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Falha ao carregar a tela' })).toHaveCount(0)
  } finally {
    await site.close()
  }
})

test('manifest: a versão nova serve o manifest dela, não o da versão anterior', async ({ page }) => {
  let next: string | null = null
  const site = await serveSite({ version: () => next })
  try {
    await openControlled(page, site.url())
    next = 'aaaa1111bbbb'
    expect(await checkForUpdate(page)).toBe('waiting')
    await acceptUpdate(page)
    expect(await controllerVersion(page)).toBe(next)
    const names = await page.evaluate(async () => {
      const read = async () => ((await (await fetch('manifest.webmanifest')).json()) as { name: string }).name
      return [await read(), await read()]
    })
    expect(names).toEqual([`Atlas Lite ${next}`, `Atlas Lite ${next}`])
  } finally {
    await site.close()
  }
})

test('escopo: cópias do Atlas em pastas da mesma origem não apagam o cache nem o registro uma da outra', async ({ context, page }) => {
  const site = await serveSite({
    mounts: ['/atlas/', '/preview/', '/dev/'],
    version: (mount) => (mount === '/preview/' ? 'dddd2222eeee' : null),
    bare: ['/dev/'],
  })
  try {
    const build = await openControlled(page, site.url('/atlas/'))
    const preview = await context.newPage()
    await openControlled(preview, site.url('/preview/'))
    const names = await cacheNames(page)
    expect(names, 'a ativação em /preview/ não apaga o cache de /atlas/').toContain(shellCache('/atlas/', build))
    expect(names).toContain(shellCache('/preview/', 'dddd2222eeee'))

    // cópia sem a marca de versão (dev): remove só o registro da própria pasta (que não existe)
    const dev = await context.newPage()
    await dev.goto(site.url('/dev/'))
    await heading(dev, /.+/).waitFor()
    await dev.waitForLoadState('load')
    await dev.waitForTimeout(1000)
    const scopes = await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map((reg) => new URL(reg.scope).pathname).sort())
    expect(scopes).toEqual(['/atlas/', '/preview/'])

    await openOffline(context, page)
    await heading(page, /.+/).waitFor()
    await page.evaluate(() => (location.hash = '#/configuracoes'))
    await expect(heading(page, /.+/)).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Falha ao carregar a tela' })).toHaveCount(0)
  } finally {
    await site.close()
  }
})

test('autorreparo: com o cache da versão apagado, abrir online repõe o pré-cache e o offline volta a funcionar', async ({ context, page }) => {
  const site = await serveSite()
  try {
    const build = await openControlled(page, site.url())
    const name = shellCache('/', build)
    expect(await page.evaluate((n) => caches.delete(n), name)).toBe(true)

    await page.reload()
    await heading(page, /.+/).waitFor()
    await expect
      .poll(() =>
        page.evaluate(async (n) => {
          const cache = await caches.open(n)
          const paths = (await cache.keys()).map((request) => new URL(request.url).pathname)
          return paths.includes('/index.html') && paths.some((p) => /^\/assets\/SettingsPage-.+\.js$/.test(p))
        }, name),
      )
      .toBe(true)

    await openOffline(context, page)
    await heading(page, /.+/).waitFor()
    await page.evaluate(() => (location.hash = '#/configuracoes'))
    await expect(heading(page, /.+/)).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Falha ao carregar a tela' })).toHaveCount(0)
  } finally {
    await site.close()
  }
})

test('figuras: a vista online numa versão abre offline depois que a versão nova assume', async ({ context, page }) => {
  const figure = FIGURE
  const loadFigure = () =>
    page.evaluate(async (url) => {
      try {
        const res = await fetch(url)
        return res.status
      } catch {
        return 0
      }
    }, figure)
  let next: string | null = null
  const site = await serveSite({ version: () => next })
  try {
    await openControlled(page, site.url())
    expect(await loadFigure(), 'figura vista online (guardada no cache desta versão)').toBe(200)

    next = 'f1f1f1f1f1f1'
    expect(await checkForUpdate(page)).toBe('waiting')
    await acceptUpdate(page)
    expect(await controllerVersion(page)).toBe(next)

    await context.setOffline(true)
    expect(await loadFigure(), 'offline, a figura sai do cache da versão anterior').toBe(200)
  } finally {
    await site.close()
  }
})

/** Pede a figura pela página: status e tamanho (0 se o pedido falhar). */
const loadFigureFrom = (page: Page) =>
  page.evaluate(async (url) => {
    try {
      const res = await fetch(url)
      return { status: res.status, size: (await res.blob()).size }
    } catch {
      return { status: 0, size: 0 }
    }
  }, FIGURE)

/** Tamanho da figura guardada num cache (0 se não estiver lá). */
const cachedFigureSize = (page: Page, name: string) =>
  page.evaluate(
    async ([n, url]) => {
      const res = await (await caches.open(n)).match(url)
      return res ? (await res.blob()).size : 0
    },
    [name, FIGURE] as const,
  )

test('figuras: sem a figura na versão ativa, vale a cópia da versão retida mais nova, não a mais velha', async ({ context, page }) => {
  expect(FIGURE_V2.length).not.toBe(FIGURE_V1_SIZE)
  let next: string | null = null
  const site = await serveSite({
    version: () => next,
    forge: (rel) => (rel === FIGURE && next ? { headers: { 'content-type': 'image/png' }, body: FIGURE_V2 } : undefined),
  })
  try {
    // aba A fica aberta na versão do build (o cache de A fica retido); a outra aba vê a figura em A
    const build = await openControlled(page, site.url())
    const other = await context.newPage()
    await openControlled(other, site.url())
    expect((await loadFigureFrom(other)).size).toBe(FIGURE_V1_SIZE)

    // B publica a figura atualizada; aberta online em B, a cópia nova vai para o cache de B
    next = 'b3b3b3b3b3b3'
    expect(await checkForUpdate(other)).toBe('waiting')
    await acceptUpdate(other)
    await loadFigureFrom(other)
    await expect.poll(() => cachedFigureSize(other, shellCache('/', next!))).toBe(FIGURE_V2.length)

    // C não tem a figura; A (aba aberta) e B (anterior) ficam retidos
    next = 'c3c3c3c3c3c3'
    expect(await checkForUpdate(other)).toBe('waiting')
    await acceptUpdate(other)
    expect(await cacheNames(other)).toEqual(expect.arrayContaining([shellCache('/', build), shellCache('/', 'b3b3b3b3b3b3')]))

    await context.setOffline(true)
    expect(await loadFigureFrom(other), 'offline, a figura sai de B (mais nova), não de A').toEqual({ status: 200, size: FIGURE_V2.length })
  } finally {
    await site.close()
  }
})

test('figuras: a servida offline de uma versão anterior passa para o cache ativo e sobrevive à limpeza seguinte', async ({ context, page }) => {
  let next: string | null = null
  const site = await serveSite({ version: () => next })
  try {
    const build = await openControlled(page, site.url())
    expect((await loadFigureFrom(page)).status, 'figura vista online em A').toBe(200)

    // atualiza para B (a aba recarrega: nenhuma aba fica em A) e reabre a figura offline: vem do cache de A
    next = 'b4b4b4b4b4b4'
    expect(await checkForUpdate(page)).toBe('waiting')
    await acceptUpdate(page)
    await context.setOffline(true)
    expect((await loadFigureFrom(page)).status).toBe(200)
    await expect.poll(() => cachedFigureSize(page, shellCache('/', next!)), 'a cópia passa para o cache de B').toBe(FIGURE_V1_SIZE)

    // C ativa: A sai (nenhuma aba o usa); B fica como anterior
    await context.setOffline(false)
    next = 'c4c4c4c4c4c4'
    expect(await checkForUpdate(page)).toBe('waiting')
    await acceptUpdate(page)
    expect(await cacheNames(page)).not.toContain(shellCache('/', build))

    await context.setOffline(true)
    expect((await loadFigureFrom(page)).status, 'offline em C, a figura ainda abre (cópia promovida em B)').toBe(200)
  } finally {
    await site.close()
  }
})

test('figuras: a promoção da cópia antiga não passa por cima da resposta da rede gravada por outra aba', async ({ context, page }) => {
  let next: string | null = null
  // o primeiro pedido da figura na versão nova fica travado até `release`; depois a conexão cai
  let holdNext = false
  let release: () => void = () => {}
  const site = await serveSite({
    version: () => next,
    forge: (rel) => (rel === FIGURE && next ? { headers: { 'content-type': 'image/png' }, body: FIGURE_V2 } : undefined),
    hold: (rel) => {
      if (rel !== FIGURE || !holdNext) return undefined
      holdNext = false
      return new Promise<'abort'>((resolve) => (release = () => resolve('abort')))
    },
  })
  // pede a figura sem cache HTTP (cada revalidação vai ao servidor, sem esperar a outra)
  const fetchFigure = (p: Page) =>
    p.evaluate(async (url) => {
      try {
        const res = await fetch(url, { cache: 'no-store' })
        return { status: res.status, size: (await res.blob()).size }
      } catch {
        return { status: 0, size: 0 }
      }
    }, FIGURE)
  try {
    // figura guardada em A; B publica a figura atualizada no mesmo URL
    await openControlled(page, site.url())
    expect((await fetchFigure(page)).size).toBe(FIGURE_V1_SIZE)
    next = 'b5b5b5b5b5b5'
    expect(await checkForUpdate(page)).toBe('waiting')
    await acceptUpdate(page)
    const name = shellCache('/', next)

    // 1ª aba: a figura sai de A (emprestada) e a revalidação fica travada no servidor
    holdNext = true
    const before = site.hits(FIGURE)
    expect((await fetchFigure(page)).size).toBe(FIGURE_V1_SIZE)
    await expect.poll(() => site.hits(FIGURE)).toBeGreaterThan(before)

    // 2ª aba: a mesma figura; a revalidação dela grava a resposta nova em B
    const other = await context.newPage()
    await openControlled(other, site.url())
    await fetchFigure(other)
    await expect.poll(() => cachedFigureSize(other, name)).toBe(FIGURE_V2.length)

    // a revalidação da 1ª aba cai: a promoção da cópia de A não pode substituir a resposta da rede
    release()
    await page.waitForTimeout(800)
    expect(await cachedFigureSize(page, name), 'o cache de B guarda a resposta da rede').toBe(FIGURE_V2.length)
    await context.setOffline(true)
    expect(await fetchFigure(page)).toEqual({ status: 200, size: FIGURE_V2.length })
  } finally {
    release()
    await site.close()
  }
})

test('index.html: um GET comum que traz o documento de outro deploy não entra no cache desta versão', async ({ context, page }) => {
  let next: string | null = null
  const site = await serveSite({ version: () => next })
  try {
    const build = await openControlled(page, site.url())
    // deploy novo publicado, ainda sem a versão nova instalada: a página pede o index.html por fetch
    next = '1dc1dc1dc1dc'
    const before = site.hits('index.html')
    await page.evaluate(() => fetch('index.html').then((res) => res.text()))
    // espera a revalidação em segundo plano chegar ao servidor (e a gravação, se houvesse, terminar)
    await expect.poll(() => site.hits('index.html')).toBeGreaterThan(before)
    await page.waitForTimeout(500)
    const cachedBuild = await page.evaluate(async (name) => {
      const res = await (await caches.open(name)).match('index.html')
      return (await res?.text())?.match(/name="atlas-build" content="([0-9a-f]+)"/)?.[1] ?? null
    }, shellCache('/', build))
    expect(cachedBuild, 'o cache da versão guarda só o documento dela').toBe(build)

    await openOffline(context, page)
    await heading(page, /.+/).waitFor()
    expect(await documentBuild(page)).toBe(build)
  } finally {
    await site.close()
  }
})

test('rollback recusado: reinstalar a versão de uma aba antiga e falhar não apaga o cache que ela usa', async ({ context, page }) => {
  let next: string | null = null
  let poisonManifest = false
  const site = await serveSite({
    version: () => next,
    forge: (rel) => (poisonManifest && rel === 'manifest.webmanifest' ? { headers: { 'content-type': 'text/html; charset=utf-8' }, body: '<!doctype html><html></html>' } : undefined),
  })
  try {
    // aba A na versão do build; outra aba ativa a versão B
    const build = await openControlled(page, site.url())
    const other = await context.newPage()
    await openControlled(other, site.url())
    next = 'b2b2b2b2b2b2'
    expect(await checkForUpdate(other)).toBe('waiting')
    await acceptUpdate(other)
    expect(await controllerVersion(other)).toBe(next)

    // falta um arquivo no cache de A, e o servidor volta para A (rollback) mas responde HTML no URL do manifest
    expect(await page.evaluate((n) => caches.open(n).then((cache) => cache.delete('manifest.webmanifest')), shellCache('/', build))).toBe(true)
    next = null
    poisonManifest = true
    expect(await checkForUpdate(other), 'a reinstalação de A com o manifest trocado por HTML é recusada').toBe('none')
    expect(await cacheNames(page), 'o cache que a aba A usa continua lá').toContain(shellCache('/', build))

    await context.setOffline(true)
    await page.evaluate(() => (location.hash = '#/semana'))
    await expect(heading(page, 'Semana')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Falha ao carregar a tela' })).toHaveCount(0)
  } finally {
    await site.close()
  }
})

test('escopo: a pasta /atlas/:lab/ não perde o cache quando a versão de /atlas/ ativa', async ({ context, page }) => {
  const site = await serveSite({ mounts: ['/atlas/:lab/', '/atlas/'], version: (mount) => (mount === '/atlas/:lab/' ? 'aaaabbbbcccc' : null) })
  try {
    await openControlled(page, site.url('/atlas/:lab/'))
    expect(await cacheNames(page)).toContain(shellCache('/atlas/:lab/', 'aaaabbbbcccc'))
    const atlas = await context.newPage()
    const build = await openControlled(atlas, site.url('/atlas/'))
    const names = await cacheNames(page)
    expect(names).toContain(shellCache('/atlas/', build))
    expect(names, 'a ativação em /atlas/ não apaga o cache de /atlas/:lab/').toContain(shellCache('/atlas/:lab/', 'aaaabbbbcccc'))

    await openOffline(context, page)
    await heading(page, /.+/).waitFor()
    await page.evaluate(() => (location.hash = '#/configuracoes'))
    await expect(heading(page, /.+/)).toBeVisible()
  } finally {
    await site.close()
  }
})

test('gravação no cache recusada (Vary: *) não derruba a resposta que o servidor deu', async ({ page }) => {
  const figure = FIGURE
  const site = await serveSite({ forge: (rel) => (rel === figure ? { headers: { vary: '*' } } : undefined) })
  try {
    await openControlled(page, site.url())
    const result = await page.evaluate(async (url) => {
      const res = await fetch(url)
      return { status: res.status, size: (await res.blob()).size }
    }, figure)
    expect(result.status).toBe(200)
    expect(result.size).toBeGreaterThan(0)
  } finally {
    await site.close()
  }
})

test('APK (Capacitor): nenhum service worker é registrado e o app abre igual', async ({ page }) => {
  await page.addInitScript(() => {
    ;(window as unknown as { Capacitor: unknown }).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' }
  })
  await page.goto('/#/')
  await heading(page, /.+/).waitFor()
  await page.waitForLoadState('load')
  // o registro do site aconteceria logo depois do load: dá folga e confere que não houve nenhum
  await page.waitForTimeout(1500)
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0)
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull()
})
