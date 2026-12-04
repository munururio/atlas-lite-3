// Ícone do Atlas: o mascote da home (src/assets/mascote.svg) — planeta brasa com rostinho e
// anel lilás — sobre a noite índigo, e o rasterizador/codificador PNG que os geradores usam
// (scripts/pwa/icons.mjs para o PWA, scripts/apk/res.mjs para o Android). Sem dependências.
//
// O desenho é uma lista de formas nas coordenadas do mascote (caixa 220×220): as mesmas do
// SVG da home, sem braços, lápis, brilhinhos e sombra no chão, e com o anel um pouco mais
// justo (raio 84 em vez de 96) para o planeta ficar grande sem o anel sair da zona segura
// do maskable. A mesma lista vira o favicon (SVG) e os PNGs: cada pixel recebe a cobertura
// de cada forma pela distância com sinal até a borda, com antisserrilhado analítico.
//
// Os nomes das opções são em português de propósito: o Tailwind varre scripts/ atrás de
// classes, e um nome de classe em inglês aqui entraria no CSS do app.
import { deflateSync } from 'node:zlib'

// ---- paleta (src/index.css e src/assets/mascote.svg) ----

export const NOITE = '#17142a' // fundo noite índigo
const BRASA = '#FF7A33' // planeta
const BRASA_SOMBRA = '#E85F1C' // meia-lua de sombra do planeta
const LILAS = '#8B6CFF' // anel
const ROSA = '#FF4F7B' // bochechas
const TINTA = '#1B1730' // pupilas e sorriso
const BRANCO = '#FFFFFF'

// ---- o desenho, nas coordenadas do mascote ----

/** Centro do planeta: fica no centro de cada imagem. */
export const CENTRO = [110, 112]
const ANEL = { cx: 110, cy: 122, rx: 84, ry: 27, giro: -16, largura: 12 }
// filete de luz do anel: o mesmo arco 4,5 acima, entre x = 110 ± 0,73·rx (no mascote, 70 de 96)
const FILETE_X = ANEL.rx * 0.73
const FILETE_Y = ANEL.cy + ANEL.ry * Math.sqrt(1 - (FILETE_X / ANEL.rx) ** 2) - 4.5
const f1 = (n) => +n.toFixed(2)
const arcoAnel = (frente) =>
  `M${ANEL.cx - ANEL.rx} ${ANEL.cy}a${ANEL.rx} ${ANEL.ry} 0 0 ${frente ? 0 : 1} ${2 * ANEL.rx} 0`
const giroAnel = { graus: ANEL.giro, cx: ANEL.cx, cy: 122 }

/**
 * As formas, de trás para a frente. Tipos: 'circulo', 'elipse' (com `giro` em graus) e
 * 'caminho' (SVG com M/L/A/Q/Z, absolutos ou relativos), pintado com `cor` (preenchimento)
 * ou com `traco` + `largura` (pontas redondas). `giro` num caminho gira em torno de (cx, cy).
 * `rosto: true` marca o que sai na versão sem rosto (ícone monocromático).
 */
const FORMAS = [
  { tipo: 'caminho', d: arcoAnel(false), traco: LILAS, largura: ANEL.largura, giro: giroAnel, parte: 'anel' },
  { tipo: 'circulo', cx: 110, cy: 112, r: 66, cor: BRASA, parte: 'planeta' },
  { tipo: 'caminho', d: 'M176 112a66 66 0 0 1-121 36.5A62 62 0 0 0 160 76a66 66 0 0 1 16 36z', cor: BRASA_SOMBRA, rosto: true },
  { tipo: 'elipse', cx: 84, cy: 70, rx: 17, ry: 10, giro: -28, cor: BRANCO, opacidade: 0.35, rosto: true },
  { tipo: 'elipse', cx: 88, cy: 104, rx: 11, ry: 13, cor: BRANCO, rosto: true },
  { tipo: 'elipse', cx: 128, cy: 104, rx: 11, ry: 13, cor: BRANCO, rosto: true },
  { tipo: 'circulo', cx: 91, cy: 107, r: 6.5, cor: TINTA, rosto: true },
  { tipo: 'circulo', cx: 131, cy: 107, r: 6.5, cor: TINTA, rosto: true },
  { tipo: 'circulo', cx: 93.5, cy: 104, r: 2.2, cor: BRANCO, rosto: true },
  { tipo: 'circulo', cx: 133.5, cy: 104, r: 2.2, cor: BRANCO, rosto: true },
  { tipo: 'circulo', cx: 74, cy: 124, r: 7, cor: ROSA, opacidade: 0.55, rosto: true },
  { tipo: 'circulo', cx: 146, cy: 124, r: 7, cor: ROSA, opacidade: 0.55, rosto: true },
  { tipo: 'caminho', d: 'M100 124q10 9 20 0', traco: TINTA, largura: 4.5, rosto: true },
  { tipo: 'caminho', d: arcoAnel(true), traco: LILAS, largura: ANEL.largura, giro: giroAnel, parte: 'anel-frente' },
  {
    tipo: 'caminho',
    d: `M${f1(ANEL.cx - FILETE_X)} ${f1(FILETE_Y)}a${ANEL.rx} ${ANEL.ry} 0 0 0 ${f1(2 * FILETE_X)} 0`,
    traco: BRANCO,
    largura: 2.5,
    opacidade: 0.35,
    giro: giroAnel,
    rosto: true,
  },
]

