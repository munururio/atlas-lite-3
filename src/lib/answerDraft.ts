/*
 * Rascunho da resolução (PR5a): o que você digitou e marcou na conferência de um problema, por problema e por item, para
 * fechar e reabrir a questão (Voltar, outro problema, recarregar a página) sem perder a resposta. Fica na sessão desta
 * aba (`sessionStorage`, como a memória da lista do Treinar): não é dado do estudo, não vai para o backup nem para a
 * sincronização, e some quando a aba fecha.
 *
 * O rascunho vale só para a rodada em que foi escrito: guarda a identidade da rodada (as tentativas que o problema tinha,
 * pelos ids), e qualquer mudança nelas (registrar, desfazer, uma tentativa chegada de outro aparelho, um backup
 * restaurado com outro histórico) o descarta. Registrar a tentativa também o apaga, e restaurar um backup ou apagar o
 * progresso apaga todos (`clearAllDrafts`), mesmo quando a questão não tinha tentativa nenhuma.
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

/** A identidade da rodada de um problema: os ids das tentativas que ele tem (a ordem não importa). */
export function roundOf(attemptIds: readonly string[]): string {
  return [...attemptIds].sort().join(',')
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

/** Apaga todos os rascunhos: o progresso foi trocado (backup restaurado) ou zerado ("Apagar progresso"). */
export function clearAllDrafts() {
  writeAll({})
}

/** Apaga o rascunho do problema (depois de registrar a tentativa). */
export function clearDraft(problemId: string) {
  const all = readAll()
  if (!(problemId in all)) return
  delete all[problemId]
  writeAll(all)
}
