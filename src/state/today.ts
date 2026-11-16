import { useMemo, useSyncExternalStore } from 'react'
import type { Nudge, NudgeKind } from '../curriculum/select'
import { isDateKey, toDateKey } from '../lib/dateKey'
import type { TodayChoices } from '../planner/fromApp'

/*
 * Escolhas que valem só para a sessão de hoje (plano D7 e D8): "só problemas hoje" e os
 * botões "mais fácil", "mais difícil" e "outro".
 *
 * Não são progresso: ficam numa chave própria deste aparelho, com o dia em que foram
 * feitas, e deixam de valer quando o dia vira. Por isso não entram no backup nem na
 * sincronização, e "Apagar progresso" não precisa mexer nelas. Um pedido vale só para a
 * próxima escolha: o pedido seguinte substitui o anterior.
 */
export const TODAY_STORAGE_KEY = 'atlas.today.v1'

interface Saved extends TodayChoices {
  /** o dia (AAAA-MM-DD, fuso local) em que as escolhas foram feitas */
  date: string
}

const NUDGE_KINDS: readonly NudgeKind[] = ['mais-facil', 'mais-dificil', 'outro']
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string' && !!value

/** Lê o que está salvo, aproveitando só o que é válido. */
export function parseTodayChoices(raw: unknown): Saved | undefined {
  if (!isRecord(raw) || !isDateKey(raw.date)) return undefined
  const nudge = raw.nudge
  const valid =
    isRecord(nudge) && isText(nudge.skillId) && isText(nudge.problemId) && NUDGE_KINDS.includes(nudge.kind as NudgeKind) && isText(nudge.at) && Number.isFinite(Date.parse(nudge.at))
  return {
    date: raw.date,
    ...(raw.onlyProblems === true && { onlyProblems: true }),
    ...(valid && { nudge: { skillId: nudge.skillId, kind: nudge.kind, problemId: nudge.problemId, at: nudge.at } as Nudge }),
  }
}

/** As escolhas que valem no dia pedido: as de outro dia já não contam. */
export function choicesFor(saved: Saved | undefined, today: string): TodayChoices {
  if (!saved || saved.date !== today) return {}
  return { ...(saved.onlyProblems && { onlyProblems: true }), ...(saved.nudge && { nudge: saved.nudge }) }
}

function storage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage
  } catch {
    return undefined
  }
}

function read(): Saved | undefined {
  try {
    const raw = storage()?.getItem(TODAY_STORAGE_KEY)
    return raw ? parseTodayChoices(JSON.parse(raw)) : undefined
  } catch {
    return undefined
  }
}

let saved = read()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function write(next: TodayChoices) {
  const empty = !next.onlyProblems && !next.nudge
  saved = empty ? undefined : { date: toDateKey(), ...next }
  try {
    if (saved) storage()?.setItem(TODAY_STORAGE_KEY, JSON.stringify(saved))
    else storage()?.removeItem(TODAY_STORAGE_KEY)
  } catch {
    // modo privado ou cota cheia: a escolha vale enquanto o app estiver aberto
  }
  listeners.forEach((listener) => listener())
}

export const getTodayChoices = (): TodayChoices => choicesFor(saved, toDateKey())

/** "Só problemas hoje": liga ou desliga, só para hoje. */
export function setOnlyProblems(value: boolean) {
  const { onlyProblems: _old, ...rest } = getTodayChoices()
  write({ ...rest, ...(value && { onlyProblems: true }) })
}

/** Um botão ("mais fácil", "mais difícil", "outro"), ou `undefined` para desfazer o pedido. */
export function setNudge(nudge: Nudge | undefined) {
  const { nudge: _old, ...rest } = getTodayChoices()
  write({ ...rest, ...(nudge && { nudge }) })
}

// mantém abas abertas em sincronia
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== TODAY_STORAGE_KEY && event.key !== null) return
    saved = read()
    listeners.forEach((listener) => listener())
  })
}

/** As escolhas de hoje, atualizadas a cada toque. */
export function useTodayChoices(): TodayChoices {
  const current = useSyncExternalStore(subscribe, () => saved)
  const today = toDateKey()
  return useMemo(() => choicesFor(current, today), [current, today])
}
