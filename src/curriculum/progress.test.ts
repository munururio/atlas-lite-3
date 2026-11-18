import { beforeAll, describe, expect, it } from 'vitest'
import { toDateKey } from '../lib/dateKey'
import { getBankSnapshot, loadBank } from '../state/bank'
import { buildCatalog } from '../state/catalog'
import { buildProgressView } from '../state/progress'
import { initialState, reducer, STATE_STORAGE_KEY, type AtlasState } from '../state/store'
import { buildEvidence, type Band, type EvidenceClassification } from './evidence'
import type { Attempt, AttemptResult } from './olympic'
import {
  buildProgress,
  conquestsOf,
  countByBand,
  countByDay,
  countByWeek,
  durationLabel,
  durationShort,
  firstWeekStart,
  progressEntries,
  progressTotals,
  type Progress,
  type ProgressClassification,
} from './progress'

/*
 * PROBLEMAS DE TESTE — fictícios. Não são referências reais nem classificam nada:
 * só exercitam as contas do progresso.
 */
const PFC = 'cnt.pfc'
const DIV = 'num.divisibilidade'

type Cls = EvidenceClassification & ProgressClassification

const cls = (id: string, band: Band, minutes: number, patch: Partial<Cls> = {}): Cls => ({
  id,
  mainSkill: PFC,
  alsoSkills: [],
  band,
  minutes,
  type: 'contagem-com-restricao',
  source: { contest: 'Teste', kind: 'olimpiada', year: 2020, number: id },
  ...patch,
})

/** dia de novembro de 2026, no horário local: o dia de calendário é o mesmo em qualquer fuso */
const at = (day: number, hour = 12) => new Date(2026, 10, day, hour).toISOString()
const key = (day: number) => toDateKey(new Date(2026, 10, day))

let seq = 0
const attempt = (problemId: string, result: AttemptResult, day: number, patch: Partial<Attempt> = {}): Attempt => ({
  id: `t${++seq}`,
  problemId,
  at: at(day),
  result,
  ...patch,
})

/*
 * Novembro de 2026: dia 2 é segunda-feira; "hoje" é terça, 17.
 *   semana de 02/11: a (sozinho, dia 3), b (sozinho, dia 4)
 *   semana de 09/11: c (sozinho, dia 11), d (com dica 1, dia 11), e (não soube começar, dia 13)
 *   semana de 16/11: a de novo (revanche, dia 16), f (achei o caminho, dia 17), p (pessoal, sozinho, 20 min medidos, dia 17)
 */
const CLASSIFICATIONS: Cls[] = [
  cls('a', 'solido', 15),
  cls('b', 'solido', 25, { type: 'paridade' }),
  cls('c', 'solido', 20),
  cls('d', 'forte', 40),
  cls('e', 'forte', 50, { mainSkill: DIV, alsoSkills: [PFC] }),
  cls('f', 'aquecimento', 8, { mainSkill: DIV }),
]
const ATTEMPTS = (): Attempt[] => [
  attempt('a', 'sozinho', 3),
  attempt('b', 'sozinho', 4),
  attempt('c', 'sozinho', 11),
  attempt('d', 'com-dica', 11, { help: 'dica-1', at: at(11, 15) }),
  attempt('e', 'nao-comecei', 13),
  attempt('a', 'sozinho', 16),
  attempt('f', 'caminho', 17),
  attempt('p', 'sozinho', 17, { minutes: 20, at: at(17, 9) }),
]
const PROBLEMS = [
  ...CLASSIFICATIONS.map((c) => ({ id: c.id, skills: [c.mainSkill, ...c.alsoSkills] })),
  { id: 'p', skills: [PFC, DIV] },
]
const NOW = new Date(2026, 10, 17, 18)

const scenario = (attempts = ATTEMPTS(), now = NOW, weeks = 4): Progress =>
  buildProgress({
    attempts,
    problems: PROBLEMS,
    classifications: CLASSIFICATIONS,
    evidence: buildEvidence({ skillIds: [PFC, DIV], problems: PROBLEMS, classifications: CLASSIFICATIONS, attempts, declared: {}, now }),
    skillIds: [PFC, DIV],
    now,
    weeks,
  })

const entries = (attempts = ATTEMPTS()) => progressEntries({ attempts, problems: PROBLEMS, classifications: CLASSIFICATIONS })

