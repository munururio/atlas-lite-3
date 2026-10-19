import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import bankFile from '../data/olympicBank.json'
import { buildCatalog } from '../state/catalog'
import { olympicOf } from '../state/olympic'
import { buildSkillsView } from '../state/skills'
import { initialState, reducer, type Action, type AtlasState } from '../state/store'
import { challengeGap, challengesFor, nextChallenge, parseOlympicBank, problemLabel, validateProblem, type OlympicProblem } from './olympic'
import { SKILLS } from './skills'

const known = new Set(SKILLS.map((s) => s.id))
const catalog = buildCatalog(initialState)
const run = (state: AtlasState, ...actions: Action[]) => actions.reduce(reducer, state)

// PROBLEMAS DE TESTE — fictícios, com link de exemplo. Não são referências reais.
const problem = (id: string, patch: Partial<OlympicProblem> = {}): OlympicProblem => ({
  id,
  source: { competition: 'Teste', year: 2020, number: id },
  url: `https://example.org/${id}.pdf`,
  skills: ['cnt.pfc'],
  requires: [],
  difficulty: 1,
  origin: 'pessoal',
  ...patch,
})

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-10-21T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('validação: nada entra sem fonte, link https e habilidade', () => {
  const raw = { id: 'p1', source: { competition: 'Olimpíada Exemplo', year: 2003, level: 'Nível 1', phase: '1ª fase', number: 1 }, url: 'https://example.org/p.pdf', skills: ['cnt.pfc', 'cnt.pfc'], requires: ['cnt.pfc', 'fun.fracoes'], difficulty: 2 }

  it('aceita um problema completo e limpa repetições', () => {
    const p = validateProblem(raw, 'pessoal', known) as OlympicProblem
    expect(p).toMatchObject({ skills: ['cnt.pfc'], requires: ['fun.fracoes'], difficulty: 2, origin: 'pessoal' })
    expect(problemLabel(p)).toBe('Olimpíada Exemplo 2003 · Nível 1 · 1ª fase · Questão 1')
  })

  it('recusa com o motivo, sem consertar', () => {
    expect(validateProblem({ ...raw, url: 'http://example.org/p.pdf' }, 'pessoal', known)).toMatch(/https/)
    expect(validateProblem({ ...raw, skills: ['inventada'] }, 'pessoal', known)).toMatch(/desconhecida/)
    expect(validateProblem({ ...raw, skills: [] }, 'pessoal', known)).toMatch(/ao menos uma habilidade/)
    expect(validateProblem({ ...raw, difficulty: 7 }, 'pessoal', known)).toMatch(/1 a 5/)
    expect(validateProblem({ ...raw, source: { ...raw.source, number: '' } }, 'pessoal', known)).toMatch(/número da questão/)
    expect(validateProblem({ ...raw, source: { ...raw.source, year: 'ontem' } }, 'pessoal', known)).toMatch(/ano/)
  })

  it('a seleção do Atlas exige link conferido', () => {
    expect(validateProblem(raw, 'atlas', known)).toMatch(/conferido/)
    expect(validateProblem({ ...raw, verifiedAt: '2026-10-21' }, 'atlas', known)).toMatchObject({ origin: 'atlas' })
  })

  it('o arquivo do banco: só referências oficiais da Olimpíada Exemplo, conferidas, sem enunciado e sem item recusado', () => {
    const { problems, issues } = parseOlympicBank(bankFile, known)
    expect(issues).toEqual([])
    expect(problems.length).toBe(bankFile.problems.length)
    const drive = /^https:\/\/example\.org\/file\/d\/[\w-]+\/view$/
    for (const p of problems) {
      expect(p, p.id).toMatchObject({ origin: 'atlas', verifiedAt: '2026-10-18', source: { competition: 'Olimpíada Exemplo' } })
      expect(p.source.level).toMatch(/^Nível [23]$/)
      expect(p.source.phase).toMatch(/^[12]ª fase$/)
      expect(p.url, p.id).toMatch(drive)
      expect(p.solutionUrl, p.id).toMatch(drive)
      expect(p.id).toBe(`exemplo-${p.source.year}-n${p.source.level!.slice(-1)}-f${p.source.phase![0]}-q${p.source.number.padStart(2, '0')}`)
    }
    // só os campos do formato: nenhum enunciado ou solução copiados para o arquivo
    const fields = new Set(['id', 'source', 'url', 'solutionUrl', 'skills', 'requires', 'difficulty', 'techniques', 'verifiedAt'])
    for (const raw of bankFile.problems) expect(Object.keys(raw).filter((k) => !fields.has(k))).toEqual([])
    // a mesma questão não entra duas vezes
    expect(new Set(problems.map((p) => `${p.url}#${p.source.number}`)).size).toBe(problems.length)
    // prioridade (combinatória e lógica): cada habilidade tem desafio, e as principais têm progressão
    const of = (id: string) => problems.filter((p) => p.skills.includes(id))
    for (const id of ['cnt.pfc', 'cnt.permutacoes', 'cnt.combinacoes', 'cnt.inclusao-exclusao', 'cnt.casa-pombos', 'cnt.probabilidade', 'cnt.prob-condicional', 'log.raciocinio']) {
      expect(of(id).length, id).toBeGreaterThan(0)
    }
    for (const id of ['cnt.pfc', 'cnt.combinacoes', 'cnt.probabilidade', 'log.raciocinio']) {
      expect(new Set(of(id).map((p) => p.difficulty)).size, id).toBeGreaterThanOrEqual(3)
    }
    const dup = { ...raw, verifiedAt: '2026-10-21' }
    expect(parseOlympicBank({ problems: [dup, dup] }, known).issues).toEqual(['p1: id repetido'])
  })
})

