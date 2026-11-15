import { beforeAll, describe, expect, it } from 'vitest'
import { getBankSnapshot, loadBank } from '../state/bank'
import { buildCatalog } from '../state/catalog'
import { olympicOf } from '../state/olympic'
import { buildSkillsView } from '../state/skills'
import { initialState, reducer, type Action, type AtlasState } from '../state/store'
import {
  BAND_LABEL,
  bandLine,
  buildEvidence,
  evidenceHeadline,
  CONFIDENCE_LABEL,
  LEGACY_RULE_END,
  type Band,
  type EvidenceClassification,
  type SkillEvidence,
} from './evidence'
import type { DeclaredLevel } from './knowledge'
import type { Attempt, AttemptResult, HelpLevel } from './olympic'

/*
 * PROBLEMAS DE TESTE — fictícios. Não são referências reais nem classificam nada:
 * só exercitam as regras de D3, D4 e D6.
 */
const SKILL = 'cnt.pfc'
const OTHER = 'num.divisibilidade'

const cls = (id: string, band: Band, patch: Partial<EvidenceClassification> = {}): EvidenceClassification => ({
  id,
  mainSkill: SKILL,
  alsoSkills: [],
  band,
  type: 'contagem-com-restricao',
  source: { contest: 'Teste', kind: 'olimpiada', year: 2020, number: id },
  ...patch,
})

/** dia N a partir de 01/09/2026, ao meio-dia (UTC): o mesmo dia em qualquer fuso usado nos testes */
const at = (day: number) => new Date(Date.UTC(2026, 8, day, 12)).toISOString()

let seq = 0
const attempt = (problemId: string, result: AttemptResult, day: number, patch: Partial<Attempt> = {}): Attempt => ({
  id: `t${++seq}`,
  problemId,
  at: at(day),
  result,
  ...patch,
})

interface Scenario {
  classifications: EvidenceClassification[]
  attempts: Attempt[]
  declared?: DeclaredLevel
  /** dia de "hoje" (padrão: logo depois da última tentativa) */
  today?: number
  /** problemas sem classificação (pessoais): id → habilidades cadastradas */
  personal?: Record<string, string[]>
}

const evidence = (s: Scenario, skillId = SKILL): SkillEvidence => {
  const last = Math.max(1, ...s.attempts.map((a) => Math.round((Date.parse(a.at) - Date.parse(at(0))) / 86_400_000)))
  return buildEvidence({
    skillIds: [SKILL, OTHER],
    problems: [
      ...s.classifications.map((c) => ({ id: c.id, skills: [c.mainSkill, ...c.alsoSkills] })),
      ...Object.entries(s.personal ?? {}).map(([id, skills]) => ({ id, skills })),
    ],
    classifications: s.classifications,
    attempts: s.attempts,
    declared: s.declared ? { [SKILL]: { level: s.declared, at: at(0) } } : {},
    now: new Date(at(s.today ?? last)),
  }).get(skillId)!
}

const band = (e: SkillEvidence, b: Band) => e.bands.find((x) => x.band === b)!

/** Três problemas de Sólido, de dois tipos, resolvidos sozinho nos dias 1, 2 e 9: o mínimo de D3. */
const solid3 = (): Scenario => ({
  classifications: [cls('a', 'solido'), cls('b', 'solido', { type: 'paridade' }), cls('c', 'solido')],
  attempts: [attempt('a', 'sozinho', 1), attempt('b', 'sozinho', 2), attempt('c', 'sozinho', 9)],
})