describe('tentativas situadas (dia, sentido, inédito, faixa e tempo)', () => {
  it('ordena pelo horário e marca só a 1ª tentativa de cada problema como inédita', () => {
    const list = entries()
    expect(list.map((e) => e.attempt.problemId)).toEqual(['a', 'b', 'c', 'd', 'e', 'a', 'p', 'f'])
    expect(list.map((e) => e.first)).toEqual([true, true, true, true, true, false, true, true])
    // a revanche de "a" foi "sozinho", mas o problema já tinha sido visto: não é inédito resolvido
    expect(list.map((e) => e.solo)).toEqual([true, true, true, false, false, false, true, false])
  })

  it('o sentido vem do registro da tentativa (D2): com ajuda é apoio; "achei o caminho" é estratégia', () => {
    const meaning = Object.fromEntries(entries().map((e) => [`${e.attempt.problemId}@${e.day}`, e.meaning]))
    expect(meaning[`d@${key(11)}`]).toBe('apoio')
    expect(meaning[`e@${key(13)}`]).toBe('sem-evidencia')
    expect(meaning[`f@${key(17)}`]).toBe('estrategia')
    expect(meaning[`a@${key(16)}`]).toBe('independente')
  })

  it('faixa e habilidade vêm da classificação; o problema pessoal não tem faixa e conta para as habilidades cadastradas', () => {
    const byId = new Map(entries().map((e) => [e.attempt.id, e]))
    const of = (problemId: string) => [...byId.values()].find((e) => e.attempt.problemId === problemId)!
    expect(of('d')).toMatchObject({ band: 'forte', skills: [PFC] })
    // "e" tem PFC só como auxiliar: conta para a principal
    expect(of('e')).toMatchObject({ band: 'forte', skills: [DIV] })
    expect(of('p').band).toBeUndefined()
    expect(of('p').skills).toEqual([PFC, DIV])
  })

  it('tempo: o registrado na tentativa vale; sem ele, o estimado da classificação; sem os dois, zero', () => {
    const list = entries([attempt('a', 'sozinho', 3), attempt('a', 'sozinho', 4, { minutes: 7 }), attempt('p', 'ideia', 5), attempt('p', 'ideia', 6, { minutes: 20 })])
    expect(list.map((e) => [e.minutes, e.measured])).toEqual([[15, false], [7, true], [0, false], [20, true]])
  })

  it('tentativa com data ilegível fica de fora, sem derrubar as contas', () => {
    expect(entries([attempt('a', 'sozinho', 3), { ...attempt('b', 'sozinho', 4), at: 'ontem' }]).map((e) => e.attempt.problemId)).toEqual(['a'])
  })
})

describe('por dia e por semana', () => {
  it('por dia: um período por dia, com zero nos dias sem tentativa', () => {
    const days = countByDay(entries(), key(9), key(17))
    expect(days.map((d) => d.start)).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17].map(key))
    expect(days.map((d) => d.attempts)).toEqual([0, 0, 2, 0, 1, 0, 0, 1, 2])
    expect(days[2]).toMatchObject({ solo: 1, minutes: 60, byMeaning: { independente: 1, estrategia: 0, apoio: 1, 'sem-evidencia': 0 } })
  })

  it('por semana: de segunda a domingo, as últimas N contando a atual', () => {
    expect(firstWeekStart(key(17), 4)).toBe(toDateKey(new Date(2026, 9, 26)))
    const weeks = countByWeek(entries(), key(17), 4)
    expect(weeks.map((w) => w.start)).toEqual([toDateKey(new Date(2026, 9, 26)), key(2), key(9), key(16)])
    expect(weeks.map((w) => w.attempts)).toEqual([0, 2, 3, 3])
    expect(weeks.map((w) => w.solo)).toEqual([0, 2, 1, 1])
    expect(weeks[2].byMeaning).toEqual({ independente: 1, estrategia: 0, apoio: 1, 'sem-evidencia': 1 })
    // 15 (revanche de "a") + 8 ("f") + 20 medidos ("p")
    expect(weeks[3].minutes).toBe(43)
  })

  it('domingo fecha a semana; a segunda seguinte abre outra', () => {
    const list = entries([attempt('a', 'sozinho', 8), attempt('b', 'sozinho', 9)])
    expect(countByWeek(list, key(9), 2).map((w) => [w.start, w.attempts])).toEqual([[key(2), 1], [key(9), 1]])
  })

  it('o que é mais antigo que a janela, ou tem data depois de hoje, não entra nas semanas', () => {
    const list = entries([attempt('a', 'sozinho', 3), attempt('b', 'sozinho', 12), attempt('c', 'sozinho', 20)])
    expect(countByWeek(list, key(17), 2).map((w) => w.attempts)).toEqual([1, 0])
  })
})

