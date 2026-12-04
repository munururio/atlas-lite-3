// Gera os ícones PNG do manifest (public/icons/) sem dependências: desenha o mesmo
// desenho do favicon.svg (órbita + ponto) com a paleta atual do app e codifica o PNG à mão
// (zlib do Node + CRC32). Rodar de novo só quando o desenho ou as cores mudarem:
//   npm run pwa:icons
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'icons')

// paleta de src/index.css: fundo noite índigo, órbita brasa, ponto âmbar
const BG = [0x17, 0x14, 0x2a]
const ORBIT = [0xff, 0x7a, 0x33]
const DOT = [0xff, 0xc9, 0x4a]

// ---- desenho em coordenadas do favicon (caixa 64×64) ----

function roundedRectCoverage(x, y, size, radius) {
  // dentro do quadrado de cantos arredondados?
  const qx = Math.abs(x - size / 2) - (size / 2 - radius)
  const qy = Math.abs(y - size / 2) - (size / 2 - radius)
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius
  return outside <= 0
}

function onEllipseStroke(x, y, cx, cy, rx, ry, width) {
  // distância aproximada ao contorno da elipse: F / |∇F|
  const dx = x - cx
  const dy = y - cy
  const f = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) - 1
  const gx = (2 * dx) / (rx * rx)
  const gy = (2 * dy) / (ry * ry)
  const g = Math.hypot(gx, gy) || 1
  return Math.abs(f / g) <= width / 2
}

function inCircle(x, y, cx, cy, r) {
  return Math.hypot(x - cx, y - cy) <= r
}

/**
 * Cor (RGBA) de um ponto do ícone. `maskable`: fundo de borda a borda e desenho reduzido à
 * zona segura (círculo central de 80 %), para o Android recortar no formato que quiser.
 */
function sample(u, v, maskable) {
  // u, v em [0, 64)
  if (!maskable && !roundedRectCoverage(u, v, 64, 14)) return [0, 0, 0, 0]
  // na versão maskable o desenho encolhe para 70 % em torno do centro
  const s = maskable ? 0.7 : 1
  const x = 32 + (u - 32) / s
  const y = 32 + (v - 32) / s
  if (inCircle(x, y, 46, 44, 4)) return [...DOT, 255]
  if (onEllipseStroke(x, y, 32, 34, 20, 8, 5)) return [...ORBIT, 255]
  return [...BG, 255]
}

function render(size, maskable) {
  const SS = 4 // supersampling 4×4 para bordas suaves
  const rgba = Buffer.alloc(size * size * 4)
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const u = ((px + (sx + 0.5) / SS) / size) * 64
          const v = ((py + (sy + 0.5) / SS) / size) * 64
          const [cr, cg, cb, ca] = sample(u, v, maskable)
          // média pré-multiplicada pelo alfa
          r += cr * ca; g += cg * ca; b += cb * ca; a += ca
        }
      }
      const i = (py * size + px) * 4
      if (a > 0) {
        rgba[i] = Math.round(r / a)
        rgba[i + 1] = Math.round(g / a)
        rgba[i + 2] = Math.round(b / a)
      }
      rgba[i + 3] = Math.round(a / (SS * SS))
    }
  }
  return rgba
}

// ---- codificação PNG (RGBA 8 bits, sem entrelaçamento) ----

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(buf) {
  let c = 0xffffffff
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // profundidade
  ihdr[9] = 6 // RGBA
  // compressão, filtro e entrelaçamento: 0
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0 // filtro "none" por linha
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const ICONS = [
  { file: 'icon-192.png', size: 192, maskable: false },
  { file: 'icon-512.png', size: 512, maskable: false },
  { file: 'icon-maskable-512.png', size: 512, maskable: true },
]

mkdirSync(OUT, { recursive: true })
for (const { file, size, maskable } of ICONS) {
  const png = encodePng(size, render(size, maskable))
  writeFileSync(join(OUT, file), png)
  console.log(`public/icons/${file}  ${size}×${size}  ${png.length} bytes`)
}
