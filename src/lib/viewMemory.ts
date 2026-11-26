import { useNavigationType } from 'react-router'

/*
 * Memória de interface, só nesta aba e só em memória (nada vai para o armazenamento): o que estava aberto numa tela
 * quando você saiu dela para resolver um problema. Volta só quando a navegação é de retorno (Voltar, gesto do
 * celular), para que abrir a tela de novo pela barra comece como sempre começou.
 */
const memory = new Map<string, unknown>()

export function remember<T>(key: string, value: T) {
  memory.set(key, value)
}

/** O valor guardado, se a tela foi aberta por um retorno; senão, o padrão. */
export function useRecalled<T>(key: string, fallback: T): T {
  const returning = useNavigationType() === 'POP'
  return returning && memory.has(key) ? (memory.get(key) as T) : fallback
}