describe('recomendação de desafios', () => {
  const stages = (map: Record<string, string>) => (id: string) => (map[id] ?? 'aprender') as never

  it('Cenário F: sem desafio cadastrado, diz isso (não substitui por aulas)', () => {
    const views = challengesFor('cnt.pfc', [], [], stages({ 'cnt.pfc': 'desafiar' }))
    expect(nextChallenge(views)).toBeUndefined()
    expect(challengeGap(views)).toBe('none-registered')
  })

  it('não recomenda desafio cujos pré-requisitos reais você ainda não tem', () => {
    const views = challengesFor('cnt.pfc', [problem('a', { requires: ['cnt.combinacoes'] })], [], stages({ 'cnt.pfc': 'desafiar', 'cnt.combinacoes': 'fixar' }))
    expect(nextChallenge(views)).toBeUndefined()
    expect(challengeGap(views)).toBe('blocked')
    expect(views[0].missing).toEqual(['cnt.combinacoes'])
  })

  it('progressão: o mais fácil acessível primeiro; resolvido sozinho sai da frente', () => {
    const problems = [problem('dificil', { difficulty: 4 }), problem('facil', { difficulty: 1 }), problem('medio', { difficulty: 2 })]
    const ready = stages({ 'cnt.pfc': 'desafiar' })
    expect(nextChallenge(challengesFor('cnt.pfc', problems, [], ready))?.problem.id).toBe('facil')
    const attempts = [{ id: 'x', problemId: 'facil', at: '2026-10-21T10:00:00.000Z', result: 'sozinho' as const }]
    expect(nextChallenge(challengesFor('cnt.pfc', problems, attempts, ready))?.problem.id).toBe('medio')
    const all = ['facil', 'medio', 'dificil'].map((id, i) => ({ id: `a${i}`, problemId: id, at: '2026-10-21T10:00:00.000Z', result: 'sozinho' as const }))
    expect(challengeGap(challengesFor('cnt.pfc', problems, all, ready))).toBe('all-solved')
  })
})

