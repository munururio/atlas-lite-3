import { useNavigationType } from 'react-router'
import { tabOf } from './nav'

/*
 * Memória de interface, só nesta aba e só em memória (nada vai para o armazenamento): o que estava aberto numa tela
 * quando você saiu dela para ver um detalhe (um problema, uma atividade, um módulo).
 *
 * Cada chave começa pela aba a que pertence (`hoje.`, `aprender.`): entrar numa aba vindo de outra, por um toque (na
 * barra ou num link), começa uma visita nova e esquece o que era daquela aba. Voltar (Voltar do app, do navegador ou o
 * gesto do celular) nunca esquece nada. Assim o contexto de uma visita não reaparece numa visita posterior.
 */
const memory = new Map<string, unknown>()

/** a aba em que a pessoa está (a última tela de aba vista; as telas de detalhe não mudam isso) */
let currentTab: string | undefined
let lastKey: string | undefined

/** Esquece o que é de uma aba (as chaves que começam por ela). */
function forgetTab(tab: string) {
  for (const key of [...memory.keys()]) if (key.startsWith(`${tab}.`)) memory.delete(key)
}

/**
 * Anota uma navegação concluída (`action`: POP, PUSH ou REPLACE, como o roteador diz). Chamada pelo roteador antes de a tela nova renderizar (ver App.tsx), para que a tela
 * já leia a memória da visita certa. Uma navegação que não seja de retorno, de uma aba para outra, começa uma visita.
 */
export function noteNavigation(location: { pathname: string; key: string }, action: string) {
  if (location.key === lastKey) return
  lastKey = location.key
  const tab = tabOf(location.pathname)
  // tela de detalhe (resolver um problema, estudar uma atividade, configurações): a visita continua a mesma
  if (tab === undefined) return
  if (action !== 'POP' && tab !== currentTab) forgetTab(tabKey(tab))
  currentTab = tab
}

/** O prefixo das chaves de uma aba: `/` vira `hoje`, `/aprender` vira `aprender`. */
export function tabKey(tab: string): string {
  return tab === '/' ? 'hoje' : tab.slice(1)
}

export function remember<T>(key: string, value: T) {
  memory.set(key, value)
}

/** Só para os testes: começa sem memória e sem aba. */
export function resetViewMemory() {
  memory.clear()
  currentTab = undefined
  lastKey = undefined
}

/**
 * O valor guardado ou o padrão.
 * - `return` (padrão): só quando a tela foi aberta por um retorno. Abrir a tela de novo por um link ou pela barra
 *   começa como sempre começou (a busca da Biblioteca, o filtro de um módulo).
 * - `visit`: enquanto durar a visita à aba, também nas idas e vindas dentro dela (Hoje ⇄ Semana).
 */
export function useRecalled<T>(key: string, fallback: T, scope: 'return' | 'visit' = 'return'): T {
  return recall(key, fallback, scope, useNavigationType())
}

/** A regra de `useRecalled`, dado o tipo da navegação que abriu a tela. */
export function recall<T>(key: string, fallback: T, scope: 'return' | 'visit', navigationType: string): T {
  return (navigationType === 'POP' || scope === 'visit') && memory.has(key) ? (memory.get(key) as T) : fallback
}
