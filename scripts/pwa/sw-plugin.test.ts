import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { computeBuildId, injectBuildMeta, renderServiceWorker, shouldPrecache } from './sw-plugin'

const template = readFileSync(new URL('./sw.template.js', import.meta.url), 'utf8')

describe('plugin do service worker', () => {
  it('pré-cacheia o app shell e deixa de fora figuras, mapas, fontes legadas e o próprio sw.js', () => {
    for (const file of ['index.html', 'assets/index-abc.js', 'assets/index-abc.css', 'assets/KaTeX_Main-Regular-x.woff2', 'favicon.svg', 'manifest.webmanifest', 'icons/icon-192.png']) {
      expect(shouldPrecache(file), file).toBe(true)
    }
    for (const file of ['sw.js', 'figuras/modelo/1.png', 'assets/index-abc.js.map', 'assets/KaTeX_Main-Regular-x.woff', 'assets/KaTeX_Main-Regular-x.ttf']) {
      expect(shouldPrecache(file), file).toBe(false)
    }
  })

  it('a versão do build depende do conteúdo, não da ordem dos arquivos', () => {
    const files = [
      { file: 'index.html', content: '<html></html>' },
      { file: 'assets/a.js', content: 'a' },
    ]
    const id = computeBuildId(files, template)
    expect(id).toMatch(/^[0-9a-f]{12}$/)
    expect(computeBuildId([...files].reverse(), template)).toBe(id)
    expect(computeBuildId([files[0], { file: 'assets/a.js', content: 'b' }], template)).not.toBe(id)
    expect(computeBuildId(files, template + '\n// molde mudou')).not.toBe(id)
  })

  it('gera o sw.js com a versão e a lista, e marca o index.html', () => {
    const sw = renderServiceWorker('abc123def456', ['index.html', 'assets/a.js'], template)
    expect(sw).toContain('const BUILD_ID = "abc123def456"')
    expect(sw).toContain('"assets/a.js"')
    expect(sw).toContain("self.addEventListener('fetch'")
    // o sw.js gerado é JavaScript válido
    expect(() => new Function(sw)).not.toThrow()

    const html = injectBuildMeta('<html><head><title>atlas.</title></head><body></body></html>', 'abc123def456')
    expect(html).toContain('<meta name="atlas-build" content="abc123def456" />')
    expect(() => injectBuildMeta('<html></html>', 'x')).toThrow()
  })

  it('o service worker não intercepta outros domínios nem métodos além de GET', () => {
    // dados (Firestore, APIs) ficam fora do service worker: a guarda tem de estar no handler de fetch
    expect(template).toMatch(/request\.method !== 'GET'\) return/)
    expect(template).toMatch(/url\.origin !== scope\.origin/)
    // nada vai para o cache sem conferir o tipo (o HTML da SPA no lugar de um JS) nem fora do escopo
    expect(template).toMatch(/const cacheable = \(url, res\) =>[\s\S]*typeMatches\(url, res\)/)
    expect(template).toMatch(/const SHELL_PREFIX = `atlas-shell:\$\{scope\.pathname\}:`/)
    // a versão nova só assume quando o app pede: skipWaiting só na resposta à mensagem SKIP_WAITING
    const calls = template.split('\n').filter((line) => line.includes('skipWaiting()'))
    expect(calls).toHaveLength(1)
    expect(calls[0]).toContain("'SKIP_WAITING'")
  })
})