describe('totais', () => {
  it('tentativas, problemas diferentes, inéditos resolvidos sozinho, dias de treino e tempo', () => {
    expect(progressTotals(entries(), key(17))).toMatchObject({
      attempts: 8,
      problems: 7,
      solo: 4,
      activeDays: 6,
      // a 15 + b 25 + c 20 + d 40 + e 50 + a 15 + f 8 + p 20 (medidos)
      minutes: 193,
      measuredAttempts: 1,
      first: key(3),
      last: key(17),
    })
  })

  it('a semana atual e a anterior', () => {
    const totals = progressTotals(entries(), key(17))
    expect(totals.week).toEqual({ attempts: 3, solo: 1, days: 2, minutes: 43 })
    expect(totals.previousWeek).toEqual({ attempts: 3, solo: 1, days: 2, minutes: 110 })
  })

  it('sem tentativa: tudo zero, sem primeira nem última data', () => {
    const totals = progressTotals([], key(17))
    expect(totals).toMatchObject({ attempts: 0, problems: 0, solo: 0, activeDays: 0, minutes: 0 })
    expect(totals.first).toBeUndefined()
    expect(totals.last).toBeUndefined()
  })
})

describe('por faixa', () => {
  it('tempo, tentativas e problemas em cada faixa; o que não tem faixa fica à parte', () => {
    const { bands, unclassified } = countByBand(entries())
    expect(bands.map((b) => b.band)).toEqual(['aquecimento', 'solido', 'forte', 'profundo', 'extremo'])
    expect(bands.map((b) => [b.attempts, b.problems, b.solo, b.minutes])).toEqual([
      [1, 1, 0, 8],
      // "a" duas vezes: 4 tentativas, 3 problemas, 3 inéditos resolvidos; 15 + 25 + 20 + 15
      [4, 3, 3, 75],
      [2, 2, 0, 90],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ])
    expect(unclassified).toEqual({ attempts: 1, problems: 1, solo: 1, minutes: 20 })
  })

  it('a soma das faixas e do que não tem faixa é o total', () => {
    const list = entries()
    const { bands, unclassified } = countByBand(list)
    const totals = progressTotals(list, key(17))
    expect(bands.reduce((n, b) => n + b.attempts, 0) + unclassified.attempts).toBe(totals.attempts)
    expect(bands.reduce((n, b) => n + b.minutes, 0) + unclassified.minutes).toBe(totals.minutes)
  })
})

describe('conquistas e evolução por habilidade', () => {
  it('a conquista vem da evidência (3 inéditos sozinho, 2 tipos, 7 dias), com a data em que os critérios fecharam', () => {
    const p = scenario()
    expect(p.conquests).toEqual([{ skillId: PFC, band: 'solido', at: at(11), day: key(11), revalidate: false }])
    expect(p.skills.find((s) => s.skillId === PFC)!.conquests).toHaveLength(1)
    expect(p.skills.find((s) => s.skillId === DIV)!.conquests).toEqual([])
  })

  it('sem os critérios da faixa, nenhuma conquista: o progresso não inventa regra', () => {
    expect(scenario(ATTEMPTS().slice(0, 2)).conquests).toEqual([])
  })

  it('conquistas saem em ordem de data, e a faixa "a revalidar" continua conquistada', () => {
    const evidence = buildEvidence({ skillIds: [PFC, DIV], problems: PROBLEMS, classifications: CLASSIFICATIONS, attempts: ATTEMPTS(), declared: {}, now: new Date(2027, 5, 1) })
    // mais de 120 dias sem tentativa: a revalidar por tempo
    expect(conquestsOf(evidence, [DIV, PFC])).toEqual([{ skillId: PFC, band: 'solido', at: at(11), day: key(11), revalidate: true }])
  })

  it('inéditos resolvidos sozinho, acumulado por semana, contando o que veio antes da janela', () => {
    expect(scenario().soloByWeek.map((w) => w.total)).toEqual([0, 2, 3, 4])
    // com 2 semanas à vista, os 2 da semana de 02/11 entram como base
    expect(scenario(ATTEMPTS(), NOW, 2).soloByWeek.map((w) => w.total)).toEqual([3, 4])
  })

  it('cada habilidade com tentativa tem as suas contas e as suas semanas', () => {
    const p = scenario()
    const pfc = p.skills.find((s) => s.skillId === PFC)!
    // a, b, c, d, a (revanche) e o pessoal p; "e" tem PFC só como auxiliar
    expect(pfc).toMatchObject({ attempts: 6, problems: 5, solo: 4, minutes: 135, last: key(17) })
    expect(pfc.weeks.map((w) => [w.attempts, w.solo])).toEqual([[0, 0], [2, 2], [2, 1], [2, 1]])
    expect(pfc.evidence.capacity).toBe('solido')
    const div = p.skills.find((s) => s.skillId === DIV)!
    expect(div).toMatchObject({ attempts: 3, problems: 3, solo: 1, minutes: 78 })
    expect(div.weeks.map((w) => w.attempts)).toEqual([0, 0, 1, 2])
  })

  it('a lista começa pela habilidade trabalhada mais recentemente; no empate, pela que tem mais tentativas', () => {
    expect(scenario().skills.map((s) => s.skillId)).toEqual([PFC, DIV])
    // sem o dia 16 e o 17, a última de PFC é dia 11 e a de DIV é dia 13
    expect(scenario(ATTEMPTS().slice(0, 5)).skills.map((s) => s.skillId)).toEqual([DIV, PFC])
  })

  it('habilidade sem tentativa não aparece', () => {
    expect(scenario([attempt('f', 'sozinho', 17)]).skills.map((s) => s.skillId)).toEqual([DIV])
  })
})

