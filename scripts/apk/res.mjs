// Recursos nativos do APK (README-apk.md): ícone do launcher e splash com o mascote
// (scripts/pwa/mascote.mjs), desenhados em cada densidade direto do vetor, sem dependências.
// A pasta android/ não vai para o repositório, então isto roda na máquina de quem builda,
// depois do `npx cap add android`; o `npm run apk:sync` já chama no fim:
//   npm run apk:assets
// Pode rodar quantas vezes quiser: sobrescreve os mesmos arquivos e o ajuste do styles.xml
// não se repete.
//
// O que escreve em android/app/src/main/res/:
//   mipmap-*/ic_launcher.png             ícone legado (Android 7), quadrado arredondado, 48 dp
//   mipmap-*/ic_launcher_round.png       ícone redondo legado, 48 dp
//   mipmap-*/ic_launcher_foreground.png  ícone adaptive (Android 8+): mascote, 108 dp
//   mipmap-*/ic_launcher_background.png  ícone adaptive: fundo noite, 108 dp
//   mipmap-*/ic_launcher_monochrome.png  ícone temático do Android 13+ (silhueta do planeta
//                                        com o anel, de uma cor só, sem rosto)
//   mipmap-anydpi-v26/ic_launcher*.xml   liga as três camadas acima
//   values/ic_launcher_background.xml    cor de fundo do ícone (noite)
//   drawable-*/splash_icon.png           ícone do splash, 288 dp (Android 12+ e, pelo compat do
//                                        AndroidX, Android 7 a 11: o mesmo desenho nos dois)
//   drawable*/splash.png                 imagem cheia (retrato/paisagem) que o plugin
//                                        @capacitor/splash-screen só usa no caminho de reserva;
//                                        substitui a do template, que tem o logo do Capacitor
//   values/atlas_splash.xml              cor do splash (noite)
//   values/styles.xml                    o tema de abertura passa a usar a cor e o ícone acima e
//                                        perde o android:background do template (abaixo)
//
// Como o splash aparece (Capacitor 8.6.3, plugin 8.0.2, androidx core-splashscreen 1.2.0):
// - Android 12+: o sistema desenha windowSplashScreenBackground com o ícone de 288 dp
//   recortado no círculo de 192 dp.
// - Android 7 a 11: o Theme.SplashScreen põe como android:windowBackground o
//   compat_splash_screen_no_icon_background do AndroidX (drawable-v23): a cor de fundo, o ícone
//   de 288 dp no centro e um anel na cor de fundo que esconde o que passa do círculo de 192 dp.
//   No fim, o plugin chama installSplashScreen, e o compat põe por cima uma view com a mesma cor
//   e o mesmo ícone (MaskedDrawable de 192 dp), que some no fade.
// O template do Capacitor também põe <item name="android:background">@drawable/splash</item> no
// tema de abertura. Um android:background no tema vira o fundo de toda view sem fundo próprio,
// inclusive as da janela de abertura do Android 7 a 11, e cobriria esse windowBackground com o
// splash.png esticado. Por isso o patchStyles tira esse item: assim o Android 7 a 11 mostra o
// mesmo mascote, no mesmo tamanho e sobre a mesma noite do Android 12+.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { NOITE, scenePng } from '../pwa/mascote.mjs'
import { ADAPTIVE, CHEIO, ICONE, SPLASH } from '../pwa/icons.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const RES = join(ROOT, 'android', 'app', 'src', 'main', 'res')

const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }

// tamanhos-padrão dos splash cheios do template do Capacitor (retrato; paisagem é o inverso)
const SPLASH_PORT = {
  mdpi: [320, 480],
  hdpi: [480, 800],
  xhdpi: [720, 1280],
  xxhdpi: [960, 1600],
  xxxhdpi: [1280, 1920],
}

// splash do Android 12+: o sistema recorta o ícone de 288 dp num círculo de 192 dp; o desenho
// vai até 90 dp do centro (a ponta do anel), dentro dos 96 dp do círculo
const SPLASH_ICON = 90 / 288

const COLOR = NOITE.toUpperCase()

function write(file, data) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, data)
  console.log(`  ${relative(ROOT, file)}`)
}

const square = (px, frac, opts = {}) => scenePng({ width: px, height: px, raio: px * frac, ...opts })