// ---- caminhos SVG → polilinhas ----

function arcoParaPontos(x1, y1, rx, ry, phiGraus, grande, sentido, x2, y2) {
  // parametrização por centro (SVG 1.1, apêndice F.6.5)
  const phi = (phiGraus * Math.PI) / 180
  const cos = Math.cos(phi)
  const sin = Math.sin(phi)
  const dx = (x1 - x2) / 2
  const dy = (y1 - y2) / 2
  const x1p = cos * dx + sin * dy
  const y1p = -sin * dx + cos * dy
  rx = Math.abs(rx)
  ry = Math.abs(ry)
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
  if (lambda > 1) {
    rx *= Math.sqrt(lambda)
    ry *= Math.sqrt(lambda)
  }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p
  const coef = (grande !== sentido ? 1 : -1) * Math.sqrt(Math.max(0, num / den))
  const cxp = (coef * rx * y1p) / ry
  const cyp = (-coef * ry * x1p) / rx
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2
  const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
  const ux = (x1p - cxp) / rx
  const uy = (y1p - cyp) / ry
  const t1 = ang(1, 0, ux, uy)
  let dt = ang(ux, uy, (-x1p - cxp) / rx, (-y1p - cyp) / ry)
  if (!sentido && dt > 0) dt -= 2 * Math.PI
  if (sentido && dt < 0) dt += 2 * Math.PI
  const n = Math.max(8, Math.ceil(Math.abs(dt) / (Math.PI / 120)))
  const pts = []
  for (let i = 1; i <= n; i++) {
    const t = t1 + (dt * i) / n
    pts.push([cos * rx * Math.cos(t) - sin * ry * Math.sin(t) + cx, sin * rx * Math.cos(t) + cos * ry * Math.sin(t) + cy])
  }
  return pts
}

/** Achata um caminho SVG (M, L, A, Q, Z; absolutos ou relativos) em subcaminhos de pontos. */
export function caminhoParaPontos(d) {
  const tokens = d.match(/[MmLlAaQqZz]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g)
  const sub = []
  let atual = null
  let x = 0
  let y = 0
  let cmd = ''
  let i = 0
  const num = () => parseFloat(tokens[i++])
  while (i < tokens.length) {
    if (/[A-Za-z]/.test(tokens[i])) cmd = tokens[i++]
    const rel = cmd === cmd.toLowerCase()
    const C = cmd.toUpperCase()
    if (C === 'Z') {
      if (atual) atual.fechado = true
      continue
    }
    if (C === 'M') {
      x = (rel ? x : 0) + num()
      y = (rel ? y : 0) + num()
      atual = { pontos: [[x, y]], fechado: false }
      sub.push(atual)
      cmd = rel ? 'l' : 'L'
    } else if (C === 'L') {
      x = (rel ? x : 0) + num()
      y = (rel ? y : 0) + num()
      atual.pontos.push([x, y])
    } else if (C === 'A') {
      const rx = num()
      const ry = num()
      const phi = num()
      const grande = num() !== 0
      const sentido = num() !== 0
      const nx = (rel ? x : 0) + num()
      const ny = (rel ? y : 0) + num()
      atual.pontos.push(...arcoParaPontos(x, y, rx, ry, phi, grande, sentido, nx, ny))
      x = nx
      y = ny
    } else if (C === 'Q') {
      const qx = (rel ? x : 0) + num()
      const qy = (rel ? y : 0) + num()
      const nx = (rel ? x : 0) + num()
      const ny = (rel ? y : 0) + num()
      const n = 32
      for (let k = 1; k <= n; k++) {
        const t = k / n
        const a = (1 - t) * (1 - t)
        const b = 2 * (1 - t) * t
        const c = t * t
        atual.pontos.push([a * x + b * qx + c * nx, a * y + b * qy + c * ny])
      }
      x = nx
      y = ny
    } else {
      throw new Error(`caminho: comando ${cmd} não suportado`)
    }
  }
  return sub
}

