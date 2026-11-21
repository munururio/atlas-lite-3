/** Contraste WCAG 2.x entre cores hex (#rgb, #rrggbb ou #rrggbbaa). Usado pelo teste dos tokens de src/index.css. */
export type RGB = [number, number, number]

export function parseHex(hex: string): { rgb: RGB; alpha: number } {
  let h = hex.trim().replace('#', '')
  if (h.length === 3) h = [...h].map((c) => c + c).join('')
  const n = parseInt(h.slice(0, 6), 16)
  const alpha = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1
  return { rgb: [(n >> 16) & 255, (n >> 8) & 255, n & 255], alpha }
}

const channel = (v: number) => {
  const s = v / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

export const luminance = ([r, g, b]: RGB) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)

export function ratio(a: RGB, b: RGB) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

/** Cor `fg` com opacidade `alpha` pintada sobre `bg` (como `bg-violet/20` sobre um cartão). */
export const over = (fg: RGB, alpha: number, bg: RGB): RGB => fg.map((v, i) => Math.round(v * alpha + bg[i] * (1 - alpha))) as RGB

/** Interpolação linear em sRGB entre duas paradas de gradiente. */
export const lerp = (a: RGB, b: RGB, t: number): RGB => a.map((v, i) => v + (b[i] - v) * t) as RGB

export const toHex = (c: RGB) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