function adaptiveXml() {
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- gerado por scripts/apk/res.mjs (npm run apk:assets) -->
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
    <monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>
</adaptive-icon>
`
}

const colorXml = (name) => `<?xml version="1.0" encoding="utf-8"?>
<!-- gerado por scripts/apk/res.mjs (npm run apk:assets) -->
<resources>
    <color name="${name}">${COLOR}</color>
</resources>
`

const SPLASH_ITEMS = [
  ['windowSplashScreenBackground', '@color/atlas_splash_background'],
  ['windowSplashScreenAnimatedIcon', '@drawable/splash_icon'],
]

// itens do template que saem do tema de abertura (ver o comentário no topo)
const REMOVED_ITEMS = ['android:background']

/**
 * Põe a cor e o ícone do splash no tema de abertura (AppTheme.NoActionBarLaunch, filho de
 * Theme.SplashScreen no template do Capacitor) e tira dele o android:background do template.
 * Os atributos sem "android:" são os da biblioteca androidx core-splashscreen, que os repassa à
 * API de splash do Android 12+ e os usa no compat do Android 7 a 11.
 * Idempotente: tira os itens antigos desses atributos antes de pôr os novos.
 */
export function patchStyles(xml) {
  const re = /(<style\s+name="AppTheme\.NoActionBarLaunch"[^>]*>)([\s\S]*?)(\n?\s*<\/style>)/
  const m = xml.match(re)
  if (!m) throw new Error('styles.xml sem o tema AppTheme.NoActionBarLaunch: a pasta android/ é do template do Capacitor?')
  let body = m[2]
  for (const name of [...REMOVED_ITEMS, ...SPLASH_ITEMS.map(([n]) => n)]) {
    body = body.replace(new RegExp(`\\n?[ \\t]*<item\\s+name="${name}"[^>]*>[^<]*</item>`, 'g'), '')
  }
  const indent = (body.match(/\n([ \t]+)<item/) || [, '        '])[1]
  body += SPLASH_ITEMS.map(([name, value]) => `\n${indent}<item name="${name}">${value}</item>`).join('')
  return xml.replace(re, `${m[1]}${body}${m[3]}`)
}

function main() {
  if (!existsSync(RES)) {
    console.error('android/app/src/main/res não existe. Rode antes `npx cap add android` (README-apk.md, passo 3).')
    process.exit(1)
  }
  console.log('Recursos Android do mascote:')

  for (const [dpi, d] of Object.entries(DENSITIES)) {
    const mip = join(RES, `mipmap-${dpi}`)
    const legacy = Math.round(48 * d)
    write(join(mip, 'ic_launcher.png'), square(legacy, ICONE, { mask: 'quadrado' }))
    write(join(mip, 'ic_launcher_round.png'), square(legacy, CHEIO, { mask: 'redondo' }))

    const adaptive = Math.round(108 * d)
    write(join(mip, 'ic_launcher_foreground.png'), square(adaptive, ADAPTIVE, { background: 'transparente' }))
    write(join(mip, 'ic_launcher_background.png'), square(adaptive, ADAPTIVE, { semDesenho: true }))
    write(join(mip, 'ic_launcher_monochrome.png'), square(adaptive, ADAPTIVE, { mono: true }))

    const icon = Math.round(288 * d)
    write(join(RES, `drawable-${dpi}`, 'splash_icon.png'), square(icon, SPLASH_ICON, { background: 'transparente' }))

    const [w, h] = SPLASH_PORT[dpi]
    for (const [dir, width, height] of [
      [`drawable-port-${dpi}`, w, h],
      [`drawable-land-${dpi}`, h, w],
    ]) {
      write(join(RES, dir, 'splash.png'), scenePng({ width, height, raio: Math.min(width, height) * SPLASH }))
    }
  }
  // splash sem qualificador (o template usa a paisagem mdpi)
  write(join(RES, 'drawable', 'splash.png'), scenePng({ width: 480, height: 320, raio: 320 * SPLASH }))

  write(join(RES, 'mipmap-anydpi-v26', 'ic_launcher.xml'), adaptiveXml())
  write(join(RES, 'mipmap-anydpi-v26', 'ic_launcher_round.xml'), adaptiveXml())
  write(join(RES, 'values', 'ic_launcher_background.xml'), colorXml('ic_launcher_background'))
  write(join(RES, 'values', 'atlas_splash.xml'), colorXml('atlas_splash_background'))

  const stylesFile = join(RES, 'values', 'styles.xml')
  write(stylesFile, patchStyles(readFileSync(stylesFile, 'utf8')))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