function girar(pontos, giro) {
  if (!giro) return pontos
  const a = (giro.graus * Math.PI) / 180
  const c = Math.cos(a)
  const s = Math.sin(a)
  return pontos.map(([px, py]) => {
    const dx = px - giro.cx
    const dy = py - giro.cy
    return [giro.cx + c * dx - s * dy, giro.cy + s * dx + c * dy]
  })
}

// formas prontas para a varredura: funções de distância com sinal (unidades do mascote) e
// caixa envolvente
const rgb = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16))

function distSegmento(px, py, ax, ay, bx, by) {
  const vx = bx - ax
  const vy = by - ay
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1)))
  return Math.hypot(px - ax - t * vx, py - ay - t * vy)
}

function preparar(forma) {
  const cor = rgb(forma.cor ?? forma.traco)
  const opacidade = forma.opacidade ?? 1
  if (forma.tipo === 'circulo') {
    const { cx, cy, r } = forma
    return { cor, opacidade, exata: true, caixa: [cx - r, cy - r, cx + r, cy + r], dist: (x, y) => Math.hypot(x - cx, y - cy) - r }
  }
  if (forma.tipo === 'elipse') {
    const { cx, cy, rx, ry } = forma
    const a = ((forma.giro ?? 0) * Math.PI) / 180
    const c = Math.cos(a)
    const s = Math.sin(a)
    const m = Math.max(rx, ry)
    return {
      cor,
      opacidade,
      caixa: [cx - m, cy - m, cx + m, cy + m],
      dist: (x, y) => {
        // aproximação de primeira ordem (F/|∇F|): exata o bastante perto da borda
        const lx = c * (x - cx) + s * (y - cy)
        const ly = -s * (x - cx) + c * (y - cy)
        const F = (lx * lx) / (rx * rx) + (ly * ly) / (ry * ry) - 1
        const g = Math.hypot((2 * lx) / (rx * rx), (2 * ly) / (ry * ry)) || 1
        return F / g
      },
    }
  }
  const subs = caminhoParaPontos(forma.d).map((sp) => ({ ...sp, pontos: girar(sp.pontos, forma.giro) }))
  const todos = subs.flatMap((sp) => sp.pontos)
  const meia = forma.traco ? forma.largura / 2 : 0
  const caixa = [
    Math.min(...todos.map((p) => p[0])) - meia,
    Math.min(...todos.map((p) => p[1])) - meia,
    Math.max(...todos.map((p) => p[0])) + meia,
    Math.max(...todos.map((p) => p[1])) + meia,
  ]
  const segs = []
  for (const sp of subs) {
    const p = sp.pontos
    for (let k = 0; k + 1 < p.length; k++) segs.push([...p[k], ...p[k + 1]])
    if (!forma.traco) segs.push([...p[p.length - 1], ...p[0]]) // preenchimento: sempre fechado
  }
  if (forma.traco) {
    return {
      cor,
      opacidade,
      exata: true,
      caixa,
      dist: (x, y) => {
        let d = Infinity
        for (const s of segs) d = Math.min(d, distSegmento(x, y, s[0], s[1], s[2], s[3]))
        return d - meia
      },
    }
  }
  return {
    cor,
    opacidade,
    exata: true,
    caixa,
    dist: (x, y) => {
      let d = Infinity
      let dentro = false
      for (const [ax, ay, bx, by] of segs) {
        d = Math.min(d, distSegmento(x, y, ax, ay, bx, by))
        if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) dentro = !dentro
      }
      return dentro ? -d : d
    },
  }
}

/** Distância do centro do planeta ao ponto mais longe do desenho (a ponta esquerda do anel). */
export const RAIO_MAX = (() => {
  let r = 0
  for (const forma of FORMAS.filter((f) => f.parte?.startsWith('anel'))) {
    for (const sp of caminhoParaPontos(forma.d)) {
      for (const [px, py] of girar(sp.pontos, forma.giro)) r = Math.max(r, Math.hypot(px - CENTRO[0], py - CENTRO[1]))
    }
  }
  return r + ANEL.largura / 2
})()