describe('conquista de uma faixa (D3): cada critério isolado', () => {
  it('3 problemas diferentes, de 2 tipos, em dias separados por 7 ou mais → conquistada, com a data', () => {
    const e = evidence(solid3())
    expect(band(e, 'solido')).toMatchObject({ state: 'conquistada', solved: 3, variety: 2, days: 2, conqueredAt: at(9) })
    expect(e.capacity).toBe('solido')
    expect(e.workBand).toBe('forte')
  })

  it('critério 1: dois resolvidos sozinho não bastam; o mesmo problema não conta duas vezes', () => {
    const two = solid3()
    two.attempts[1] = attempt('a', 'sozinho', 2)
    const e = evidence(two)
    expect(band(e, 'solido')).toMatchObject({ state: 'em-treino', solved: 2 })
    expect(e.capacity).toBeUndefined()
  })

  it('critério 2: três do mesmo tipo e da mesma fonte não bastam; outra fonte, ou técnicas confirmadas, bastam', () => {
    const same = solid3()
    same.classifications[1] = cls('b', 'solido')
    expect(band(evidence(same), 'solido')).toMatchObject({ state: 'em-treino', solved: 3, variety: 1, days: 2 })

    const otherSource = solid3()
    otherSource.classifications[1] = cls('b', 'solido', { source: { contest: 'Outra', kind: 'olimpiada', year: 2020, number: '1' } })
    expect(band(evidence(otherSource), 'solido')).toMatchObject({ state: 'conquistada', types: 1, sources: 2 })

    // a mesma competição em outro acervo (prova × banco de questões) é outra fonte
    const otherKind = solid3()
    otherKind.classifications[1] = cls('b', 'solido', { source: { contest: 'Teste', kind: 'banco', year: 2020, number: '1' } })
    expect(band(evidence(otherKind), 'solido').sources).toBe(2)

    // técnicas: só as que você confirmou, e de problemas diferentes
    const techniques = solid3()
    techniques.classifications[1] = cls('b', 'solido')
    techniques.attempts[0] = attempt('a', 'sozinho', 1, { techniques: ['casos'] })
    techniques.attempts[1] = attempt('b', 'sozinho', 2, { techniques: ['Simetria'] })
    expect(band(evidence(techniques), 'solido')).toMatchObject({ state: 'conquistada', types: 1, sources: 1, techniques: 2 })
    const oneProblem = solid3()
    oneProblem.classifications[1] = cls('b', 'solido')
    oneProblem.attempts[0] = attempt('a', 'sozinho', 1, { techniques: ['casos', 'simetria'] })
    expect(band(evidence(oneProblem), 'solido')).toMatchObject({ state: 'em-treino', techniques: 1 })
  })

  it('critério 3: tudo na mesma semana não basta; o 7º dia depois do primeiro basta', () => {
    const week = solid3()
    week.attempts[2] = attempt('c', 'sozinho', 7)
    expect(band(evidence(week), 'solido')).toMatchObject({ state: 'em-treino', solved: 3, variety: 2, days: 1 })
    week.attempts[2] = attempt('c', 'sozinho', 8)
    expect(band(evidence(week), 'solido')).toMatchObject({ state: 'conquistada', days: 2 })
  })

  it('critério 4: uma falha não bloqueia; várias pesam, e sucessos novos recuperam', () => {
    const more = (...extra: Array<[string, AttemptResult, number]>): Scenario => {
      const s = solid3()
      for (const [id, result, day] of extra) {
        s.classifications.push(cls(id, 'solido'))
        s.attempts.push(attempt(id, result, day))
      }
      return s
    }
    // uma falha isolada, antes ou no meio: 3 de 4
    const one = evidence(more(['f1', 'nao-comecei', 3]))
    expect(band(one, 'solido')).toMatchObject({ state: 'conquistada', recent: { good: 3, total: 4 } })
    // três falhas antes do 3º resolvido: 3 de 6, não conquista
    const many = more(['f1', 'nao-comecei', 3], ['f2', 'ideia', 4], ['f3', 'com-dica', 5])
    expect(band(evidence(many), 'solido')).toMatchObject({ state: 'em-treino', solved: 3, variety: 2, days: 2, recent: { good: 3, total: 6 } })
    expect(bandLine(band(evidence(many), 'solido'))).toMatch(/3 de 6 nas últimas tentativas/)
    // "achei o caminho" conta para a taxa (não para os 3): as falhas antigas saem da janela de 6
    const stillLow = evidence({
      classifications: [...many.classifications, cls('g1', 'solido'), cls('g2', 'solido')],
      attempts: [...many.attempts, attempt('g1', 'caminho', 10), attempt('g2', 'caminho', 11)],
    })
    expect(band(stillLow, 'solido')).toMatchObject({ state: 'em-treino', recent: { good: 3, total: 6 } })
    const recovered = evidence({
      classifications: [...many.classifications, cls('g1', 'solido'), cls('g2', 'solido'), cls('g3', 'solido')],
      attempts: [...many.attempts, attempt('g1', 'caminho', 10), attempt('g2', 'caminho', 11), attempt('g3', 'caminho', 12)],
    })
    expect(band(recovered, 'solido')).toMatchObject({ state: 'conquistada', solved: 3, conqueredAt: at(12), recent: { good: 4, total: 6 } })
  })

  it('uma faixa não conquista a outra: resolver Sólido não conta para Forte, nem Forte para Sólido', () => {
    const s = solid3()
    s.classifications[2] = cls('c', 'forte')
    const e = evidence(s)
    expect(band(e, 'solido')).toMatchObject({ state: 'em-treino', solved: 2 })
    expect(band(e, 'forte')).toMatchObject({ state: 'em-treino', solved: 1 })
  })
})