describe('tentativas viram domínio demonstrado', () => {
  const at = (day: number) => `2026-10-${day}T10:00:00.000Z`
  const base = () =>
    run(
      initialState,
      { type: 'declareSkills', skillIds: ['cnt.pfc'], level: 'uso' },
      { type: 'addProblem', problem: problem('a') },
      { type: 'addProblem', problem: problem('b') },
    )
  const attempt = (id: string, problemId: string, result: 'sozinho' | 'com-dica' | 'nao-resolvi', day: number): Action => ({
    type: 'recordAttempt',
    attempt: { id, problemId, result, at: at(day) },
  })
  const stage = (state: AtlasState) => buildSkillsView(state, catalog).status.get('cnt.pfc')!

  it('dois resolvidos sozinho → dominada, com o motivo', () => {
    const state = run(base(), attempt('1', 'a', 'sozinho', 22), attempt('2', 'b', 'sozinho', 23))
    expect(stage(state)).toMatchObject({ stage: 'dominada', challenges: { sozinho: 2, comDica: 0, naoResolvi: 0 } })
    expect(stage(state).reasons.at(-1)).toMatch(/2 desafios diferentes resolvidos sozinho/)
  })

  it('o mesmo problema resolvido duas vezes (ou clique repetido) conta uma vez só', () => {
    const state = run(base(), attempt('1', 'a', 'sozinho', 22), attempt('2', 'a', 'sozinho', 23))
    expect(stage(state)).toMatchObject({ stage: 'desafiar', challenges: { sozinho: 2 } })
    expect(stage(run(state, attempt('3', 'b', 'sozinho', 24))).stage).toBe('dominada')
  })

  it('dois seguidos sem resolver, já nos desafios → volta a consolidar; com dica é neutro', () => {
    const inChallenges = run(base(), attempt('1', 'a', 'sozinho', 22))
    expect(stage(inChallenges).stage).toBe('desafiar')
    const stuck = run(inChallenges, attempt('2', 'b', 'nao-resolvi', 23), attempt('3', 'b', 'nao-resolvi', 24))
    expect(stage(stuck).stage).toBe('consolidar')
    const helped = run(inChallenges, attempt('2', 'b', 'nao-resolvi', 23), attempt('3', 'b', 'com-dica', 24), attempt('4', 'a', 'nao-resolvi', 25))
    expect(stage(helped).stage).toBe('desafiar')
  })

  it('remover um problema remove as tentativas dele; repetir id não duplica', () => {
    let state = run(base(), attempt('1', 'a', 'sozinho', 22))
    expect(run(state, { type: 'addProblem', problem: problem('a') }).olympic?.problems).toHaveLength(2)
    state = run(state, { type: 'removeProblem', problemId: 'a' })
    expect(state.olympic).toEqual({ problems: [problem('b')], attempts: [] })
  })

  it('desfazer a remoção devolve o problema e as tentativas (e a evidência delas)', () => {
    const before = run(base(), attempt('1', 'a', 'sozinho', 22), attempt('2', 'b', 'sozinho', 23), attempt('3', 'a', 'com-dica', 24))
    const lost = before.olympic!.attempts.filter((a) => a.problemId === 'a')
    const removed = run(before, { type: 'removeProblem', problemId: 'a' })
    expect(stage(removed).stage).toBe('desafiar')
    const undone = run(removed, { type: 'addProblem', problem: problem('a'), attempts: lost })
    expect(undone.olympic!.attempts.map((a) => a.id)).toEqual(['1', '2', '3'])
    expect(stage(undone).stage).toBe('dominada')
  })

  it('dados salvos quebrados: problema inválido e tentativa órfã ficam de fora', () => {
    const view = olympicOf({
      olympic: {
        problems: [problem('ok'), { ...problem('ruim'), url: 'javascript:alert(1)' }] as OlympicProblem[],
        attempts: [
          { id: '1', problemId: 'ok', at: at(22), result: 'sozinho' },
          { id: '2', problemId: 'ruim', at: at(22), result: 'sozinho' },
          { id: '3', problemId: 'ok', at: at(22), result: 'talvez' as never },
          { id: '4', problemId: 'ok', at: 'ontem', result: 'sozinho' },
        ],
      },
    })
    expect(view.problems.filter((p) => p.origin === 'pessoal').map((p) => p.id)).toEqual(['ok'])
    expect(view.attempts.map((a) => a.id)).toEqual(['1'])
  })
})
