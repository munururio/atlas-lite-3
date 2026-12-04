// Gera os ícones do PWA e as artes-mestre do APK com o mascote (scripts/pwa/mascote.mjs),
// sem dependências. Rodar de novo só quando o desenho ou as cores mudarem:
//   npm run pwa:icons
// Saídas:
//   public/icons/icon-192.png, icon-512.png   ícone "any": quadrado de cantos arredondados,
//                                             mascote grande e centrado
//   public/icons/icon-maskable-512.png        "maskable": fundo de borda a borda, desenho
//                                             inteiro dentro da zona segura (círculo de 80 %)
//   public/icons/apple-touch-icon.png         180×180 opaco (o iOS arredonda os cantos)
//   public/favicon.svg                        o mesmo desenho, em vetor
//   assets/*.png                              artes-mestre do APK (README-apk.md), no formato
//                                             do @capacitor/assets: icon-only, icon-foreground,
//                                             icon-background e splash
// Os recursos nativos do Android (mipmap/drawable) saem de scripts/apk/res.mjs.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { RAIO_MAX, mascoteSvg, scenePng } from './mascote.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

// Tamanho do desenho, como fração do lado da imagem: a distância do centro do planeta ao
// ponto mais longe do desenho (a ponta do anel).
/** Ícone "any": o planeta com raio 20,5/64 do lado (o mascote preenchendo o ícone). */
export const ICONE = ((20.5 / 66) * RAIO_MAX) / 64
/** Borda a borda (maskable, apple-touch, ícone redondo): tudo dentro do círculo seguro de 40 %. */
export const CHEIO = 0.397
/** Adaptive do Android (108 dp): tudo dentro do círculo seguro de 33 dp. */
export const ADAPTIVE = 32.5 / 108
/** Splash: em relação ao menor lado da tela (igual ao splash do Android 12+: 90 dp em 360 dp). */
export const SPLASH = 0.25

function write(rel, png) {
  const file = join(ROOT, rel)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, png)
  console.log(`${rel}  ${png.length} bytes`)
}

const square = (size, frac, opts = {}) => scenePng({ width: size, height: size, raio: size * frac, ...opts })

function main() {
  // PWA
  write('public/icons/icon-192.png', square(192, ICONE, { mask: 'quadrado' }))
  write('public/icons/icon-512.png', square(512, ICONE, { mask: 'quadrado' }))
  write('public/icons/icon-maskable-512.png', square(512, CHEIO))
  write('public/icons/apple-touch-icon.png', square(180, CHEIO))

  const svg = mascoteSvg(64 * ICONE)
  writeFileSync(join(ROOT, 'public/favicon.svg'), svg)
  console.log(`public/favicon.svg  ${svg.length} bytes`)

  // artes-mestre do APK (assets/)
  write('assets/icon-only.png', square(1024, CHEIO))
  write('assets/icon-foreground.png', square(1024, ADAPTIVE, { background: 'transparente' }))
  write('assets/icon-background.png', square(1024, ADAPTIVE, { semDesenho: true }))
  write('assets/splash.png', square(2732, SPLASH))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