describe('o que nunca conta para conquistar (H, marco 2, item 5)', () => {
  const withThird = (third: Attempt[]): Scenario => {
    const s = solid3()
    s.attempts.splice(2, 1, ...third)
    return s
  }

  it('"com dica" nunca conquista, com qualquer ajuda', () => {
    for (const help of [undefined, 'dica-1', 'dica-2', 'solucao'] as Array<HelpLevel | undefined>) {
      const e = evidence(withThird([attempt('c', 'com-dica', 9, help && { help })]))
      expect(band(e, 'solido'), String(help)).toMatchObject({ state: 'em-treino', solved: 2, supported: 1 })
    }
    // nem dez "com dica" conquistam
    const many: Scenario = { classifications: [], attempts: [] }
    for (let i = 0; i < 10; i++) {
      many.classifications.push(cls(`p${i}`, 'solido', { type: i % 2 ? 'paridade' : 'contagem-com-restricao' }))
      many.attempts.push(attempt(`p${i}`, 'com-dica', 1 + i * 3))
    }
    expect(band(evidence(many), 'solido')).toMatchObject({ state: 'em-treino', solved: 0 })
    expect(evidence(many).capacity).toBeUndefined()
  })

  it('solução lida nunca conta: nem na mesma tentativa, nem numa revanche depois', () => {
    // a ajuda fica registrada na tentativa (o app grava "com dica" com a solução)
    const read = evidence(withThird([attempt('c', 'com-dica', 9, { help: 'solucao' })]))
    expect(band(read, 'solido').state).toBe('em-treino')
    // e um "sozinho" gravado com ajuda (dado antigo ou importado) também não é independente
    const odd = evidence(withThird([attempt('c', 'sozinho', 9, { help: 'solucao' })]))
    expect(band(odd, 'solido')).toMatchObject({ state: 'em-treino', solved: 2 })
    // revanche: o problema já foi visto (e a solução fica à vista depois da 1ª tentativa)
    const rematch = evidence(withThird([attempt('c', 'nao-comecei', 3), attempt('c', 'sozinho', 20)]))
    expect(band(rematch, 'solido')).toMatchObject({ state: 'em-treino', solved: 2, rematches: 1 })
    // a revanche não é sucesso nem falha: fica fora da taxa
    expect(band(rematch, 'solido').recent).toEqual({ good: 2, total: 3 })
  })

  it('"achei o caminho" e "tive uma ideia" não são resolução independente', () => {
    for (const result of ['caminho', 'ideia', 'nao-comecei', 'nao-resolvi'] as const) {
      expect(band(evidence(withThird([attempt('c', result, 9)])), 'solido'), result).toMatchObject({ state: 'em-treino', solved: 2 })
    }
  })
})

describe('só a habilidade principal conquista (H, marco 2, item 6)', () => {
  const s = (): Scenario => {
    const base = solid3()
    base.classifications = base.classifications.map((c) => ({ ...c, alsoSkills: [OTHER] }))
    return base
  }

  it('a principal conquista; a auxiliar recebe evidência de uso, sem somar para os 3', () => {
    expect(band(evidence(s()), 'solido')).toMatchObject({ state: 'conquistada', solved: 3 })
    const aux = evidence(s(), OTHER)
    expect(band(aux, 'solido')).toMatchObject({ state: 'nao-iniciada', solved: 0, used: 3 })
    expect(aux.capacity).toBeUndefined()
    expect(aux.workBand).toBe('aquecimento')
    expect(aux.reasons.join(' ')).toMatch(/auxiliar/)
  })

  it('uma resolução soma para exatamente uma habilidade', () => {
    const all = buildEvidence({
      skillIds: [SKILL, OTHER, 'log.invariantes'],
      problems: [],
      classifications: [cls('a', 'forte', { alsoSkills: [OTHER, 'log.invariantes'] })],
      attempts: [attempt('a', 'sozinho', 1)],
      declared: {},
      now: new Date(at(2)),
    })
    const solved = [...all.values()].map((e) => e.bands.reduce((n, b) => n + b.solved, 0))
    expect(solved).toEqual([1, 0, 0])
  })
})

