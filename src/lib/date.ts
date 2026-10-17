const DAY = 24 * 60 * 60 * 1000

export function startOfDay(date = new Date()): Date {
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  return d
}

export function endOfDay(date = new Date()): Date {
  const d = new Date(date)
  d.setHours(23, 59, 59, 999)
  return d
}

export function addDays(date: Date, days: number): Date {
  const d = new Date(date)
  d.setDate(d.getDate() + days)
  return d
}

/** Diferença em dias de calendário entre hoje e a data. */
export function daysFromToday(iso: string): number {
  return Math.round((startOfDay(new Date(iso)).getTime() - startOfDay().getTime()) / DAY)
}

/** Atrasos viram "hoje": dias perdidos não acumulam pendências. */
export function relativeDay(iso: string): string {
  const days = daysFromToday(iso)
  if (days <= 0) return 'hoje'
  if (days === 1) return 'amanhã'
  return `em ${days} dias`
}

const todayFormat = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })

export function formatToday(date = new Date()): string {
  const text = todayFormat.format(date)
  return text.charAt(0).toUpperCase() + text.slice(1)
}
