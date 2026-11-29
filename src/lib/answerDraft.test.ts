import { beforeEach, describe, expect, it } from 'vitest'
import { clearAllDrafts, clearDraft, recallDraft, roundOf, saveDraft, type AnswerDraft } from './answerDraft'

// PR5a: o rascunho da conferência fica na sessão da aba, por problema e por item, só para a rodada em que foi escrito
const store = new Map<string, string>()
Object.defineProperty(globalThis, 'sessionStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  },
})

// a rodada sem tentativas e a rodada com uma tentativa (ids)
const R0 = roundOf([])
const R1 = roundOf(['at-1'])

const draft = (patch: Partial<AnswerDraft> = {}): AnswerDraft => ({
  round: R0,
  shape: 'itens:a|b',
  choice: '',
  values: ['12', ''],
  checked: [0],
  claimed: [],
  opened: false,
  ...patch,
})

beforeEach(() => store.clear())

describe('rascunho da resolução', () => {
  it('volta o mesmo texto, os itens conferidos e as marcações, só da mesma questão', () => {
    saveDraft('p1', draft({ claimed: [0] }))
    expect(recallDraft('p1', 'itens:a|b', R0)).toEqual(draft({ claimed: [0] }))
    expect(recallDraft('p2', 'itens:a|b', R0), 'outra questão não herda').toBeUndefined()
  })

  it('outra rodada (uma tentativa a mais ou a menos) ou outra forma descartam o rascunho', () => {
    saveDraft('p1', draft())
    expect(recallDraft('p1', 'itens:a|b', R1)).toBeUndefined()
    expect(recallDraft('p1', 'multipla-escolha', R0)).toBeUndefined()
  })

  it('uma marcação de equivalência só vale num item conferido; índices fora dos itens são ignorados', () => {
    saveDraft('p1', draft({ checked: [0, 7], claimed: [1, 0] }))
    const back = recallDraft('p1', 'itens:a|b', R0)!
    expect(back.checked).toEqual([0])
    expect(back.claimed).toEqual([0])
  })

  it('a alternativa marcada também volta', () => {
    saveDraft('p1', draft({ shape: 'multipla-escolha', values: [], checked: [], choice: 'C' }))
    expect(recallDraft('p1', 'multipla-escolha', R0)?.choice).toBe('C')
  })

  it('um rascunho vazio apaga o que houver, e limpar apaga só aquele problema', () => {
    saveDraft('p1', draft())
    saveDraft('p2', draft())
    saveDraft('p1', draft({ values: ['', ''], checked: [] }))
    expect(recallDraft('p1', 'itens:a|b', R0)).toBeUndefined()
    clearDraft('p2')
    expect(recallDraft('p2', 'itens:a|b', R0)).toBeUndefined()
    expect(store.size, 'nada sobra na sessão').toBe(0)
  })

  it('guarda no máximo 30 problemas, saindo os mais antigos', () => {
    for (let i = 0; i < 32; i++) saveDraft(`p${i}`, draft())
    expect(recallDraft('p0', 'itens:a|b', R0)).toBeUndefined()
    expect(recallDraft('p1', 'itens:a|b', R0)).toBeUndefined()
    expect(recallDraft('p31', 'itens:a|b', R0)).toBeDefined()
  })

  it('a rodada é a identidade das tentativas, não a contagem: outro histórico com o mesmo número descarta o rascunho', () => {
    expect(roundOf(['b', 'a']), 'a ordem não importa').toBe(roundOf(['a', 'b']))
    saveDraft('p1', draft({ round: roundOf(['at-1']) }))
    // um backup restaurado (ou outro aparelho) com uma tentativa diferente na mesma questão: mesma contagem, outra rodada
    expect(recallDraft('p1', 'itens:a|b', roundOf(['at-de-outro-backup']))).toBeUndefined()
    expect(recallDraft('p1', 'itens:a|b', roundOf(['at-1']))).toBeDefined()
  })

  it('restaurar um backup ou apagar o progresso apaga todos os rascunhos, também os de questões sem tentativa', () => {
    saveDraft('p1', draft())
    saveDraft('p2', draft({ round: R1 }))
    clearAllDrafts()
    expect(recallDraft('p1', 'itens:a|b', R0)).toBeUndefined()
    expect(recallDraft('p2', 'itens:a|b', R1)).toBeUndefined()
    expect(store.size).toBe(0)
  })

  it('armazenamento estragado ou indisponível não quebra a tela', () => {
    store.set('atlas.resolucao.rascunho', '{não é json')
    expect(recallDraft('p1', 'itens:a|b', R0)).toBeUndefined()
    saveDraft('p1', draft())
    expect(recallDraft('p1', 'itens:a|b', R0)).toBeDefined()
  })
})
