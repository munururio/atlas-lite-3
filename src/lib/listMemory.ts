/*
 * Memória de uma lista longa (o Treinar), por entrada do histórico: a rolagem, os grupos abertos ou fechados à mão e
 * as prévias de enunciado abertas. Voltar a essa entrada (Voltar do app ou do celular, mesmo depois de recarregar a
 * página) devolve a lista como estava. Fica na sessão desta aba (`sessionStorage`, como a rolagem do React Router e a
 * frase do topo de Hoje): não é dado do estudo, não vai para o backup e some quando a aba fecha.
 */
export interface ListMemory {
  /** a busca da URL quando a memória foi guardada: outra lista no mesmo lugar do histórico não herda a rolagem */
  search: string
  y: number
  /** o cartão que estava no alto da tela e a distância dele ao topo: a lista volta a ele mesmo que o que vem antes
   * (figuras que ainda carregam) mude de altura */
  anchor?: { id: string; top: number }
  groups: Record<string, boolean>
  previews: string[]
}

const STORAGE = 'atlas.treinar.lista'
const LIMIT = 20

function readAll(): Record<string, ListMemory> {
  try {
    const value = JSON.parse(sessionStorage.getItem(STORAGE) ?? '{}') as unknown
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, ListMemory>) : {}
  } catch {
    return {}
  }
}

export function recallList(entry: string): ListMemory | undefined {
  const memory = readAll()[entry]
  if (!memory || typeof memory.y !== 'number' || typeof memory.search !== 'string') return undefined
  const anchor = memory.anchor && typeof memory.anchor.id === 'string' && typeof memory.anchor.top === 'number' ? { ...memory.anchor } : undefined
  return { search: memory.search, y: memory.y, anchor, groups: { ...(memory.groups ?? {}) }, previews: [...(memory.previews ?? [])] }
}

export function rememberList(entry: string, memory: ListMemory) {
  try {
    const all = readAll()
    delete all[entry]
    all[entry] = memory
    // as entradas mais antigas saem primeiro
    const keys = Object.keys(all)
    for (const key of keys.slice(0, Math.max(0, keys.length - LIMIT))) delete all[key]
    sessionStorage.setItem(STORAGE, JSON.stringify(all))
  } catch {
    // sem armazenamento da sessão (aba privada, cota): a lista só não volta ao mesmo lugar
  }
}
