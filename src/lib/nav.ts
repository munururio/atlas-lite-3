import { useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router'

/**
 * As quatro abas da barra e as telas abertas a partir de cada uma, que mantêm a aba acesa. A mesma regra decide qual
 * aba acende (AppShell) e a qual aba pertence a memória de uma tela (viewMemory).
 */
export const TAB_PATHS: ReadonlyArray<{ to: string; also?: string[] }> = [
  { to: '/', also: ['/semana'] },
  { to: '/treinar' },
  { to: '/aprender', also: ['/habilidade', '/trilha', '/revisao', '/ponto-de-partida'] },
  { to: '/evolucao' },
]

export function within(pathname: string, path: string) {
  return pathname === path || (path !== '/' && pathname.startsWith(`${path}/`))
}

/**
 * A aba a que uma tela pertence, ou nada para as telas de detalhe compartilhadas: resolver um problema (aberto de
 * Hoje, Treinar ou da Habilidade), estudar uma atividade, e as telas da navegação secundária.
 */
export function tabOf(pathname: string): string | undefined {
  const path = pathname.toLowerCase()
  if (/^\/treinar\/[^/]/.test(path) || within(path, '/estudar')) return undefined
  return TAB_PATHS.find(({ to, also }) => within(path, to) || !!also?.some((p) => within(path, p)))?.to
}

/**
 * Posição da entrada atual no histórico do app. O React Router grava `idx` no
 * `history.state`: começa em 0 na primeira tela aberta, `push` soma 1 e `replace`
 * mantém. A `location.key` não serve para isso, porque um `replace` também
 * troca a chave sem criar uma entrada para onde voltar.
 */
function historyIndex(): number {
  const idx = (window.history.state as { idx?: unknown } | null)?.idx
  return typeof idx === 'number' ? idx : 0
}

/**
 * Um "Voltar" pedido pelo próprio app (um botão Voltar, sair da questão), e não pelo botão ou gesto do sistema: um painel
 * aberto não o intercepta (ver `CloseOnBack` no Sheet). A marca vale só para o retorno que o app pediu: guarda de que
 * entrada ele saiu, e a primeira navegação concluída para outra entrada a descarta, tenha ou não um painel a consumido
 * (`settleAppBack`, chamado pelo roteador). Um teto de tempo cobre um retorno que nunca chega.
 */
let appBack: { from: string; until: number } | null = null

export function markAppBack(fromKey: string) {
  appBack = { from: fromKey, until: Date.now() + 1000 }
}

/** O retorno em curso foi pedido pelo app (e consome a marca). */
export function takeAppBack(): boolean {
  const marked = !!appBack && Date.now() <= appBack.until
  appBack = null
  return marked
}

/** Uma navegação concluída (ver App.tsx): saindo da entrada marcada, a marca não sobrevive. */
export function settleAppBack(locationKey: string) {
  if (appBack && appBack.from !== locationKey) appBack = null
}

/**
 * A chave da entrada atual do navegador, como o roteador a chama: a que ele grava no histórico, ou `default` numa
 * entrada sem chave (a primeira da sessão, com só o índice, ou uma colada ou editada à mão).
 */
const entryKey = (): string => {
  const key = (window.history.state as { key?: unknown } | null)?.key
  return typeof key === 'string' ? key : 'default'
}

/**
 * Roda `write` (um `replace` na URL) só quando a entrada atual do navegador é a da tela que o pede (`key`, a
 * `location.key` dela). No meio de uma recomposição do histórico (o Voltar desfeito pelo roteador, PR5b), o navegador
 * pode estar em outra entrada, inclusive a primeira da sessão, sem chave, e o `replace` a apagaria: espera a entrada da
 * tela voltar a ser a atual, com teto; não voltando, não grava. Uma tela aberta numa entrada sem chave (colada ou
 * editada à mão) tem `key` igual a `default` e grava como sempre, na própria entrada.
 */
export function whenOnEntry(key: string, write: () => void) {
  const current = entryKey
  if (current() === key) return write()
  const onPop = () => {
    if (current() !== key) return
    stop()
    write()
  }
  const stop = () => {
    window.removeEventListener('popstate', onPop)
    window.clearTimeout(timer)
  }
  window.addEventListener('popstate', onPop)
  const timer = window.setTimeout(stop, 1500)
}

/** Volta no histórico quando há uma tela do app antes desta; senão vai para o destino lógico. */
export function useGoBack(fallback: string) {
  const navigate = useNavigate()
  const { key } = useLocation()
  return useCallback(() => {
    if (historyIndex() > 0) {
      markAppBack(key)
      navigate(-1)
    } else navigate(fallback, { replace: true })
  }, [navigate, fallback, key])
}