// ---- rasterização ----

const C_NOITE = rgb(NOITE)
const clamp01 = (t) => Math.min(1, Math.max(0, t))

/**
 * Desenha o mascote numa imagem `width`×`height` e devolve RGBA (não pré-multiplicado).
 *  - `raio`: em px, a distância do centro do planeta ao ponto mais longe do desenho (RAIO_MAX).
 *    O planeta fica no centro da imagem.
 *  - `background`: 'noite' (#17142a chapado) ou 'transparente'.
 *  - `mask`: nenhuma (padrão), 'quadrado' (cantos arredondados, raio 14/64 do lado) ou
 *    'redondo' (círculo inscrito).
 *  - `mono`: silhueta branca do planeta com o anel, sem rosto, com uma folga transparente
 *    onde o anel cruza o planeta (ícone temático do Android 13+).
 *  - `semDesenho`: só o fundo.
 */
export function renderScene({ width, height, raio, background = 'noite', mask = null, mono = false, semDesenho = false }) {
  const k = raio / RAIO_MAX // px por unidade do mascote
  const ox = width / 2 - CENTRO[0] * k
  const oy = height / 2 - CENTRO[1] * k
  // camadas: 'pintar' (cor por cima) ou 'apagar' (abre folga transparente)
  let camadas = []
  if (!semDesenho) {
    if (mono) {
      const branco = (f) => ({ ...f, cor: f.cor && BRANCO, traco: f.traco && BRANCO, opacidade: 1 })
      const anelTras = FORMAS.find((f) => f.parte === 'anel')
      const planeta = FORMAS.find((f) => f.parte === 'planeta')
      const anelFrente = FORMAS.find((f) => f.parte === 'anel-frente')
      camadas = [
        { modo: 'pintar', ...preparar(branco(anelTras)) },
        { modo: 'apagar', ...preparar({ ...planeta, r: planeta.r + 4 }) },
        { modo: 'pintar', ...preparar(branco(planeta)) },
        { modo: 'apagar', ...preparar({ ...anelFrente, largura: anelFrente.largura + 8 }) },
        { modo: 'pintar', ...preparar(branco(anelFrente)) },
      ]
    } else {
      camadas = FORMAS.map((f) => ({ modo: 'pintar', ...preparar(f) }))
    }
  }

  // acumulador pré-multiplicado
  const acc = new Float64Array(width * height * 4)
  if (!mono && background === 'noite') {
    for (let i = 0; i < width * height; i++) {
      acc[i * 4] = C_NOITE[0]
      acc[i * 4 + 1] = C_NOITE[1]
      acc[i * 4 + 2] = C_NOITE[2]
      acc[i * 4 + 3] = 1
    }
  }
  // varredura em blocos de B×B px: se a distância no centro do bloco já garante que ele está
  // todo fora (ou todo dentro) da forma, o bloco inteiro sai sem calcular pixel a pixel. Vale
  // para as distâncias exatas (círculo, caminhos); a da elipse é aproximada e vai por pixel.
  const B = 8
  const folga = B * Math.SQRT1_2 + 1
  const pinta = (cam, i, cov) => {
    if (cam.modo === 'apagar') {
      for (let c = 0; c < 4; c++) acc[i + c] *= 1 - cov
    } else {
      const a = cov * cam.opacidade
      acc[i] = cam.cor[0] * a + acc[i] * (1 - a)
      acc[i + 1] = cam.cor[1] * a + acc[i + 1] * (1 - a)
      acc[i + 2] = cam.cor[2] * a + acc[i + 2] * (1 - a)
      acc[i + 3] = a + acc[i + 3] * (1 - a)
    }
  }
  for (const cam of camadas) {
    const [x0, y0, x1, y1] = cam.caixa
    const px0 = Math.max(0, Math.floor(ox + x0 * k) - 1)
    const py0 = Math.max(0, Math.floor(oy + y0 * k) - 1)
    const px1 = Math.min(width, Math.ceil(ox + x1 * k) + 1)
    const py1 = Math.min(height, Math.ceil(oy + y1 * k) + 1)
    for (let by = py0; by < py1; by += B) {
      for (let bx = px0; bx < px1; bx += B) {
        const ey = Math.min(py1, by + B)
        const ex = Math.min(px1, bx + B)
        if (cam.exata) {
          const dc = cam.dist((bx + B / 2 - ox) / k, (by + B / 2 - oy) / k) * k
          if (dc > folga) continue
          if (dc < -folga) {
            for (let py = by; py < ey; py++) for (let px = bx; px < ex; px++) pinta(cam, (py * width + px) * 4, 1)
            continue
          }
        }
        for (let py = by; py < ey; py++) {
          const v = (py + 0.5 - oy) / k
          for (let px = bx; px < ex; px++) {
            const cov = clamp01(0.5 - cam.dist((px + 0.5 - ox) / k, v) * k)
            if (cov > 0) pinta(cam, (py * width + px) * 4, cov)
          }
        }
      }
    }
  }

  const out = Buffer.alloc(width * height * 4)
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const i = (py * width + px) * 4
      let a = acc[i + 3]
      const m = mask ? maskCoverage(mask, px + 0.5, py + 0.5, width, height) : 1
      if (a > 0) {
        out[i] = Math.round(acc[i] / a)
        out[i + 1] = Math.round(acc[i + 1] / a)
        out[i + 2] = Math.round(acc[i + 2] / a)
      }
      out[i + 3] = Math.round(clamp01(a * m) * 255)
    }
  }
  return out
}

