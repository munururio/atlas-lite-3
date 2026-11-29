import { useSyncExternalStore } from 'react'

/*
 * Rascunho da resolução (PR5a): o que você digitou e marcou na conferência de um problema, por problema e por item, para
 * fechar e reabrir a questão (Voltar, outro problema, recarregar a página) sem perder a resposta. Fica na sessão desta
 * aba (`sessionStorage`, como a memória da lista do Treinar): não é dado do estudo, não vai para o backup nem para a
 * sincronização, e some quando a aba fecha.
 *
 * O rascunho vale só para a rodada em que foi escrito: guarda a identidade da rodada (as tentativas que o problema tinha,
 * pelos ids, e a época do progresso), e qualquer mudança nelas (registrar, desfazer, uma tentativa chegada de outro
 * aparelho, um backup restaurado com outro histórico) o descarta. Registrar a tentativa também o apaga.
 *
 * Restaurar um backup ou apagar o progresso troca a ÉPOCA (`clearAllDrafts`), mesmo quando a questão não tinha tentativa
 * nenhuma. A época fica no `localStorage`, fora do backup e da sincronização, e é a mesma para todas as abas deste
 * navegador: o rascunho guardado na sessão de outra aba deixa de valer ao recarregar, e uma aba com a questão aberta
 * recebe a época nova pelo evento `storage` (`useDraftEpoch`) e trata como troca de rodada.
 */
export interface AnswerDraft {
  /** a rodada em que o rascunho foi escrito: os ids das tentativas do problema naquele momento (ver `roundOf`) */
  round: string
  /** a forma da conferência (múltipla escolha ou os itens): um problema que mudou de forma não herda o rascunho */
  shape: string
  /** a alternativa marcada (múltipla escolha) */
  choice: string
  /** o texto de cada item, na ordem dos itens */
  values: string[]
  /** os itens conferidos ("Conferir") com o texto atual: a conferência é refeita a partir do texto, nunca guardada */
  checked: number[]
  /** os itens marcados como equivalentes, entre os conferidos */
  claimed: number[]
  /** a solução já foi aberta como conferência */
  opened: boolean
}

const STORAGE = 'atlas.resolucao.rascunho'
const EPOCH = 'atlas.resolucao.epoca'
const LIMIT = 30

function readAll(): Record<string, AnswerDraft> {
  try {
    const value = JSON.parse(sessionStorage.getItem(STORAGE) ?? '{}') as unknown
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, AnswerDraft>) : {}
  } catch {
    return {}
  }
}

function writeAll(all: Record<string, AnswerDraft>) {
  try {
    if (Object.keys(all).length) sessionStorage.setItem(STORAGE, JSON.stringify(all))
    else sessionStorage.removeItem(STORAGE)
  } catch {
    // sem armazenamento da sessão (aba privada, cota): a resposta só não volta depois de fechar a questão
  }
}

const indexes = (value: unknown, size: number): number[] =>
  Array.isArray(value) ? value.filter((i): i is number => Number.isInteger(i) && i >= 0 && i < size) : []

/**
 * A identidade da rodada de um problema: a época do progresso (`draftEpoch`) e os ids das tentativas que ele tem (a ordem
 * não importa).
 */
export function roundOf(attemptIds: readonly string[], epoch = ''): string {
  return `${epoch}|${[...attemptIds].sort().join(',')}`
}

/** A época do progresso neste navegador: muda a cada progresso apagado ou backup restaurado, em qualquer aba. */
export function draftEpoch(): string {
  try {
    return localStorage.getItem(EPOCH) ?? ''
  } catch {
    return ''
  }
}

const epochListeners = new Set<() => void>()

function subscribeEpoch(listener: () => void) {
  epochListeners.add(listener)
  // outra aba trocou a época (ou limpou o armazenamento): o evento só chega às outras abas
  const onStorage = (event: StorageEvent) => {
    if (event.key === EPOCH || event.key === null) listener()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    epochListeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

/** A época do progresso, acompanhando as trocas feitas nesta aba e nas outras. */
export function useDraftEpoch(): string {
  return useSyncExternalStore(subscribeEpoch, draftEpoch, () => '')
}

/** O rascunho deste problema, se for da mesma forma e da mesma rodada (as mesmas tentativas). */
export function recallDraft(problemId: string, shape: string, round: string): AnswerDraft | undefined {
  const draft = readAll()[problemId] as Partial<AnswerDraft> | undefined
  if (!draft || draft.shape !== shape || draft.round !== round) return undefined
  const values = Array.isArray(draft.values) ? draft.values.map((v) => (typeof v === 'string' ? v : '')) : []
  const checked = indexes(draft.checked, values.length)
  return {
    round,
    shape,
    choice: typeof draft.choice === 'string' ? draft.choice : '',
    values,
    checked,
    claimed: indexes(draft.claimed, values.length).filter((i) => checked.includes(i)),
    opened: draft.opened === true,
  }
}

/** Guarda o rascunho; um rascunho vazio (nada digitado, marcado nem aberto) apaga o que houver. */
export function saveDraft(problemId: string, draft: AnswerDraft) {
  const all = readAll()
  delete all[problemId]
  const empty = !draft.choice && !draft.values.some((v) => v.trim()) && !draft.claimed.length && !draft.opened
  if (!empty) {
    all[problemId] = draft
    // os mais antigos saem primeiro
    const keys = Object.keys(all)
    for (const key of keys.slice(0, Math.max(0, keys.length - LIMIT))) delete all[key]
  }
  writeAll(all)
}

/**
 * O progresso foi trocado (backup restaurado) ou zerado ("Apagar progresso"): apaga os rascunhos desta aba e troca a época,
 * o que invalida os rascunhos das outras abas deste navegador (ao recarregar, ou na hora, se a questão estiver aberta).
 */
export function clearAllDrafts() {
  writeAll({})
  try {
    localStorage.setItem(EPOCH, `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`)
  } catch {
    // sem armazenamento local: as outras abas não ficam sabendo; nesta, os rascunhos já foram apagados
  }
  for (const listener of epochListeners) listener()
}

/** Apaga o rascunho do problema (depois de registrar a tentativa). */
export function clearDraft(problemId: string) {
  const all = readAll()
  if (!(problemId in all)) return
  delete all[problemId]
  writeAll(all)
}
