import '../test/vocabulary'
import { describe, expect, it } from 'vitest'
import { buildEvidence, type Band } from '../curriculum/evidence'
import type { DeclaredLevel } from '../curriculum/knowledge'
import type { Attempt, AttemptResult, OlympicProblemV2 } from '../curriculum/olympic'
import { planSession, skillSignal, type SelectorState, type UnNeed } from '../curriculum/select'
import { SKILLS } from '../curriculum/skills'
import { isFirstTry, theoryConsequence } from './missingText'

/*
 * D11 (opção a): só o texto da consequência de "Teoria" mudou. Este teste compara o texto com a regra de verdade
 * (`skillSignal` e `planSession` de `curriculum/select.ts`), caso a caso: onde o texto diz que a aula entra, o sinal
 * nasce; onde diz que não entra (ou que depende de algo), a regra concorda. Problemas fictícios, como em select.test.ts.
 */
const PFC = 'cnt.pfc'
const DIV = 'num.divisibilidade'
const ALL = SKILLS.map((s) => s.id)
const problem = (id: string, band: Band, mainSkill = PFC, sameAs: string[] = []): OlympicProblemV2 => ({
  id,
  source: { contest: 'Teste', kind: 'olimpiada', year: 2020, number: id },
  links: { statement: 'https://example.org/prova.pdf', solution: 'https://example.org/solucao.pdf', solutionKind: 'oficial' },
  format: 'resposta',
  type: 'contagem-com-restricao',
  mainSkill,
  alsoSkills: [],
  requires: [],
  solutionTechniques: ['casos'],
  band,
  withinBand: 'media',
  comparedTo: ['ancora'],
  confidence: 'media',
  minutes: 20,
  review: { status: 'ia-dupla', from: 'solucao-oficial', at: '2026-10-25' },
  sameAs,
  verifiedAt: '2026-10-25',
  origin: 'atlas',
})
const at = (day: number) => new Date(Date.UTC(2026, 8, day, 12)).toISOString()
let seq = 0
const attempt = (problemId: string, result: AttemptResult, day: number, missing?: 'teoria', patch: Partial<Attempt> = {}): Attempt => ({
  id: `m${++seq}`, problemId, at: at(day), result, ...(missing && { missing }), ...patch,
})
const problems = [
  problem('s1', 'solido'), problem('s2', 'solido'), problem('s3', 'solido'), problem('f1', 'forte'),
  ...['d1', 'd2', 'd3', 'd4'].map((id) => problem(id, 'solido', DIV)),
  // o mesmo problema em outra fonte (sameAs), nos dois sentidos
  problem('s4', 'solido'), problem('s4-outra-fonte', 'solido', PFC, ['s4']),
]
// "Sei usar": a faixa de trabalho de PFC é Sólido
const declared: Record<string, DeclaredLevel> = { [PFC]: 'uso', [DIV]: 'uso' }
const stateOf = (attempts: Attempt[]): SelectorState => ({
  problems,
  attempts,
  inProgress: {},
  evidence: buildEvidence({
    skillIds: ALL,
    problems: problems.map((p) => ({ id: p.id, skills: [p.mainSkill] })),
    classifications: problems,
    attempts,
    declared: Object.fromEntries(Object.entries(declared).map(([id, level]) => [id, { level, at: at(0) }])),
    now: new Date(at(30)),
  }),
  theoryKnown: new Set(ALL),
})
const signal = (attempts: Attempt[]) => skillSignal(stateOf(attempts), PFC)
// o texto como a tela o monta: o resultado, a ajuda vista e se a tentativa é a primeira no problema (a mesma leitura do seletor)
const text = (attempts: Attempt[], last = attempts.at(-1)!) =>
  theoryConsequence({ result: last.result, help: last.help, firstTry: isFirstTry(last, attempts, problems) })

