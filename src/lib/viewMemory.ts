import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { useLocation, useNavigationType } from 'react-router'
import { tabOf } from './nav'

/*
 * Memória de interface, só nesta aba e só em memória (nada vai para o armazenamento): o que estava aberto numa tela
 * quando você saiu dela para ver um detalhe (um problema, uma atividade, um módulo).
 *
 * Cada entrada do histórico pertence a uma VISITA de uma aba. Entrar numa aba vindo de outra, por um toque (na barra ou
 * num link), começa uma visita nova, que abre no padrão; as idas e vindas dentro da aba (Hoje ⇄ Semana, um detalhe e a
 * volta) continuam na mesma visita. Voltar (Voltar do app, do navegador ou o gesto do celular) devolve a entrada à visita
 * dela, mesmo uma entrada antiga, de uma visita anterior: nada é apagado quando uma visita começa, cada visita e cada
 * entrada guarda o seu (até um limite, os mais antigos saindo primeiro).
 */

/** Uma entrada do histórico: a chave do roteador e o destino. Rotas coladas ou digitadas chegam todas com a chave
 * padrão ("default"), então só o destino as distingue. */
interface EntryLocation {
  key: string
  pathname: string
  search?: string
}

const entryId = (location: EntryLocation) => `${location.key}|${location.pathname.toLowerCase()}${location.search ?? ''}`

const LIMIT = 400
/** visita de cada entrada do histórico e a aba dela */
const entries = new Map<string, { tab?: string; visit: number }>()
/** os valores guardados: `visita:<n>:<chave>` ou `entrada:<id>:<chave>` */
const memory = new Map<string, unknown>()
let current: { tab?: string; visit: number } = { visit: 0 }
let lastEntry: string | undefined
let nextVisit = 1

function put<K, V>(map: Map<K, V>, key: K, value: V) {
  map.delete(key)
  map.set(key, value)
  // as mais antigas saem primeiro
  for (const old of map.keys()) {
    if (map.size <= LIMIT) break
    map.delete(old)
  }
}

/**
 * Anota uma navegação concluída (`action`: POP, PUSH ou REPLACE, como o roteador diz). Chamada pelo roteador antes de a
 * tela nova renderizar (ver App.tsx). Uma navegação que não seja de retorno, de uma aba para outra, começa uma visita; um
 * retorno a uma entrada conhecida volta à visita dela; um retorno a uma entrada desconhecida (um endereço colado ou
 * editado) também começa uma visita.
 */
export function noteNavigation(location: EntryLocation, action: string) {
  const id = entryId(location)
  // o roteador avisa também mudanças que não são navegação: a mesma entrada (chave e destino) conta uma vez só
  if (id === lastEntry) return
  lastEntry = id
  const known = action === 'POP' ? entries.get(id) : undefined
  if (known) {
    current = known
  } else {
    const tab = tabOf(location.pathname)
    // tela de detalhe (resolver um problema, estudar uma atividade, configurações): continua a visita em curso
    if (tab !== undefined && (action === 'POP' || tab !== current.tab)) current = { tab, visit: nextVisit++ }
    else if (tab !== undefined) current = { tab, visit: current.visit }
  }
  put(entries, id, current)
}

function slot(key: string, scope: Scope, location: EntryLocation): string {
  if (scope === 'return') return `entrada:${entryId(location)}:${key}`
  // a entrada já foi anotada pelo roteador; se não foi (fora do app, nos testes), vale a visita em curso
  return `visita:${(entries.get(entryId(location)) ?? current).visit}:${key}`
}

/**
 * - `return`: volta só num retorno àquela mesma entrada do histórico. Abrir a tela de novo por um link ou pela barra
 *   começa como sempre começou (a busca da Biblioteca, o filtro de um módulo).
 * - `visit`: vale para a visita inteira à aba, também nas idas e vindas dentro dela (Hoje ⇄ Semana).
 */
export type Scope = 'return' | 'visit'

/** O valor guardado para esta tela, ou o padrão. */
export function recall<T>(key: string, fallback: T, scope: Scope, location: EntryLocation, navigationType: string): T {
  if (scope === 'return' && navigationType !== 'POP') return fallback
  const at = slot(key, scope, location)
  return memory.has(at) ? (memory.get(at) as T) : fallback
}

export function remember<T>(key: string, value: T, scope: Scope, location: EntryLocation) {
  put(memory, slot(key, scope, location), value)
}

/** Um estado da tela que a memória de interface guarda e devolve (ver `Scope`). */
export function useRemembered<T>(key: string, fallback: T, scope: Scope = 'return'): [T, Dispatch<SetStateAction<T>>] {
  const location = useLocation()
  const navigationType = useNavigationType()
  const [value, setValue] = useState<T>(() => recall(key, fallback, scope, location, navigationType))
  // a tela guarda sob a própria entrada (a localização dela, não a do roteador): uma tela que ainda está saindo nunca
  // grava na entrada da próxima
  const at = slot(key, scope, location)
  useEffect(() => {
    put(memory, at, value)
  }, [at, value])
  return [value, setValue]
}

/** Só para os testes: começa sem memória, sem entradas e sem aba. */
export function resetViewMemory() {
  entries.clear()
  memory.clear()
  current = { visit: 0 }
  lastEntry = undefined
  nextVisit = 1
}