describe('o progresso inteiro', () => {
  it('sem tentativa nenhuma: zeros, as cinco faixas vazias e nenhuma habilidade', () => {
    const p = scenario([])
    expect(p.totals.attempts).toBe(0)
    expect(p.weeks).toHaveLength(4)
    expect(p.weeks.every((w) => w.attempts === 0)).toBe(true)
    expect(p.bands.map((b) => b.minutes)).toEqual([0, 0, 0, 0, 0])
    expect(p.conquests).toEqual([])
    expect(p.skills).toEqual([])
  })

  it('os dias vão da segunda-feira da 1ª semana até hoje, e somam o mesmo que as semanas', () => {
    const p = scenario()
    expect(p.today).toBe(key(17))
    expect(p.days[0].start).toBe(p.weeks[0].start)
    expect(p.days.at(-1)!.start).toBe(key(17))
    // 3 semanas inteiras + segunda e terça
    expect(p.days).toHaveLength(23)
    expect(p.days.reduce((n, d) => n + d.attempts, 0)).toBe(p.weeks.reduce((n, w) => n + w.attempts, 0))
  })

  it('por padrão, 12 semanas', () => {
    const p = buildProgress({ attempts: [], problems: [], classifications: [], evidence: new Map(), skillIds: [], now: NOW })
    expect(p.weeks).toHaveLength(12)
  })
})

describe('durationLabel', () => {
  it('minutos, horas cheias e horas com minutos', () => {
    expect([0, 8, 59.6, 60, 135, 600].map(durationLabel)).toEqual(['0 min', '8 min', '1 h', '1 h', '2 h 15 min', '10 h'])
  })

  it('forma curta, para os indicadores', () => {
    expect([0, 8, 60, 125, 693].map(durationShort)).toEqual(['0 min', '8 min', '1h', '2h05', '11h33'])
  })
})

describe('com o estado e o banco reais (o que o app grava no PR-P1)', () => {
  beforeAll(loadBank)

  // três problemas reais de Sólido com PFC como habilidade principal (os do e2e do PR-P2)
  const SOLID = ['p-2', 'p-5', 'p-1']
  const record = (state: AtlasState, problemId: string, day: number, result: AttemptResult = 'sozinho'): AtlasState =>
    reducer(state, { type: 'recordAttempt', attempt: { id: `r${++seq}`, problemId, at: at(day), result } })

  it('lê as tentativas gravadas pela ação do app, sem mudar o estado nem o formato salvo', () => {
    let state = initialState
    state = record(state, SOLID[0], 3)
    state = record(state, SOLID[1], 4)
    state = record(state, SOLID[2], 11)
    state = record(state, 'p-7', 13, 'nao-comecei')
    const saved = JSON.stringify(state)

    const p = buildProgressView(state, buildCatalog(state), NOW)
    expect(JSON.stringify(state), 'o progresso só lê').toBe(saved)
    expect(STATE_STORAGE_KEY).toBe('atlas.state.v1')

    const minutes = (id: string) => getBankSnapshot().classifications.find((c) => c.id === id)!.minutes
    expect(p.totals).toMatchObject({ attempts: 4, problems: 4, solo: 3, activeDays: 4 })
    expect(p.totals.minutes).toBe([...SOLID, 'p-7'].reduce((n, id) => n + minutes(id), 0))
    expect(p.bands.find((b) => b.band === 'solido')).toMatchObject({ attempts: 3, problems: 3, solo: 3, minutes: SOLID.reduce((n, id) => n + minutes(id), 0) })
    expect(p.bands.find((b) => b.band === 'forte')).toMatchObject({ attempts: 1, solo: 0 })
    expect(p.unclassified.attempts).toBe(0)
    // a conquista é a mesma que a Trilha mostra (evidência do PR-P2)
    expect(p.conquests.map((c) => [c.skillId, c.band, c.day])).toEqual([[PFC, 'solido', key(11)]])
    expect(p.skills.map((s) => s.skillId)).toEqual([PFC])
    expect(p.skills[0].evidence.workBand).toBe('forte')
  })

  it('tentativa de problema que não existe mais é ignorada, como no resto do app', () => {
    const state = record(record(initialState, SOLID[0], 3), 'nao-existe', 4)
    expect(buildProgressView(state, buildCatalog(state), NOW).totals.attempts).toBe(1)
  })
})
