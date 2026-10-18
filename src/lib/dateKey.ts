// Datas de calendário (sem hora) no formato AAAA-MM-DD, sempre no fuso local.
// Comparar chaves como texto já dá a ordem cronológica.

const DAY = 24 * 60 * 60 * 1000
const PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

function parts(key: string): [number, number, number] {
  const [, y, m, d] = PATTERN.exec(key) ?? []
  return [Number(y), Number(m), Number(d)]
}

export function isDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !PATTERN.test(value)) return false
  const [y, m, d] = parts(value)
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

export function toDateKey(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function dateFromKey(key: string): Date {
  const [y, m, d] = parts(key)
  return new Date(y, m - 1, d)
}

/** Dias de calendário de `from` até `to` (negativo se `to` já passou). Imune a horário de verão. */
export function daysBetween(from: string, to: string): number {
  const [y1, m1, d1] = parts(from)
  const [y2, m2, d2] = parts(to)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / DAY)
}

export function untilLabel(days: number): string {
  if (days === 0) return 'hoje'
  if (days === 1) return 'amanhã'
  if (days === -1) return 'ontem'
  return days > 0 ? `em ${days} dias` : `há ${-days} dias`
}

export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

const dayFormat = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })
const monthFormat = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' })
const shortMonthFormat = new Intl.DateTimeFormat('pt-BR', { month: 'short' })

/** "Terça-feira, 10 de novembro" */
export function formatDay(key: string): string {
  return capitalize(dayFormat.format(dateFromKey(key)))
}

/** "Novembro de 2026" */
export function formatMonth(year: number, month: number): string {
  return capitalize(monthFormat.format(new Date(year, month, 1)))
}

/** "nov" */
export function formatShortMonth(key: string): string {
  return shortMonthFormat.format(dateFromKey(key)).replace('.', '')
}

/** Soma dias a uma chave AAAA-MM-DD (em UTC, sem efeito de horário de verão). */
export function addDaysToKey(key: string, days: number): string {
  const [y, m, d] = parts(key)
  const date = new Date(Date.UTC(y, m - 1, d + days))
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

/** Dia da semana da chave (0 = domingo … 6 = sábado). */
export function weekdayOfKey(key: string): number {
  const [y, m, d] = parts(key)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

/** Segunda-feira da semana da chave (semanas de segunda a domingo). */
export function weekStartOf(key: string): string {
  return addDaysToKey(key, -((weekdayOfKey(key) + 6) % 7))
}
