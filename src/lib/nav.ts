import { useCallback } from 'react'
import { useNavigate } from 'react-router'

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