describe('ponto de partida (D4): declarada não é conquistada', () => {
  it('cada declaração marca as faixas e a faixa de trabalho inicial', () => {
    const expected: Record<DeclaredLevel, [Band[], Band]> = {
      'nao-estudei': [[], 'aquecimento'],
      teoria: [[], 'aquecimento'],
      uso: [['aquecimento'], 'solido'],
      domino: [['aquecimento', 'solido'], 'forte'],
    }
    for (const [level, [declared, work]] of Object.entries(expected) as Array<[DeclaredLevel, [Band[], Band]]>) {
      const e = evidence({ classifications: [], attempts: [], declared: level })
      expect(e.bands.filter((b) => b.state === 'declarada').map((b) => b.band), level).toEqual(declared)
      expect(e.workBand, level).toBe(work)
      expect(e.bands.find((b) => b.work)?.band, level).toBe(work)
      // sem resolver nada sozinho, não há capacidade demonstrada, e a confiança é pouca
      expect(e.capacity, level).toBeUndefined()
      expect(e.confidence, level).toBe('pouca')
    }
    expect(evidence({ classifications: [], attempts: [] }).workBand).toBe('aquecimento')
  })

  it('"Domino" começa em Forte e nunca encerra os desafios', () => {
    const e = evidence({ classifications: [], attempts: [], declared: 'domino' })
    expect(e.workBand).toBe('forte')
    expect(band(e, 'forte')).toMatchObject({ state: 'nao-iniciada', work: true })
    expect(e.bands.some((b) => b.state === 'conquistada')).toBe(false)
    expect(e.reasons.join(' ')).toMatch(/Aquecimento e Sólido declaradas.*Forte/)
  })

  it('a conquista vale mais que a declaração, e a faixa de trabalho é a primeira acima da maior das duas', () => {
    // "Sei usar" + Sólido conquistada → Forte; Aquecimento continua só declarada
    const up = evidence({ ...solid3(), declared: 'uso' })
    expect(up.bands.map((b) => b.state)).toEqual(['declarada', 'conquistada', 'nao-iniciada', 'nao-iniciada', 'nao-iniciada'])
    expect(up.workBand).toBe('forte')
    // "Domino" + Aquecimento conquistada → continua em Forte
    const s = solid3()
    s.classifications = s.classifications.map((c) => ({ ...c, band: 'aquecimento' as const }))
    const low = evidence({ ...s, declared: 'domino' })
    expect(low.bands.slice(0, 2).map((b) => b.state)).toEqual(['conquistada', 'declarada'])
    expect(low).toMatchObject({ capacity: 'aquecimento', workBand: 'forte' })
    // tentativas numa faixa declarada não a transformam em conquistada antes dos critérios
    const partial = solid3()
    partial.attempts.pop()
    expect(band(evidence({ ...partial, declared: 'domino' }), 'solido')).toMatchObject({ state: 'declarada', solved: 2 })
  })

  it('declarar de novo, mesmo para baixo, não apaga uma conquista', () => {
    const e = evidence({ ...solid3(), declared: 'nao-estudei' })
    expect(band(e, 'solido').state).toBe('conquistada')
    expect(e.workBand).toBe('forte')
  })

  it('2 primeiras tentativas na faixa de trabalho "não soube começar": sugere conferir a faixa declarada, sem impor', () => {
    const stuck: Scenario = {
      declared: 'domino',
      classifications: [cls('f1', 'forte'), cls('f2', 'forte'), cls('s1', 'solido')],
      attempts: [attempt('f1', 'nao-comecei', 1), attempt('f2', 'nao-comecei', 2)],
    }
    const e = evidence(stuck)
    expect(e.checkDeclared).toBe('solido')
    // sugestão: nada muda nas faixas nem na faixa de trabalho
    expect(e.workBand).toBe('forte')
    expect(band(e, 'solido').state).toBe('declarada')
    // uma só, ou outro resultado, não sugere
    expect(evidence({ ...stuck, attempts: stuck.attempts.slice(0, 1) }).checkDeclared).toBeUndefined()
    expect(evidence({ ...stuck, attempts: [stuck.attempts[0], attempt('f2', 'ideia', 2)] }).checkDeclared).toBeUndefined()
    // depois de conferir (uma tentativa na faixa declarada), a sugestão some
    expect(evidence({ ...stuck, attempts: [...stuck.attempts, attempt('s1', 'sozinho', 3)] }).checkDeclared).toBeUndefined()
    // faixa declarada que já foi conquistada não precisa de conferência
    const proven = solid3()
    proven.classifications.push(cls('f1', 'forte'), cls('f2', 'forte'))
    proven.attempts.push(attempt('f1', 'nao-comecei', 10), attempt('f2', 'nao-comecei', 11))
    expect(evidence({ ...proven, declared: 'domino' })).toMatchObject({ workBand: 'forte', capacity: 'solido' })
    expect(evidence({ ...proven, declared: 'domino' }).checkDeclared).toBeUndefined()
    // sem declaração não há o que conferir
    expect(evidence({ ...stuck, declared: undefined, classifications: stuck.classifications.map((c) => ({ ...c, band: 'aquecimento' as const })) }).checkDeclared).toBeUndefined()
  })
})

