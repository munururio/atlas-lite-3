import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'

// Service worker (README-apk.md, "Offline"): o resto da suíte roda com ele bloqueado (playwright.config.ts).
test.use({ serviceWorkers: 'allow' })

const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name, level: 1 })
const documentBuild = (page: Page) => page.locator('meta[name="atlas-build"]').getAttribute('content')

/** Espera o service worker instalar, ativar e assumir a página. */
async function waitForControl(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }))
    }
  })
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

async function openOffline(context: BrowserContext, page: Page) {
  await context.setOffline(true)
  await page.reload()
}

test('offline: com a rede desligada o app abre inteiro, inclusive as telas carregadas sob demanda', async ({ context, page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))

  await page.goto('/#/')
  await heading(page, /.+/).waitFor()
  await waitForControl(page)

  const build = await documentBuild(page)
  expect(build, 'o build marca o index.html com a versão').toMatch(/^[0-9a-f]{12}$/)
  expect(await controllerVersion(page), 'o service worker é da mesma versão do documento').toBe(build)
  expect(await cacheNames(page)).toContain(`atlas-shell-${build}`)

  // o pré-cache tem o app shell inteiro: documento, JS, CSS, fontes e ícones, só do próprio site
  const cached = await page.evaluate(async (name) => {
    const cache = await caches.open(name)
    return (await cache.keys()).map((request) => new URL(request.url).pathname)
  }, `atlas-shell-${build}`)
  expect(cached).toContain('/index.html')
  expect(cached).toContain('/manifest.webmanifest')
  expect(cached.some((path) => /^\/assets\/index-.+\.css$/.test(path))).toBe(true)
  expect(cached.some((path) => /^\/assets\/SettingsPage-.+\.js$/.test(path))).toBe(true)
  expect(cached.some((path) => /^\/assets\/sora-.+\.woff2$/.test(path))).toBe(true)
  expect(cached.filter((path) => path.startsWith('/figuras/')), 'figuras ficam fora do pré-cache').toEqual([])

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

// "Publicar" uma versão nova pede trocar o sw.js servido, e o pedido de atualização do service worker não passa por
// context.route. Por isso este teste serve o dist/ (que o webServer acabou de gerar) num servidor próprio, mínimo,
// em que o sw.js pode ser trocado.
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

/** Serve o dist/; com `next()` definido, "publica" a versão `next()`: o sw.js e a marca do index.html mudam juntos. */
async function serveDist(next: () => string | null) {
  const publish = (source: string, pattern: RegExp, replacement: (id: string) => string) => {
    const id = next()
    return id ? source.replace(pattern, replacement(id)) : source
  }
  const server: Server = createServer(async (req, res) => {
    const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)
    const file = path.join(DIST, pathname === '/' ? 'index.html' : pathname)
    if (!file.startsWith(DIST + path.sep)) return void res.writeHead(403).end()
    try {
      let body: Buffer | string = await readFile(file)
      if (pathname === '/sw.js') body = publish(body.toString('utf8'), /const BUILD_ID = "[0-9a-f]+"/, (id) => `const BUILD_ID = "${id}"`)
      if (pathname === '/' || pathname === '/index.html') {
        body = publish(body.toString('utf8'), /<meta name="atlas-build" content="[0-9a-f]+"/, (id) => `<meta name="atlas-build" content="${id}"`)
      }
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' })
      res.end(body)
    } catch {
      res.writeHead(404).end()
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { url: `http://localhost:${(server.address() as AddressInfo).port}/`, close: () => new Promise((resolve) => server.close(resolve)) }
}

test('atualização: versão nova instala em espera, o aviso troca a versão e recarrega; o cache anterior fica', async ({ page }) => {
  let nextBuild: string | null = null
  const site = await serveDist(() => nextBuild)
  try {
    await page.goto(`${site.url}#/`)
    await heading(page, /.+/).waitFor()
    await waitForControl(page)
    const build = (await documentBuild(page))!

    // publica uma "versão nova": outro BUILD_ID no sw.js e no index.html (o resto do app shell é o mesmo)
    nextBuild = 'feedfacecafe'
    await page.evaluate(() => {
      ;(window as unknown as { marcador: boolean }).marcador = true
    })
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.update())

    const toast = page.getByRole('status').filter({ hasText: 'Versão nova do Atlas pronta.' })
    await expect(toast).toBeVisible()
    // enquanto o aviso não é tocado, a versão antiga continua no controle (a nova espera)
    expect(await controllerVersion(page)).toBe(build)
    expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.waiting?.state)).toBe('installed')

    await toast.getByRole('button', { name: 'Atualizar' }).click()
    await page.waitForFunction(() => !(window as unknown as { marcador?: boolean }).marcador)
    await heading(page, /.+/).waitFor()
    expect(await controllerVersion(page), 'a página recarregou servida pela versão nova').toBe(nextBuild)
    expect(await documentBuild(page), 'o documento recarregado é da versão nova').toBe(nextBuild)

    const names = await cacheNames(page)
    expect(names).toContain(`atlas-shell-${nextBuild}`)
    expect(names, 'o cache da versão anterior fica até a próxima troca').toContain(`atlas-shell-${build}`)
  } finally {
    await site.close()
  }
})

test('atualização: aviso ignorado, a versão em espera assume na próxima abertura do app', async ({ browser }) => {
  let nextBuild: string | null = null
  const site = await serveDist(() => nextBuild)
  const context = await browser.newContext({ serviceWorkers: 'allow' })
  try {
    const page = await context.newPage()
    await page.goto(`${site.url}#/`)
    await heading(page, /.+/).waitFor()
    await waitForControl(page)

    nextBuild = 'c0ffee00beef'
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.update())
    await expect(page.getByRole('status').filter({ hasText: 'Versão nova do Atlas pronta.' })).toBeVisible()
    // fecha o app sem tocar no aviso e abre de novo
    await page.close()
    const reopened = await context.newPage()
    await reopened.goto(`${site.url}#/`)
    await heading(reopened, /.+/).waitFor()
    await expect.poll(() => controllerVersion(reopened)).toBe(nextBuild)
    await expect(reopened.getByRole('status').filter({ hasText: 'Versão nova do Atlas pronta.' })).toHaveCount(0)
  } finally {
    await context.close()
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
