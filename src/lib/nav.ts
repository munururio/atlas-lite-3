import { useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { hintNextPage } from './motion'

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
export function historyIndex(): number {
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
 * Volta no histórico quando há uma tela do app antes desta; senão vai para o destino lógico, trocando a tela no lugar —
 * e, mesmo sem um retorno no histórico, com a transição de voltar (lib/motion).
 */
export function useGoBack(fallback: string) {
  const navigate = useNavigate()
  const { key } = useLocation()
  return useCallback(() => {
    if (historyIndex() > 0) {
      markAppBack(key)
      navigate(-1)
    } else {
      hintNextPage('back')
      navigate(fallback, { replace: true })
    }
  }, [navigate, fallback, key])
}