describe('"a revalidar" em vez de rebaixar (D6)', () => {
  const after = (extra: Array<[string, Band, AttemptResult, number, Partial<EvidenceClassification>?]>, today?: number): Scenario => {
    const s = solid3()
    for (const [id, b, result, day, patch] of extra) {
      if (!s.classifications.some((c) => c.id === id)) s.classifications.push(cls(id, b, patch))
      s.attempts.push(attempt(id, result, day))
    }
    return { ...s, today }
  }

  it('uma falha depois da conquista não muda nada', () => {
    expect(band(evidence(after([['m1', 'solido', 'nao-comecei', 30]])), 'solido').state).toBe('conquistada')
  })

  it('duas falhas seguidas → a revalidar: a conquista e a capacidade ficam, e nada volta à teoria', () => {
    const e = evidence(after([['m1', 'solido', 'nao-comecei', 30], ['m2', 'solido', 'com-dica', 40]]))
    expect(band(e, 'solido')).toMatchObject({ state: 'a-revalidar', conqueredAt: at(9), revalidate: { reason: 'falhas', since: at(40), successes: 0 } })
    expect(e).toMatchObject({ capacity: 'solido', workBand: 'forte' })
    expect(e.reasons.join(' ')).toMatch(/Sólido a revalidar.*2 falhas seguidas/)
  })

  it('um sucesso entre as falhas zera a sequência', () => {
    const e = evidence(after([['m1', 'solido', 'nao-comecei', 30], ['m2', 'solido', 'caminho', 35], ['m3', 'solido', 'ideia', 40]]))
    expect(band(e, 'solido').state).toBe('conquistada')
  })

  it('falhar na faixa de cima não põe a faixa conquistada a revalidar', () => {
    const e = evidence(after([['f1', 'forte', 'nao-comecei', 30], ['f2', 'forte', 'nao-comecei', 40], ['f3', 'forte', 'ideia', 50]]))
    expect(band(e, 'solido').state).toBe('conquistada')
    expect(band(e, 'forte').state).toBe('em-treino')
  })

  it('sai de "a revalidar" com 2 sucessos: na faixa ou acima, como principal ou auxiliar; revanche não vale', () => {
    const fails: Array<[string, Band, AttemptResult, number]> = [['m1', 'solido', 'nao-comecei', 30], ['m2', 'solido', 'nao-comecei', 40]]
    const one = evidence(after([...fails, ['m3', 'solido', 'sozinho', 45]]))
    expect(band(one, 'solido')).toMatchObject({ state: 'a-revalidar', revalidate: { successes: 1 } })
    // 2º sucesso num problema de Forte de outra habilidade, que usa esta como auxiliar
    const two = evidence(after([...fails, ['m3', 'solido', 'sozinho', 45], ['x1', 'forte', 'caminho', 50, { mainSkill: OTHER, alsoSkills: [SKILL] }]]))
    expect(band(two, 'solido')).toMatchObject({ state: 'conquistada', conqueredAt: at(9) })
    expect(band(two, 'solido').revalidate).toBeUndefined()
    // refazer um problema que falhou não revalida; com dica também não
    const rematch = evidence(after([...fails, ['m1', 'solido', 'sozinho', 45], ['m2', 'solido', 'sozinho', 50], ['m4', 'solido', 'com-dica', 55]]))
    expect(band(rematch, 'solido')).toMatchObject({ state: 'a-revalidar', revalidate: { successes: 0 } })
    // um problema abaixo da faixa não revalida
    const below = evidence(after([...fails, ['q1', 'aquecimento', 'sozinho', 45], ['q2', 'aquecimento', 'sozinho', 50]]))
    expect(band(below, 'solido').state).toBe('a-revalidar')
  })

  it('mais de 120 dias sem tentativa na faixa (ou acima) → a revalidar, sem pressa; exatamente 120 ainda não', () => {
    expect(band(evidence({ ...solid3(), today: 9 + 120 }), 'solido').state).toBe('conquistada')
    const idle = evidence({ ...solid3(), today: 9 + 121 })
    expect(band(idle, 'solido')).toMatchObject({ state: 'a-revalidar', revalidate: { reason: 'tempo', successes: 0 } })
    expect(idle.capacity).toBe('solido')
    // qualquer tentativa na faixa ou acima, até como auxiliar, renova o prazo
    const used = evidence(after([['x1', 'forte', 'ideia', 100, { mainSkill: OTHER, alsoSkills: [SKILL] }]], 9 + 121))
    expect(band(used, 'solido').state).toBe('conquistada')
    // e depois do prazo vencido, são precisos os 2 sucessos
    const back = evidence(after([['m1', 'solido', 'sozinho', 140]], 141))
    expect(band(back, 'solido')).toMatchObject({ state: 'a-revalidar', revalidate: { reason: 'tempo', successes: 1 } })
    const done = evidence(after([['m1', 'solido', 'sozinho', 140], ['m2', 'solido', 'sozinho', 141]], 142))
    expect(band(done, 'solido').state).toBe('conquistada')
  })

  it('só a faixa mais alta conquistada recebe manutenção: a de baixo fica coberta', () => {
    const s = solid3()
    s.classifications.push(cls('d', 'forte'), cls('e', 'forte', { type: 'paridade' }), cls('f', 'forte'), cls('m1', 'solido'), cls('m2', 'solido'))
    s.attempts.push(attempt('d', 'sozinho', 10), attempt('e', 'sozinho', 11), attempt('f', 'sozinho', 18))
    s.attempts.push(attempt('m1', 'nao-comecei', 30), attempt('m2', 'nao-comecei', 31))
    const e = evidence(s)
    expect(e).toMatchObject({ capacity: 'forte', workBand: 'profundo' })
    expect(band(e, 'solido')).toMatchObject({ state: 'conquistada', covered: true })
    expect(band(e, 'forte')).toMatchObject({ state: 'conquistada', covered: false })
  })

  it('Extremo conquistada: não há faixa acima', () => {
    const s = solid3()
    s.classifications = s.classifications.map((c) => ({ ...c, band: 'extremo' as const }))
    const e = evidence(s)
    expect(e.capacity).toBe('extremo')
    expect(e.workBand).toBeUndefined()
    expect(e.bands.some((b) => b.work)).toBe(false)
  })
})