function maskCoverage(mask, x, y, w, h) {
  const size = Math.min(w, h)
  let sdf // distância com sinal até a borda, em px (negativa dentro)
  if (mask === 'redondo') {
    sdf = Math.hypot(x - w / 2, y - h / 2) - size / 2
  } else {
    const rad = (14 / 64) * size
    const qx = Math.abs(x - w / 2) - (w / 2 - rad)
    const qy = Math.abs(y - h / 2) - (h / 2 - rad)
    sdf = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rad
  }
  return clamp01(0.5 - sdf)
}

// ---- o mesmo desenho em SVG (favicon) ----

/** SVG 64×64 com fundo noite de cantos arredondados e o mascote com `raio` (unidades da caixa 64). */
export function mascoteSvg(raio) {
  const k = raio / RAIO_MAX
  const n = (v) => +v.toFixed(4)
  const op = (f) => (f.opacidade != null ? ` opacity="${f.opacidade}"` : '')
  const gira = (f) =>
    f.tipo === 'elipse' && f.giro
      ? ` transform="rotate(${f.giro} ${f.cx} ${f.cy})"`
      : f.giro
        ? ` transform="rotate(${f.giro.graus} ${f.giro.cx} ${f.giro.cy})"`
        : ''
  const el = FORMAS.map((f) => {
    if (f.tipo === 'circulo') return `<circle cx="${f.cx}" cy="${f.cy}" r="${f.r}" fill="${f.cor}"${op(f)}/>`
    if (f.tipo === 'elipse') return `<ellipse cx="${f.cx}" cy="${f.cy}" rx="${f.rx}" ry="${f.ry}" fill="${f.cor}"${op(f)}${gira(f)}/>`
    const pinta = f.traco
      ? `fill="none" stroke="${f.traco}" stroke-width="${f.largura}" stroke-linecap="round"`
      : `fill="${f.cor}"`
    return `<path d="${f.d}" ${pinta}${op(f)}${gira(f)}/>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="14" fill="${NOITE}"/>
  <g transform="translate(32 32) scale(${n(k)}) translate(${-CENTRO[0]} ${-CENTRO[1]})">
    ${el.join('\n    ')}
  </g>
</svg>
`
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

const paeth = (a, b, c) => {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

export function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // profundidade
  ihdr[9] = 6 // RGBA
  // compressão, filtro e entrelaçamento: 0
  const stride = width * 4
  const raw = Buffer.alloc(height * (stride + 1))
  const line = Buffer.alloc(stride)
  for (let y = 0; y < height; y++) {
    // filtro Paeth em toda linha
    for (let x = 0; x < stride; x++) {
      const cur = rgba[y * stride + x]
      const left = x >= 4 ? rgba[y * stride + x - 4] : 0
      const up = y > 0 ? rgba[(y - 1) * stride + x] : 0
      const upLeft = x >= 4 && y > 0 ? rgba[(y - 1) * stride + x - 4] : 0
      line[x] = (cur - paeth(left, up, upLeft)) & 0xff
    }
    raw[y * (stride + 1)] = 4
    line.copy(raw, y * (stride + 1) + 1)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** Atalho: desenha a cena e devolve o PNG. */
export function scenePng(opts) {
  return encodePng(opts.width, opts.height, renderScene(opts))
}
