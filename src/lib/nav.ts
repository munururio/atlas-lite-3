import { useCallback } from 'react'
import { useNavigate } from 'react-router'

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

/** Volta no histórico quando há uma tela do app antes desta; senão vai para o destino lógico. */
export function useGoBack(fallback: string) {
  const navigate = useNavigate()
  return useCallback(() => {
    if (historyIndex() > 0) navigate(-1)
    else navigate(fallback, { replace: true })
  }, [navigate, fallback])
}