describe('as três medidas (D1)', () => {
  it('capacidade independente, fronteira com apoio e confiança ficam separadas', () => {
    const s = solid3()
    s.classifications.push(cls('f1', 'forte'), cls('p1', 'profundo'))
    s.attempts.push(attempt('f1', 'com-dica', 12, { help: 'dica-1' }), attempt('p1', 'nao-comecei', 13))
    const e = evidence(s)
    // resolver Forte com dica move a fronteira, nunca a capacidade
    expect(e).toMatchObject({ capacity: 'solido', frontier: 'forte', confidence: 'alguma' })
    // "não soube começar" não é fronteira: não há evidência de que você chega perto
    expect(band(e, 'profundo')).toMatchObject({ state: 'em-treino', solved: 0, supported: 0 })
  })

  it('fronteira: "tive uma ideia" e "achei o caminho" também; só vale acima da capacidade', () => {
    for (const result of ['ideia', 'caminho', 'com-dica'] as const) {
      expect(evidence({ classifications: [cls('f1', 'forte')], attempts: [attempt('f1', result, 1)] }).frontier, result).toBe('forte')
    }
    const below = solid3()
    below.classifications.push(cls('q1', 'aquecimento'))
    below.attempts.push(attempt('q1', 'com-dica', 12))
    expect(evidence(below).frontier).toBeUndefined()
    expect(evidence(solid3()).frontier).toBeUndefined()
  })

  it('confiança em palavras: pouca sem conquista, alguma no mínimo, sólida com quantidade, variedade e tempo', () => {
    expect(evidence({ classifications: [cls('a', 'solido')], attempts: [attempt('a', 'sozinho', 1)] }).confidence).toBe('pouca')
    expect(evidence(solid3()).confidence).toBe('alguma')
    const strong = solid3()
    strong.classifications.push(cls('d', 'solido', { type: 'bijecao' }), cls('e', 'forte'))
    strong.attempts.push(attempt('d', 'sozinho', 20), attempt('e', 'sozinho', 40))
    const e = evidence(strong)
    expect(e.confidence).toBe('solida')
    expect(CONFIDENCE_LABEL[e.confidence]).toBe('sólida')
    // sem variedade ou sem tempo, continua "alguma"
    const narrow = solid3()
    narrow.classifications.push(cls('d', 'solido'), cls('e', 'solido'))
    narrow.attempts.push(attempt('d', 'sozinho', 20), attempt('e', 'sozinho', 40))
    expect(evidence(narrow).confidence).toBe('alguma')
    const quick = solid3()
    quick.classifications.push(cls('d', 'solido', { type: 'bijecao' }), cls('e', 'forte'))
    quick.attempts.push(attempt('d', 'sozinho', 10), attempt('e', 'sozinho', 11))
    expect(evidence(quick).confidence).toBe('alguma')
    // a revalidar: a evidência envelheceu
    expect(evidence({ ...strong, today: 40 + 121 }).confidence).toBe('alguma')
  })
})

