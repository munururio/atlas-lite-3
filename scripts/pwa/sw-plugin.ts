import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Logger, Plugin } from 'vite'

/*
 * Plugin de build do service worker (README-apk.md, "Offline"), sem dependências.
 *
 * Depois que o Vite escreve o dist/, ele:
 *   1. lista o app shell (index.html, JS, CSS, fontes woff2, ícones, manifest);
 *   2. calcula o BUILD_ID: um hash do conteúdo desses arquivos e do molde do service worker;
 *   3. escreve dist/sw.js = constantes (BUILD_ID, PRECACHE) + scripts/pwa/sw.template.js;
 *   4. marca o index.html com <meta name="atlas-build">, que o app compara com a versão do service worker.
 * Só roda no `vite build`: em `npm run dev` não há sw.js e o app não registra nada.
 */

const TEMPLATE = fileURLToPath(new URL('./sw.template.js', import.meta.url))
export const SW_FILE = 'sw.js'
export const BUILD_META = 'atlas-build'

/**
 * O que entra no pré-cache, por caminho relativo ao dist/. Ficam de fora: o próprio sw.js; as figuras do banco
 * (~10 MB, guardadas quando aparecem na tela); os mapas de código; e as fontes .woff/.ttf, formatos antigos que o
 * KaTeX lista depois do woff2 e que nenhum navegador com service worker chega a pedir.
 */
export function shouldPrecache(file: string): boolean {
  if (file === SW_FILE) return false
  if (file.startsWith('figuras/')) return false
  return !/\.(map|woff|ttf)$/.test(file)
}

const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')

/** Hash do build: muda quando muda qualquer arquivo pré-cacheado ou o molde do service worker. */
export function computeBuildId(files: { file: string; content: Buffer | string }[], template: string): string {
  const lines = [...files]
    .sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))
    .map(({ file, content }) => `${file}\0${sha256(content)}`)
  return sha256([sha256(template), ...lines].join('\n')).slice(0, 12)
}

export function renderServiceWorker(buildId: string, precache: string[], template: string): string {
  return [
    '// Gerado por scripts/pwa/sw-plugin.ts no build. Não edite: o molde é scripts/pwa/sw.template.js.',
    `const BUILD_ID = ${JSON.stringify(buildId)}`,
    `const PRECACHE = ${JSON.stringify(precache, null, 2)}`,
    '',
    template,
  ].join('\n')
}

export function injectBuildMeta(html: string, buildId: string): string {
  const tag = `<meta name="${BUILD_META}" content="${buildId}" />`
  if (!html.includes('</head>')) throw new Error('index.html sem </head>: não há onde marcar a versão do build')
  return html.replace('</head>', `    ${tag}\n  </head>`)
}

async function listFiles(dir: string, prefix = ''): Promise<string[]> {
  const out: string[] = []
  for (const entry of await readdir(path.join(dir, prefix), { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) out.push(...(await listFiles(dir, rel)))
    else if (entry.isFile()) out.push(rel)
  }
  return out
}

export function serviceWorkerPlugin(): Plugin {
  let outDir = 'dist'
  let logger: Logger | undefined
  return {
    name: 'atlas:service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
      logger = config.logger
    },
    async writeBundle() {
      const template = await readFile(TEMPLATE, 'utf8')
      const precache = (await listFiles(outDir)).filter(shouldPrecache).sort()
      if (!precache.includes('index.html')) throw new Error('service worker: dist/index.html não encontrado')
      const files = await Promise.all(precache.map(async (file) => ({ file, content: await readFile(path.join(outDir, file)) })))
      // o hash usa o index.html antes da marca: a marca é o próprio hash
      const buildId = computeBuildId(files, template)
      const indexPath = path.join(outDir, 'index.html')
      await writeFile(indexPath, injectBuildMeta(await readFile(indexPath, 'utf8'), buildId))
      await writeFile(path.join(outDir, SW_FILE), renderServiceWorker(buildId, precache, template))
      const kb = Math.round(files.reduce((sum, f) => sum + f.content.length, 0) / 1024)
      logger?.info(`sw.js: versão ${buildId}, ${precache.length} arquivos no pré-cache (${kb} kB)`)
    },
  }
}