describe('D11: o texto de "Teoria" diz o que a regra faz', () => {
  it('inédito, na faixa de trabalho, sem sucesso, e a última tentativa: o texto diz que entra, e o sinal nasce', () => {
    for (const result of ['nao-comecei', 'ideia', 'com-dica'] as const) {
      const attempts = [attempt('s1', result, 1, 'teoria')]
      expect(signal(attempts), result).toBe('faltou-teoria')
      expect(text(attempts)).toMatch(/^Se o problema era da sua faixa de trabalho, a aula do curso e uma Fixação entram antes do próximo problema desta habilidade/)
    }
  })

  it('fora da faixa de trabalho: o texto condiciona à faixa, e o sinal não nasce', () => {
    const attempts = [attempt('f1', 'nao-comecei', 1, 'teoria')]
    expect(signal(attempts)).toBeUndefined()
    expect(text(attempts)).toContain('Se o problema era da sua faixa de trabalho')
  })

  it('outra tentativa da habilidade depois: o texto avisa, e o sinal some', () => {
    const attempts = [attempt('s1', 'nao-comecei', 1, 'teoria'), attempt('s2', 'ideia', 2)]
    expect(signal(attempts)).toBeUndefined()
    expect(text(attempts.slice(0, 1))).toContain('Não entram se você tentar outro problema dela antes')
  })

  it('"Achei o caminho" conta como estratégia: o texto diz que não entra, e o sinal não nasce', () => {
    const attempts = [attempt('s1', 'caminho', 1, 'teoria')]
    expect(signal(attempts)).toBeUndefined()
    expect(text(attempts)).toBe('Com "Achei o caminho", a aula não entra: o caminho já conta como estratégia.')
  })

  it('"Achei o caminho" COM ajuda vista conta como apoio: o sinal nasce, e o texto é o de sempre (a aula entra nas condições)', () => {
    for (const help of ['dica-1', 'dica-2', 'solucao'] as const) {
      const attempts = [attempt('s1', 'caminho', 1, 'teoria', { help })]
      expect(signal(attempts), help).toBe('faltou-teoria')
      expect(text(attempts)).toMatch(/^Se o problema era da sua faixa de trabalho, a aula do curso e uma Fixação entram/)
      expect(text(attempts)).not.toContain('Achei o caminho')
    }
  })

  it('o mesmo problema em outra fonte (sameAs) já tentado: não é inédito para o seletor nem para o texto, nos dois sentidos', () => {
    for (const [before, after] of [['s4', 's4-outra-fonte'], ['s4-outra-fonte', 's4']]) {
      const attempts = [attempt(before, 'nao-comecei', 1), attempt(after, 'nao-comecei', 2, 'teoria')]
      expect(signal(attempts), `${before} → ${after}`).toBeUndefined()
      expect(text(attempts)).toBe('Você já tinha tentado este problema: esta marcação não põe a aula na sessão.')
    }
  })

  it('empate de horário: vale a ordem da lista, como no seletor', () => {
    const first = attempt('s2', 'nao-comecei', 1)
    const second = attempt('s2', 'nao-comecei', 1, 'teoria')
    // a marcada vem depois na lista: não é a primeira
    expect(signal([first, second])).toBeUndefined()
    expect(isFirstTry(second, [first, second], problems)).toBe(false)
    // a marcada vem antes na lista, no mesmo milissegundo: é a primeira (e o sinal olha a última tentativa, que não é ela)
    expect(isFirstTry(second, [second, first], problems)).toBe(true)
    expect(isFirstTry(first, [second, first], problems)).toBe(false)
  })

  it('problema já tentado antes (não inédito): o texto diz que não entra, e o sinal não nasce', () => {
    const attempts = [attempt('s1', 'nao-comecei', 1), attempt('s1', 'nao-comecei', 2, 'teoria')]
    expect(signal(attempts)).toBeUndefined()
    expect(text(attempts)).toBe('Você já tinha tentado este problema: esta marcação não põe a aula na sessão.')
  })

  it('"Só problemas hoje" e falta de tempo: a aula fica de fora daquela sessão, como o texto diz ("primeira sessão com tempo e sem…")', () => {
    const state = stateOf([attempt('s1', 'nao-comecei', 1, 'teoria')])
    const un: UnNeed[] = [{ id: 'un:aula-pfc', skillId: PFC, reason: 'faltou-teoria', minutes: 20 }]
    const onlyProblems = planSession({ ...state, focus: [PFC, DIV], un, onlyProblems: true })
    expect(onlyProblems.unLeftOut).toEqual([{ id: 'un:aula-pfc', why: 'so-problemas' }])
    const noRoom = planSession({ ...state, focus: [PFC, DIV], un: [{ ...un[0], minutes: 70 }] })
    expect(noRoom.unLeftOut).toEqual([{ id: 'un:aula-pfc', why: 'nao-coube' }])
    // e o problema da habilidade espera por ela: não entra nesta sessão
    expect(noRoom.items.some((i) => i.kind === 'problema' && i.skillId === PFC)).toBe(false)
    const room = planSession({ ...state, focus: [PFC, DIV], un })
    expect(room.items.some((i) => i.kind === 'un' && i.id === 'un:aula-pfc')).toBe(true)
    const said = text([attempt('s2', 'nao-comecei', 1, 'teoria')])
    expect(said).toContain('na primeira sessão com tempo para elas e sem "Só problemas hoje"')
  })

  it('o texto também diz as condições do plano: habilidade na frente e material disponível', () => {
    const said = text([attempt('s3', 'nao-comecei', 1, 'teoria')])
    expect(said).toContain('se a habilidade não estiver na frente do seu caminho')
    expect(said).toContain('se faltar material')
  })
})