describe('a conta e o "por quê"', () => {
  it('mostra a conta da faixa como no plano', () => {
    const s: Scenario = { classifications: [cls('a', 'forte'), cls('b', 'forte')], attempts: [attempt('a', 'sozinho', 1), attempt('b', 'sozinho', 2)] }
    expect(bandLine(band(evidence(s), 'forte'))).toBe('Forte: 2 de 3 resolvidos sozinho · 1 tipo de 2 · 1 dia de 2')
    expect(bandLine(band(evidence({ classifications: [], attempts: [] }), 'aquecimento'))).toBe('Aquecimento: 0 de 3 resolvidos sozinho · 0 tipos de 2 · 0 dias de 2')
    // a variedade é dita pelo que a deu
    const sources: Scenario = {
      classifications: [cls('a', 'forte'), cls('b', 'forte', { source: { contest: 'Outra', kind: 'olimpiada', year: 2020, number: '1' } })],
      attempts: s.attempts.map((a) => ({ ...a })),
    }
    expect(bandLine(band(evidence(sources), 'forte'))).toMatch(/2 fontes de 2/)
    const conquered = evidence(solid3())
    expect(bandLine(band(conquered, 'solido'))).toMatch(/^Sólido: conquistada em \d\d\/\d\d · 3 resolvidos sozinho$/)
    expect(BAND_LABEL.profundo).toBe('Profundo')
  })

  it('a linha da Trilha: a faixa de trabalho, ou a que está a revalidar; nada sem evidência nem declaração', () => {
    expect(evidenceHeadline(evidence({ classifications: [], attempts: [] }))).toBeUndefined()
    expect(evidenceHeadline(evidence({ classifications: [], attempts: [], declared: 'teoria' }))).toBeUndefined()
    expect(evidenceHeadline(evidence({ classifications: [], attempts: [], declared: 'domino' }))).toBe('Forte: 0 de 3 resolvidos sozinho · 0 tipos de 2 · 0 dias de 2')
    expect(evidenceHeadline(evidence(solid3()))).toMatch(/^Forte: 0 de 3/)
    // (as tentativas de teste são de setembro, antes do fim da regra antiga: o selo vem junto)
    expect(evidenceHeadline(evidence({ ...solid3(), today: 200 }))).toBe('Sólido: a revalidar · mais de 120 dias sem tentativa · 0 de 2 sucessos · dominada (regra antiga), a revalidar')
    // o selo aparece mesmo quando os problemas não têm faixa
    const sealed = evidence({ classifications: [], personal: { x: [SKILL], y: [SKILL] }, attempts: [attempt('x', 'sozinho', 1), attempt('y', 'sozinho', 2)] })
    expect(evidenceHeadline(sealed)).toBe('Aquecimento: 0 de 3 resolvidos sozinho · 0 tipos de 2 · 0 dias de 2 · dominada (regra antiga), a revalidar')
  })

  it('o "por quê" conta, na ordem: declaração, conquistas, faixa de trabalho e o que não contou', () => {
    const s = solid3()
    s.classifications.push(cls('f1', 'forte'))
    s.attempts.push(attempt('f1', 'com-dica', 12))
    const e = evidence({ ...s, declared: 'uso' })
    expect(e.reasons[0]).toMatch(/Aquecimento declarada.*não demonstrada/)
    expect(e.reasons.some((r) => /^Sólido: conquistada em/.test(r))).toBe(true)
    expect(e.reasons.some((r) => /^Forte: 0 de 3 resolvidos sozinho/.test(r))).toBe(true)
    expect(e.reasons.some((r) => /com apoio.*não conta/.test(r))).toBe(true)
  })
})

describe('o histórico antigo é preservado', () => {
  // tentativas como eram gravadas antes do PR-P1: só id, problema, data e um dos três resultados
  const old = (id: string, problemId: string, result: 'sozinho' | 'com-dica' | 'nao-resolvi', day: number): Attempt => ({ id, problemId, at: at(day), result })

  it('as tentativas antigas são lidas com o sentido novo, sem regravar nada', () => {
    const s = solid3()
    s.classifications.push(cls('d', 'solido'), cls('e', 'solido'), cls('g', 'solido'))
    s.attempts = [old('1', 'a', 'sozinho', 1), old('2', 'b', 'sozinho', 2), old('3', 'd', 'com-dica', 3), old('4', 'e', 'nao-resolvi', 4), old('5', 'c', 'sozinho', 9)]
    const frozen = JSON.stringify(s.attempts)
    // "sozinho" mantém o sentido; "com dica" é apoio; o "não resolvi" antigo é sem evidência:
    // os dois pesam na taxa (3 de 5), como qualquer tentativa sem sucesso
    expect(band(evidence(s), 'solido')).toMatchObject({ state: 'em-treino', solved: 3, supported: 1, attempts: 5, recent: { good: 3, total: 5 } })
    expect(JSON.stringify(s.attempts)).toBe(frozen)
    s.attempts.push(old('6', 'g', 'sozinho', 10))
    const e = evidence(s)
    expect(band(e, 'solido')).toMatchObject({ state: 'conquistada', solved: 4, conqueredAt: at(10), recent: { good: 4, total: 6 } })
    expect(e.capacity).toBe('solido')
  })

  it('selo "dominada (regra antiga)": 2 desafios diferentes resolvidos sozinho antes do fim da regra, a revalidar', () => {
    const s: Scenario = {
      classifications: [cls('a', 'aquecimento', { alsoSkills: [OTHER] })],
      personal: { meu: [SKILL] },
      attempts: [old('1', 'a', 'sozinho', 1), old('2', 'meu', 'sozinho', 2)],
    }
    const e = evidence(s)
    expect(e.legacyMastered).toEqual({ at: at(2) })
    expect(e.reasons.join(' ')).toMatch(/Dominada pela regra antiga.*a revalidar/)
    // o selo não é conquista: as faixas seguem a regra nova
    expect(e.capacity).toBeUndefined()
    expect(band(e, 'aquecimento')).toMatchObject({ state: 'em-treino', solved: 1 })
    // o problema pessoal, sem faixa, não some: é contado à parte
    expect(e.unclassified).toBe(1)
    expect(e.reasons.join(' ')).toMatch(/1 tentativa em problema sem faixa/)
    // a regra antiga valia para todas as habilidades do problema; com um só, não há selo
    expect(evidence(s, OTHER).legacyMastered).toBeUndefined()
    // o mesmo problema duas vezes não dava "dominada"
    expect(evidence({ ...s, attempts: [old('1', 'a', 'sozinho', 1), old('2', 'a', 'sozinho', 2)] }).legacyMastered).toBeUndefined()
  })

  it('a regra antiga acabou: resolvidos depois do fim dela não dão o selo', () => {
    const end = Date.parse(LEGACY_RULE_END)
    const stamp = (ms: number) => new Date(ms).toISOString()
    const s: Scenario = { classifications: [cls('a', 'aquecimento'), cls('b', 'aquecimento')], attempts: [] }
    const run = (first: number, second: number) =>
      buildEvidence({
        skillIds: [SKILL],
        problems: s.classifications.map((c) => ({ id: c.id, skills: [c.mainSkill] })),
        classifications: s.classifications,
        attempts: [
          { id: '1', problemId: 'a', at: stamp(first), result: 'sozinho' },
          { id: '2', problemId: 'b', at: stamp(second), result: 'sozinho' },
        ],
        declared: {},
        now: new Date(end + 10 * 86_400_000),
      }).get(SKILL)!
    expect(run(end - 2 * 86_400_000, end - 1000).legacyMastered).toBeDefined()
    expect(run(end - 86_400_000, end).legacyMastered).toBeUndefined()
    expect(run(end + 1000, end + 2000).legacyMastered).toBeUndefined()
    // as tentativas continuam contando para a faixa pela regra nova
    expect(run(end + 1000, end + 2000).bands[0].solved).toBe(2)
  })

  it('a regra antiga só contava o que veio depois da declaração', () => {
    const s: Scenario = {
      classifications: [cls('a', 'aquecimento'), cls('b', 'aquecimento')],
      attempts: [old('1', 'a', 'sozinho', 1), old('2', 'b', 'sozinho', 2)],
    }
    const declaredAfter = buildEvidence({
      skillIds: [SKILL],
      problems: s.classifications.map((c) => ({ id: c.id, skills: [c.mainSkill] })),
      classifications: s.classifications,
      attempts: s.attempts,
      declared: { [SKILL]: { level: 'uso', at: at(5) } },
      now: new Date(at(10)),
    }).get(SKILL)!
    expect(declaredAfter.legacyMastered).toBeUndefined()
    // mas a evidência por faixa usa o histórico inteiro
    expect(declaredAfter.bands[0].solved).toBe(2)
  })
})

describe('no app: banco real e estado', () => {
  beforeAll(() => loadBank())
  const catalog = buildCatalog(initialState)
  const run = (state: AtlasState, ...actions: Action[]) => actions.reduce(reducer, state)

  it('usa a classificação do banco (faixa e habilidade principal), nunca a dificuldade antiga nem skills[0] de um problema pessoal', () => {
    const bank = getBankSnapshot().classifications
    const target = bank.find((c) => c.alsoSkills.length > 0)!
    const personal = { id: 'meu', source: { competition: 'Teste', year: 2020, number: '1' }, url: 'https://example.org/p.pdf', skills: [target.mainSkill], requires: [], difficulty: 5 as const, origin: 'pessoal' as const }
    const state = run(
      initialState,
      { type: 'addProblem', problem: personal },
      { type: 'recordAttempt', attempt: { id: '1', problemId: target.id, result: 'sozinho', at: at(1) } },
      { type: 'recordAttempt', attempt: { id: '2', problemId: 'meu', result: 'sozinho', at: at(2) } },
    )
    const before = JSON.stringify(state)
    const view = buildSkillsView(state, catalog, new Date(at(3)))
    const main = view.evidence.get(target.mainSkill)!
    expect(main.bands.find((b) => b.band === target.band)).toMatchObject({ solved: 1, state: 'em-treino' })
    expect(main.bands.reduce((n, b) => n + b.solved, 0)).toBe(1)
    expect(main.unclassified).toBe(1)
    const aux = view.evidence.get(target.alsoSkills[0])!
    expect(aux.bands.reduce((n, b) => n + b.solved, 0)).toBe(0)
    expect(aux.bands.find((b) => b.band === target.band)!.used).toBe(1)
    // derivar a evidência não toca no estado salvo
    expect(JSON.stringify(state)).toBe(before)
    expect(olympicOf(state).attempts).toHaveLength(2)
  })

  it('toda habilidade tem evidência, mesmo sem tentativa nem declaração', () => {
    const view = buildSkillsView(initialState, catalog, new Date(at(1)))
    expect(view.evidence.size).toBe(view.skills.length)
    for (const e of view.evidence.values()) {
      expect(e).toMatchObject({ workBand: 'aquecimento', confidence: 'pouca' })
      expect(e.bands.every((b) => b.state === 'nao-iniciada')).toBe(true)
    }
  })
})
