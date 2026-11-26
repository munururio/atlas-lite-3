import { beforeAll, describe, expect, it } from 'vitest'
import { generateWeeklyPlan } from '../planner/plan'
import { getBankSnapshot, loadBank } from '../state/bank'
import { bandCount, buildEvidence, type Band, type SkillEvidence } from './evidence'
import type { DeclaredLevel } from './knowledge'
import { nextHelp, type Attempt, type AttemptResult, type InProgress, type OlympicProblemV2 } from './olympic'
import {
  chooseProblem,
  meetsRequirement,
  planSession,
  rematches,
  SELECT,
  skillSignal,
  unmetRequirements,
  type ChoiceOptions,
  type Nudge,
  type SelectorState,
  type SessionPlan,
  type SessionProblem,
  type SessionRequest,
  type UnNeed,
} from './select'
import { SKILLS } from './skills'

/*
 * PROBLEMAS DE TESTE — fictícios. Não são referências reais nem classificam nada: só
 * exercitam as regras de D7 e D8. Nos exemplos de D12, os ids citados pelo plano
 * aparecem com a classificação que o exemplo supôs (estimativa anterior ao PR-B2), não
 * com a do banco; o banco de verdade é conferido à parte, no fim.
 */
const PFC = 'cnt.pfc'
const COMB = 'cnt.combinacoes'
const DIV = 'num.divisibilidade'
const EQ = 'fun.equacoes'
const GEO = 'geo.semelhanca'
const ALL_SKILLS = SKILLS.map((s) => s.id)

const problem = (id: string, mainSkill: string, band: Band, patch: Partial<OlympicProblemV2> = {}): OlympicProblemV2 => ({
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
  sameAs: [],
  verifiedAt: '2026-10-25',
  origin: 'atlas',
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
  problems: OlympicProblemV2[]
  attempts?: Attempt[]
  declared?: Record<string, DeclaredLevel>
  /** habilidades com a teoria conhecida (padrão: todas) */
  theory?: string[]
  inProgress?: Record<string, InProgress>
  today?: number
}

const evidenceOf = (s: Scenario): Map<string, SkillEvidence> =>
  buildEvidence({
    skillIds: ALL_SKILLS,
    problems: s.problems.map((p) => ({ id: p.id, skills: [p.mainSkill, ...p.alsoSkills] })),
    classifications: s.problems,
    attempts: s.attempts ?? [],
    declared: Object.fromEntries(Object.entries(s.declared ?? {}).map(([id, level]) => [id, { level, at: at(0) }])),
    now: new Date(at(s.today ?? 60)),
  })

const stateOf = (s: Scenario): SelectorState => ({
  problems: s.problems,
  attempts: s.attempts ?? [],
  inProgress: s.inProgress ?? {},
  evidence: evidenceOf(s),
  theoryKnown: new Set(s.theory ?? ALL_SKILLS),
})

const choose = (s: Scenario, skillId = PFC, options?: ChoiceOptions) => chooseProblem(stateOf(s), skillId, options)
const chosenId = (s: Scenario, skillId = PFC, options?: ChoiceOptions) => choose(s, skillId, options).choice?.problem.id
const session = (s: Scenario, request: Partial<SessionRequest> = {}): SessionPlan => planSession({ ...stateOf(s), focus: [PFC], ...request })
const problemsOf = (plan: SessionPlan) => plan.items.filter((i): i is SessionProblem => i.kind === 'problema')
const idsOf = (plan: SessionPlan) => plan.items.map((i) => (i.kind === 'problema' ? i.problemId : i.id))

/** Três problemas da faixa, de dois tipos, resolvidos sozinho nos dias d, d+1 e d+8: o mínimo de D3. */
const conquer = (skillId: string, band: Band, day = 1, prefix = `${skillId}-${band}`) => ({
  problems: [
    problem(`${prefix}-1`, skillId, band),
    problem(`${prefix}-2`, skillId, band, { type: 'contagem-de-configuracoes' }),
    problem(`${prefix}-3`, skillId, band),
  ],
  attempts: [attempt(`${prefix}-1`, 'sozinho', day), attempt(`${prefix}-2`, 'sozinho', day + 1), attempt(`${prefix}-3`, 'sozinho', day + 8)],
})

describe('candidatos (D8.1)', () => {
  it('só a habilidade principal, na faixa de trabalho', () => {
    const s: Scenario = {
      declared: { [PFC]: 'uso' },
      problems: [
        problem('aquecimento', PFC, 'aquecimento'),
        problem('auxiliar', COMB, 'solido', { alsoSkills: [PFC] }),
        problem('forte', PFC, 'forte'),
        problem('solido', PFC, 'solido'),
      ],
    }
    const { choice, gaps } = choose(s)
    expect(choice).toMatchObject({ skillId: PFC, band: 'solido', mode: 'trabalho' })
    expect(choice!.problem.id).toBe('solido')
    expect(gaps).toEqual([])
  })

  it('sem declaração nem conquista, o trabalho começa em Aquecimento', () => {
    expect(chosenId({ problems: [problem('s', PFC, 'solido'), problem('a', PFC, 'aquecimento')] })).toBe('a')
  })

  it('inédito: fora o já tentado (com qualquer resultado), o que está em andamento e o mesmo problema em outra fonte', () => {
    const problems = [
      problem('tentado', PFC, 'aquecimento'),
      problem('com-dica', PFC, 'aquecimento'),
      problem('pausado', PFC, 'aquecimento'),
      problem('original', PFC, 'aquecimento'),
      problem('copia', PFC, 'aquecimento', { sameAs: ['original'] }),
      problem('z-novo', PFC, 'aquecimento'),
    ]
    const s: Scenario = {
      problems,
      attempts: [attempt('tentado', 'nao-comecei', 1), attempt('com-dica', 'com-dica', 2, { help: 'dica-1' }), attempt('original', 'ideia', 3)],
      inProgress: { pausado: { pauses: [at(4)] } },
    }
    expect(chosenId(s)).toBe('z-novo')
  })

  it('o mesmo problema em outra fonte não ocupa duas vagas da sessão', () => {
    const a = problem('a', PFC, 'aquecimento')
    const b = problem('b', PFC, 'aquecimento', { sameAs: ['a'] })
    const c = problem('c', PFC, 'aquecimento')
    expect(idsOf(session({ problems: [a, b] }, { sessionMinutes: 50 }))).toEqual(['a'])
    expect(idsOf(session({ problems: [a, b, c] }, { sessionMinutes: 50 }))).toEqual(['a', 'c'])
    // nos dois sentidos, e também no que quem chama exclui
    expect(chosenId({ problems: [a, b, c] }, PFC, { exclude: ['a'] })).toBe('c')
    expect(chosenId({ problems: [a, b, c] }, PFC, { exclude: ['b'] })).toBe('c')
    // e o botão "outro" não oferece o mesmo problema de novo
    expect(chosenId({ problems: [a, b, c] }, PFC, { nudge: { skillId: PFC, kind: 'outro', problemId: 'a', at: at(1) } })).toBe('c')
  })

  it('link: problema sem link conferido não é candidato, e o motivo é dito', () => {
    const s: Scenario = { problems: [problem('sem-data', PFC, 'aquecimento', { verifiedAt: '' }), problem('http', PFC, 'aquecimento', { links: { statement: 'http://example.org/p.pdf', solutionKind: 'nenhuma' } })] }
    const { choice, gaps } = choose(s)
    expect(choice).toBeUndefined()
    expect(gaps).toMatchObject([{ skillId: PFC, band: 'aquecimento', kind: 'link-invalido' }])
  })
})

describe('fonte só com gabarito (Vestibular Exemplo, E2d)', () => {
  it('não é candidata à sessão: a ajuda final seria entregar a resposta; a outra fonte da mesma faixa continua', () => {
    const gabarito = (id: string) => problem(id, PFC, 'aquecimento', { links: { statement: 'https://example.org/prova.pdf', solution: 'https://example.org/gabarito.pdf', solutionKind: 'gabarito' }, review: { status: 'ia', from: 'gabarito', at: '2026-11-18' }, confidence: 'baixa' })
    expect(chosenId({ problems: [gabarito('a-gabarito')] })).toBeUndefined()
    expect(chosenId({ problems: [gabarito('a-gabarito'), problem('b-oficial', PFC, 'aquecimento')] })).toBe('b-oficial')
  })
})

describe('pré-requisitos por nível (D8.1)', () => {
  const base = (requires: OlympicProblemV2['requires'] = [], also: string[] = []): OlympicProblemV2[] => [problem('p', PFC, 'aquecimento', { requires, alsoSkills: also })]

  it('teoria: a principal e as auxiliares pedem a teoria conhecida (aulas ou declaração)', () => {
    const blocked = choose({ problems: base(), theory: [] })
    expect(blocked.choice).toBeUndefined()
    expect(blocked.gaps).toMatchObject([{ kind: 'pre-requisito', blockedBy: [{ skill: PFC, as: 'teoria' }] }])
    expect(blocked.gaps[0].message).toContain('teoria conhecida')

    expect(chosenId({ problems: base(), theory: [PFC] })).toBe('p')
    // a auxiliar também
    expect(choose({ problems: base([], [DIV]), theory: [PFC] }).gaps).toMatchObject([{ kind: 'pre-requisito', blockedBy: [{ skill: DIV, as: 'teoria' }] }])
    expect(chosenId({ problems: base([], [DIV]), theory: [PFC, DIV] })).toBe('p')
    // quem declarou uma faixa conhece a teoria
    expect(chosenId({ problems: base([], [DIV]), theory: [PFC], declared: { [DIV]: 'uso' } })).toBe('p')
  })

  it('aplicação: Aquecimento conquistado ou declarado; só a teoria não basta', () => {
    const requires = [{ skill: EQ, as: 'aplicacao' as const, why: 'monta uma equação' }]
    const blocked = choose({ problems: base(requires) })
    expect(blocked.choice).toBeUndefined()
    expect(blocked.gaps).toMatchObject([{ kind: 'pre-requisito', blockedBy: [{ skill: EQ, as: 'aplicacao' }] }])
    expect(blocked.gaps[0].message).toContain('Aquecimento conquistado ou declarado')

    expect(chosenId({ problems: base(requires), declared: { [EQ]: 'teoria' } })).toBeUndefined()
    expect(chosenId({ problems: base(requires), declared: { [EQ]: 'uso' } })).toBe('p')
    const done = conquer(EQ, 'aquecimento')
    expect(chosenId({ problems: [...base(requires), ...done.problems], attempts: done.attempts })).toBe('p')
  })

  it('fluência: Sólido conquistado ou declarado', () => {
    const requires = [{ skill: EQ, as: 'fluencia' as const, why: 'manipula várias equações de cabeça' }]
    expect(chosenId({ problems: base(requires), declared: { [EQ]: 'uso' } })).toBeUndefined()
    expect(chosenId({ problems: base(requires), declared: { [EQ]: 'domino' } })).toBe('p')
    const done = conquer(EQ, 'solido')
    expect(chosenId({ problems: [...base(requires), ...done.problems], attempts: done.attempts, declared: { [EQ]: 'uso' } })).toBe('p')
  })

  it('o nível é de cada problema: o bloqueado sai, o outro entra', () => {
    const s: Scenario = {
      problems: [problem('a-exige', PFC, 'aquecimento', { requires: [{ skill: EQ, as: 'fluencia', why: 'teste' }] }), problem('b-livre', PFC, 'aquecimento')],
    }
    expect(chosenId(s)).toBe('b-livre')
    const state = stateOf(s)
    expect(unmetRequirements(state, s.problems[0])).toEqual([{ skill: EQ, as: 'fluencia' }])
    expect(unmetRequirements(state, s.problems[1])).toEqual([])
    expect(meetsRequirement(state, EQ, 'teoria')).toBe(true)
    expect(meetsRequirement(state, EQ, 'aplicacao')).toBe(false)
  })
})

describe('faixa e variedade (D8.2 e D8.4)', () => {
  it('dentro da faixa, da parte baixa para a alta', () => {
    const s: Scenario = {
      problems: [problem('a', PFC, 'aquecimento', { withinBand: 'alta' }), problem('b', PFC, 'aquecimento', { withinBand: 'baixa' }), problem('c', PFC, 'aquecimento', { withinBand: 'media' })],
    }
    expect(chosenId(s)).toBe('b')
  })

  it('tipo diferente do último, depois fonte diferente', () => {
    const problems = [
      problem('feito', PFC, 'aquecimento'),
      problem('a-mesmo-tipo', PFC, 'aquecimento', { withinBand: 'baixa' }),
      problem('b-outra-fonte', PFC, 'aquecimento', { source: { contest: 'Outra', kind: 'vestibular', year: 2021, number: '1' } }),
      problem('c-outro-tipo', PFC, 'aquecimento', { type: 'contagem-de-configuracoes', withinBand: 'alta' }),
    ]
    const attempts = [attempt('feito', 'ideia', 1)]
    expect(chosenId({ problems, attempts })).toBe('c-outro-tipo')
    expect(chosenId({ problems: problems.filter((p) => p.id !== 'c-outro-tipo'), attempts })).toBe('b-outra-fonte')
    // sem último, só a ordem dentro da faixa
    expect(chosenId({ problems: problems.slice(1) })).toBe('a-mesmo-tipo')
  })

  it('técnica que você ainda não confirmou vem antes', () => {
    const problems = [
      problem('feito', PFC, 'aquecimento', { type: 'logica' }),
      problem('a-casos', PFC, 'aquecimento', { solutionTechniques: ['casos'] }),
      problem('b-paridade', PFC, 'aquecimento', { solutionTechniques: ['paridade'] }),
    ]
    // a técnica da solução oficial não conta: só a que você confirmou
    expect(chosenId({ problems, attempts: [attempt('feito', 'sozinho', 1)] })).toBe('a-casos')
    expect(chosenId({ problems, attempts: [attempt('feito', 'sozinho', 1, { techniques: ['Casos'] })] })).toBe('b-paridade')
  })
})

describe('esticar (D8.2)', () => {
  const problems = [
    ...['s1', 's2', 's3', 's4', 's5'].map((id) => problem(id, PFC, 'solido')),
    problem('f1', PFC, 'forte', { withinBand: 'alta' }),
    problem('f2', PFC, 'forte', { withinBand: 'baixa' }),
  ]
  const declared = { [PFC]: 'uso' as const }

  it('depois de 2 resultados seguidos sem ajuda na faixa de trabalho: 1 problema da faixa acima', () => {
    const s: Scenario = { problems, declared, attempts: [attempt('s1', 'sozinho', 1), attempt('s2', 'caminho', 2)] }
    expect(skillSignal(stateOf(s), PFC)).toBe('esticar')
    expect(choose(s).choice).toMatchObject({ band: 'forte', mode: 'esticar' })
    expect(chosenId(s)).toBe('f2')
  })

  it('um só não estica; com ajuda não conta; uma falha no meio quebra a sequência', () => {
    expect(choose({ problems, declared, attempts: [attempt('s1', 'sozinho', 1)] }).choice).toMatchObject({ band: 'solido', mode: 'trabalho' })
    expect(choose({ problems, declared, attempts: [attempt('s1', 'sozinho', 1), attempt('s2', 'com-dica', 2, { help: 'dica-1' })] }).choice).toMatchObject({ band: 'solido' })
    expect(choose({ problems, declared, attempts: [attempt('s1', 'sozinho', 1), attempt('s2', 'nao-comecei', 2), attempt('s3', 'sozinho', 3)] }).choice).toMatchObject({ band: 'solido' })
  })

  it('é 1 problema: depois dele, só com mais 2 seguidos na faixa de trabalho', () => {
    const stretched = [attempt('s1', 'sozinho', 1), attempt('s2', 'sozinho', 2), attempt('f2', 'ideia', 3)]
    expect(choose({ problems, declared, attempts: stretched }).choice).toMatchObject({ band: 'solido', mode: 'trabalho' })
    expect(choose({ problems, declared, attempts: [...stretched, attempt('s3', 'sozinho', 4)] }).choice).toMatchObject({ band: 'solido' })
    expect(choose({ problems, declared, attempts: [...stretched, attempt('s3', 'sozinho', 4), attempt('s4', 'sozinho', 5)] }).choice).toMatchObject({ band: 'forte', mode: 'esticar' })
  })

  it('uma revanche depois da sequência encerra o sinal: os 2 seguidos têm de ser os últimos resultados', () => {
    const attempts = [attempt('s1', 'sozinho', 1), attempt('s2', 'caminho', 2)]
    expect(skillSignal(stateOf({ problems, declared, attempts }), PFC)).toBe('esticar')
    // tentou de novo o s2 e não soube começar: o último resultado não é mais um sucesso
    const retried: Scenario = { problems, declared, attempts: [...attempts, attempt('s2', 'nao-comecei', 3)] }
    expect(skillSignal(stateOf(retried), PFC)).toBeUndefined()
    expect(choose(retried).choice).toMatchObject({ band: 'solido', mode: 'trabalho' })
    // a revanche resolvida também não estica: problema já visto não é resultado da sequência
    const solvedAgain: Scenario = { problems, declared, attempts: [...attempts, attempt('s2', 'sozinho', 3)] }
    expect(skillSignal(stateOf(solvedAgain), PFC)).toBeUndefined()
    // mais 2 inéditos seguidos depois dela, e estica de novo
    const again: Scenario = { problems, declared, attempts: [...retried.attempts!, attempt('s3', 'sozinho', 4), attempt('s4', 'sozinho', 5)] }
    expect(choose(again).choice).toMatchObject({ band: 'forte', mode: 'esticar' })
  })

  it('na sessão, só a 1ª escolha da habilidade estica', () => {
    const plan = session({ problems, declared, attempts: [attempt('s1', 'sozinho', 1), attempt('s2', 'sozinho', 2)] }, { olympicMinutes: 40, sessionMinutes: 40 })
    expect(problemsOf(plan).map((p) => [p.problemId, p.mode])).toEqual([
      ['f2', 'esticar'],
      ['s3', 'trabalho'],
    ])
  })

  it('sem problema na faixa acima, segue na faixa de trabalho, sem aviso', () => {
    const s: Scenario = { problems: problems.filter((p) => p.band === 'solido'), declared, attempts: [attempt('s1', 'sozinho', 1), attempt('s2', 'sozinho', 2)] }
    expect(choose(s)).toMatchObject({ choice: { band: 'solido', mode: 'trabalho' }, gaps: [] })
  })
})

describe('depois de travar (D8.3)', () => {
  const declared = { [PFC]: 'uso' as const }
  const stuck = [attempt('s1', 'nao-comecei', 1), attempt('s2', 'nao-comecei', 2)]
  const tried = [problem('s1', PFC, 'solido'), problem('s2', PFC, 'solido')]

  it('2 "não soube começar" seguidos: o próximo vem da parte baixa da faixa', () => {
    const s: Scenario = {
      declared,
      attempts: stuck,
      problems: [...tried, problem('s-alta', PFC, 'solido', { withinBand: 'alta', type: 'logica' }), problem('s-baixa', PFC, 'solido', { withinBand: 'baixa' }), problem('a-topo', PFC, 'aquecimento', { withinBand: 'alta' })],
    }
    expect(skillSignal(stateOf(s), PFC)).toBe('parte-baixa')
    expect(choose(s)).toMatchObject({ choice: { band: 'solido', mode: 'parte-baixa' }, gaps: [] })
    expect(chosenId(s)).toBe('s-baixa')
  })

  it('sem parte baixa: o topo da faixa anterior, sem voltar à teoria', () => {
    const s: Scenario = {
      declared,
      attempts: stuck,
      problems: [...tried, problem('s-alta', PFC, 'solido', { withinBand: 'alta' }), problem('a-baixa', PFC, 'aquecimento', { withinBand: 'baixa' }), problem('a-topo', PFC, 'aquecimento', { withinBand: 'alta' })],
    }
    const { choice } = choose(s)
    expect(choice).toMatchObject({ band: 'aquecimento', mode: 'faixa-anterior' })
    expect(choice!.problem.id).toBe('a-topo')
    expect(choice!.why).toContain('sem contar para conquistar Sólido')
  })

  it('1 só, ou 2 que não são seguidos, não mudam nada; e vale só para a próxima escolha', () => {
    const problems = [...tried, problem('s3', PFC, 'solido', { withinBand: 'alta' }), problem('s4', PFC, 'solido', { withinBand: 'alta' }), problem('a-topo', PFC, 'aquecimento', { withinBand: 'alta' })]
    expect(choose({ declared, problems, attempts: stuck.slice(0, 1) }).choice).toMatchObject({ band: 'solido', mode: 'trabalho' })
    expect(choose({ declared, problems, attempts: [stuck[0], attempt('s3', 'ideia', 2), attempt('s2', 'nao-comecei', 3)] }).choice).toMatchObject({ band: 'solido', mode: 'trabalho' })
    // travou: vem o topo da anterior; registrada essa tentativa, a escolha volta à faixa de trabalho
    expect(chosenId({ declared, problems, attempts: stuck })).toBe('a-topo')
    expect(choose({ declared, problems, attempts: [...stuck, attempt('a-topo', 'sozinho', 3)] }).choice).toMatchObject({ band: 'solido', mode: 'trabalho' })
  })

  it('uma revanche depois de travar encerra o sinal, como qualquer tentativa seguinte', () => {
    const problems = [...tried, problem('s-alta', PFC, 'solido', { withinBand: 'alta' }), problem('a-topo', PFC, 'aquecimento', { withinBand: 'alta' })]
    expect(skillSignal(stateOf({ declared, problems, attempts: stuck }), PFC)).toBe('parte-baixa')
    const retried: Scenario = { declared, problems, attempts: [...stuck, attempt('s1', 'ideia', 3)] }
    expect(skillSignal(stateOf(retried), PFC)).toBeUndefined()
    expect(choose(retried).choice).toMatchObject({ band: 'solido', mode: 'trabalho' })
    // o mesmo para "faltou a ideia" e para "faltou teoria"
    for (const missing of ['ideia', 'teoria'] as const) {
      const marked = [attempt('s1', 'nao-comecei', 1, { missing })]
      expect(skillSignal(stateOf({ declared, problems, attempts: marked }), PFC)).toBe(missing === 'ideia' ? 'mesmo-tipo' : 'faltou-teoria')
      expect(skillSignal(stateOf({ declared, problems, attempts: [...marked, attempt('s1', 'com-dica', 2, { help: 'solucao' })] }), PFC)).toBeUndefined()
    }
  })

  it('"faltou teoria" é a única rota para a teoria: o sinal é dito e o problema segue na mesma faixa', () => {
    const s: Scenario = {
      declared,
      problems: [...tried, problem('s3', PFC, 'solido', { withinBand: 'alta' }), problem('a-topo', PFC, 'aquecimento', { withinBand: 'alta' })],
      attempts: [stuck[0], attempt('s2', 'nao-comecei', 2, { missing: 'teoria' })],
    }
    expect(skillSignal(stateOf(s), PFC)).toBe('faltou-teoria')
    expect(choose(s).choice).toMatchObject({ band: 'solido', mode: 'trabalho' })
  })

  it('"faltou a ideia": outro do mesmo tipo, na mesma faixa', () => {
    const s: Scenario = {
      declared,
      problems: [
        problem('s1', PFC, 'solido', { type: 'logica', solutionTechniques: ['paridade'] }),
        problem('a-outro', PFC, 'solido', { withinBand: 'baixa' }),
        problem('b-mesmo', PFC, 'solido', { type: 'logica', withinBand: 'alta' }),
      ],
      attempts: [attempt('s1', 'ideia', 1, { missing: 'ideia' })],
    }
    expect(skillSignal(stateOf(s), PFC)).toBe('mesmo-tipo')
    expect(choose(s).choice).toMatchObject({ band: 'solido', mode: 'mesmo-tipo' })
    expect(chosenId(s)).toBe('b-mesmo')
  })
})

describe('sem candidato: o motivo é dito e nada entra no lugar (D8.6)', () => {
  it('falta problema no banco', () => {
    const { choice, gaps } = choose({ declared: { [PFC]: 'uso' }, problems: [problem('a', PFC, 'aquecimento'), problem('f', PFC, 'forte')] })
    expect(choice).toBeUndefined()
    expect(gaps).toEqual([{ skillId: PFC, band: 'solido', kind: 'falta-problema', message: 'Princípio fundamental da contagem em Sólido: o banco ainda não tem problema nessa faixa.' }])
  })

  it('tudo resolvido', () => {
    const { choice, gaps } = choose({ problems: [problem('a', PFC, 'aquecimento'), problem('b', PFC, 'aquecimento')], attempts: [attempt('a', 'sozinho', 1), attempt('b', 'ideia', 2)] })
    expect(choice).toBeUndefined()
    expect(gaps).toMatchObject([{ kind: 'tudo-resolvido', band: 'aquecimento' }])
    expect(gaps[0].message).toContain('pelos 2 problemas')
  })

  it('pré-requisito: diz o que falta e em que nível', () => {
    const { choice, gaps } = choose({ problems: [problem('a', PFC, 'aquecimento', { requires: [{ skill: EQ, as: 'aplicacao', why: 'teste' }] })] })
    expect(choice).toBeUndefined()
    expect(gaps[0].message).toBe('Princípio fundamental da contagem em Aquecimento: o problema inédito pede antes Equações do 1º grau e modelagem (Aquecimento conquistado ou declarado).')
  })

  it('as cinco faixas conquistadas', () => {
    const bands: Band[] = ['aquecimento', 'solido', 'forte', 'profundo', 'extremo']
    const done = bands.map((band, i) => conquer(PFC, band, 1 + i * 10))
    const { choice, gaps } = choose({ problems: done.flatMap((d) => d.problems), attempts: done.flatMap((d) => d.attempts) })
    expect(choice).toBeUndefined()
    expect(gaps).toMatchObject([{ kind: 'faixas-conquistadas' }])
  })

  it('na sessão: o tempo fica vazio, sem curso e sem problema de outra faixa', () => {
    const plan = session({ declared: { [PFC]: 'uso' }, problems: [problem('a', PFC, 'aquecimento'), problem('f', PFC, 'forte')] })
    expect(plan.items).toEqual([])
    expect(plan.plannedMinutes).toBe(0)
    expect(plan.gaps).toMatchObject([{ skillId: PFC, kind: 'falta-problema' }])
  })
})

describe('botões "mais fácil", "mais difícil" e "outro" (D8.5)', () => {
  const declared = { [PFC]: 'uso' as const }
  const problems = [
    problem('a-topo', PFC, 'aquecimento', { withinBand: 'alta' }),
    problem('s-baixa', PFC, 'solido', { withinBand: 'baixa' }),
    problem('s-media', PFC, 'solido', { withinBand: 'media' }),
    problem('s-media-2', PFC, 'solido', { withinBand: 'media' }),
    problem('s-alta', PFC, 'solido', { withinBand: 'alta' }),
    problem('f-baixa', PFC, 'forte', { withinBand: 'baixa' }),
  ]
  const nudge = (kind: Nudge['kind'], problemId: string, day = 10): Nudge => ({ skillId: PFC, kind, problemId, at: at(day) })

  it('"outro": tira o problema da tela e escolhe de novo pelas mesmas regras', () => {
    expect(chosenId({ declared, problems })).toBe('s-baixa')
    expect(chosenId({ declared, problems }, PFC, { nudge: nudge('outro', 's-baixa') })).toBe('s-media')
  })

  it('"mais fácil": mais baixo na faixa; sem isso, o topo da anterior', () => {
    expect(choose({ declared, problems }, PFC, { nudge: nudge('mais-facil', 's-media') }).choice).toMatchObject({ mode: 'mais-facil', problem: { id: 's-baixa' } })
    expect(choose({ declared, problems }, PFC, { nudge: nudge('mais-facil', 's-baixa') }).choice).toMatchObject({ mode: 'mais-facil', band: 'aquecimento', problem: { id: 'a-topo' } })
  })

  it('"mais difícil": mais alto na faixa; sem isso, a parte baixa da seguinte', () => {
    expect(choose({ declared, problems }, PFC, { nudge: nudge('mais-dificil', 's-baixa') }).choice).toMatchObject({ mode: 'mais-dificil', problem: { id: 's-media' } })
    expect(choose({ declared, problems }, PFC, { nudge: nudge('mais-dificil', 's-alta') }).choice).toMatchObject({ mode: 'mais-dificil', band: 'forte', problem: { id: 'f-baixa' } })
  })

  it('sem o que foi pedido: diz isso e mantém a escolha normal', () => {
    const only = [problem('s', PFC, 'solido')]
    for (const kind of ['mais-facil', 'mais-dificil', 'outro'] as const) {
      const { choice, gaps } = choose({ declared, problems: only }, PFC, { nudge: nudge(kind, 's') })
      expect(choice).toMatchObject({ mode: 'trabalho', problem: { id: 's' } })
      expect(gaps).toMatchObject([{ kind: 'sem-alternativa' }])
    }
  })

  it('valem só para a próxima escolha: uma tentativa ou pausa na habilidade depois do toque encerra o pedido', () => {
    const asked = nudge('mais-dificil', 's-baixa', 10)
    expect(chosenId({ declared, problems }, PFC, { nudge: asked })).toBe('s-media')
    // a escolha foi usada: o problema pedido foi tentado depois do toque
    const after: Scenario = { declared, problems, attempts: [attempt('s-media', 'ideia', 11)] }
    expect(choose(after, PFC, { nudge: asked }).choice).toEqual(choose(after).choice)
    // pausar o problema escolhido também encerra
    const paused: Scenario = { declared, problems, inProgress: { 's-media': { pauses: [at(11)] } } }
    expect(choose(paused, PFC, { nudge: asked }).choice).toEqual(choose(paused).choice)
    // tentativa anterior ao toque não encerra
    const before: Scenario = { declared, problems, attempts: [attempt('s-media-2', 'ideia', 9)] }
    expect(choose(before, PFC, { nudge: asked }).choice).toMatchObject({ mode: 'mais-dificil' })
  })

  it('valem só para a habilidade do pedido e, na sessão, só para a 1ª escolha dela', () => {
    const other = [problem('c-baixa', COMB, 'aquecimento', { withinBand: 'baixa' }), problem('c-alta', COMB, 'aquecimento', { withinBand: 'alta' })]
    const s: Scenario = { declared, problems: [...problems, ...other] }
    expect(chosenId(s, COMB, { nudge: nudge('mais-dificil', 's-baixa') })).toBe('c-baixa')
    const plan = session(s, { nudge: nudge('mais-dificil', 's-media'), sessionMinutes: 40, olympicMinutes: 40 })
    expect(problemsOf(plan).map((p) => [p.problemId, p.mode])).toEqual([
      ['s-alta', 'mais-dificil'],
      ['s-baixa', 'trabalho'],
    ])
  })

  it('na sessão, o problema trocado por um botão não volta nas escolhas seguintes (PR-P4)', () => {
    const s: Scenario = { declared, problems }
    const two = { sessionMinutes: 40, olympicMinutes: 40 }
    expect(idsOf(session(s, two))).toEqual(['s-baixa', 's-media'])
    // "outro" em s-baixa: sem isto, ele voltaria como 2º problema da mesma sessão
    expect(idsOf(session(s, { ...two, nudge: nudge('outro', 's-baixa') }))).toEqual(['s-media', 's-media-2'])
    // "mais difícil" em s-baixa: o problema fácil demais sai, e o 2º segue as regras normais
    expect(problemsOf(session(s, { ...two, nudge: nudge('mais-dificil', 's-baixa') })).map((p) => [p.problemId, p.mode])).toEqual([
      ['s-media', 'mais-dificil'],
      ['s-media-2', 'trabalho'],
    ])
    // "outro" só adia: com dois problemas ao todo, o trocado passa para o fim; "mais difícil" tira de vez
    const pair: Scenario = { declared, problems: [problems[1], problems[2]] }
    expect(idsOf(session(pair, { ...two, nudge: nudge('outro', 's-baixa') }))).toEqual(['s-media', 's-baixa'])
    expect(idsOf(session(pair, { ...two, nudge: nudge('mais-dificil', 's-baixa') }))).toEqual(['s-media'])
    // sem alternativa, o problema fica na sessão (e o motivo é dito)
    const only = session({ declared, problems: [problem('s', PFC, 'solido')] }, { ...two, nudge: nudge('outro', 's') })
    expect(idsOf(only)).toEqual(['s'])
    expect(only.gaps).toMatchObject([{ kind: 'sem-alternativa' }])
    // pedido já usado (tentativa depois do toque): nada é tirado da sessão
    const used: Scenario = { declared, problems, attempts: [attempt('s-alta', 'ideia', 11)] }
    expect(idsOf(session(used, { ...two, nudge: nudge('outro', 's-baixa') }))).toEqual(idsOf(session(used, two)))
  })
})

describe('tempo olímpico da sessão (D7)', () => {
  const declared = { [PFC]: 'uso' as const, [COMB]: 'domino' as const, [DIV]: 'uso' as const }
  const short = (id: string, skill = PFC, minutes = 20) => problem(id, skill, 'solido', { minutes })
  const lesson: UnNeed = { id: 'un:aula', skillId: 'cnt.inclusao-exclusao', reason: 'teoria', minutes: 40 }

  it('um longo ou dois curtos', () => {
    const two = session({ declared, problems: [short('p1', PFC, 25), short('p2', PFC, 25), short('p3', PFC, 25)] }, { sessionMinutes: 50 })
    expect(idsOf(two)).toEqual(['p1', 'p2'])
    const one = session({ declared, problems: [problem('longo', COMB, 'forte', { minutes: 45 }), problem('outro', COMB, 'forte', { minutes: 45 })] }, { focus: [COMB], sessionMinutes: 50 })
    expect(idsOf(one)).toEqual(['longo'])
  })

  it('dois curtos por habilidade: o terceiro vem da habilidade seguinte da frente', () => {
    const plan = session({ declared, problems: [short('p1', PFC, 15), short('p2', PFC, 15), short('p3', PFC, 15), short('d1', DIV, 15)] }, { focus: [PFC, DIV], sessionMinutes: 50 })
    expect(problemsOf(plan).map((p) => [p.problemId, p.skillId])).toEqual([
      ['p1', PFC],
      ['p2', PFC],
      ['d1', DIV],
    ])
  })

  it('o tempo olímpico é um mínimo: o problema longo entra inteiro, mesmo passando dos 50 min', () => {
    const plan = session({ declared, problems: [problem('longo', COMB, 'forte', { minutes: 70 })] }, { focus: [COMB], un: [lesson] })
    expect(idsOf(plan)).toEqual(['longo'])
    expect(plan.problemMinutes).toBe(70)
    expect(plan.unLeftOut).toEqual([{ id: 'un:aula', why: 'nao-coube' }])
  })

  it('sem motivo para o curso, a sessão inteira de 90 min é de problemas', () => {
    const problems = [short('p1'), short('p2'), short('p3'), short('p4'), short('d1', DIV), short('d2', DIV), short('d3', DIV)]
    const plan = session({ declared, problems }, { focus: [PFC, DIV] })
    expect(plan.items.every((i) => i.kind === 'problema')).toBe(true)
    expect(plan.unMinutes).toBe(0)
    expect(plan.problemMinutes).toBe(80)
    expect(plan.plannedMinutes).toBeGreaterThanOrEqual(SELECT.sessionMinutes - SELECT.slackMinutes)
    // os 50 min da frente, depois o resto: em rodízio entre as habilidades
    expect(problemsOf(plan).map((p) => [p.problemId, p.role])).toEqual([
      ['p1', 'frente'],
      ['p2', 'frente'],
      ['d1', 'extra'],
      ['d2', 'extra'],
    ])
  })

  it('com motivo, o curso entra depois do tempo olímpico, no que resta', () => {
    const plan = session({ declared, problems: [short('p1', PFC, 25), short('p2', PFC, 25), short('p3', PFC, 25)] }, { un: [lesson] })
    expect(idsOf(plan)).toEqual(['p1', 'p2', 'un:aula'])
    expect(plan.items[2]).toMatchObject({ kind: 'un', reason: 'teoria', minutes: 40 })
    expect([plan.problemMinutes, plan.unMinutes, plan.plannedMinutes]).toEqual([50, 40, 90])
  })

  it('o curso não toma o tempo olímpico: o que não cabe fica de fora', () => {
    const fix: UnNeed = { id: 'un:fixacao', reason: 'fixacao', minutes: 30 }
    const plan = session({ declared, problems: [short('p1', PFC, 25), short('p2', PFC, 25)] }, { un: [lesson, fix] })
    expect(idsOf(plan)).toEqual(['p1', 'p2', 'un:aula'])
    expect(plan.unLeftOut).toEqual([{ id: 'un:fixacao', why: 'nao-coube' }])
  })

  it('se depois do curso ainda sobra tempo, entram mais problemas', () => {
    const quick: UnNeed = { id: 'un:fixacao', reason: 'fixacao', minutes: 15 }
    const plan = session({ declared, problems: [short('p1', PFC, 25), short('p2', PFC, 25), short('p3', PFC, 25)] }, { un: [quick] })
    expect(plan.items.map((i) => (i.kind === 'problema' ? i.role : 'un'))).toEqual(['frente', 'frente', 'un', 'extra'])
    expect(plan.plannedMinutes).toBe(90)
  })

  it('"só problemas hoje": o curso fica de fora, mesmo com motivo', () => {
    const problems = [short('p1'), short('p2'), short('p3'), short('p4'), short('p5')]
    const plan = session({ declared, problems }, { un: [lesson], onlyProblems: true })
    expect(plan.items.every((i) => i.kind === 'problema')).toBe(true)
    expect(plan.problemMinutes).toBe(80)
    expect(plan.unLeftOut).toEqual([{ id: 'un:aula', why: 'so-problemas' }])
  })

  it('o curso nunca completa carga horária: sem problema e sem motivo, a sessão fica vazia', () => {
    const plan = session({ declared, problems: [] })
    expect(plan.items).toEqual([])
    expect(plan.gaps).toMatchObject([{ kind: 'falta-problema' }])
  })

  it('depois de "faltou teoria", a aula vem antes do problema da habilidade', () => {
    const s: Scenario = {
      declared,
      problems: [short('p1'), short('p2'), short('p3'), short('d1', DIV), short('d2', DIV)],
      attempts: [attempt('p1', 'nao-comecei', 1, { missing: 'teoria' })],
    }
    const un: UnNeed[] = [
      { id: 'un:aula-pfc', skillId: PFC, reason: 'faltou-teoria', minutes: 20 },
      { id: 'un:fixacao-pfc', skillId: PFC, reason: 'faltou-teoria', minutes: 10 },
    ]
    const plan = session(s, { focus: [PFC, DIV], un })
    expect(idsOf(plan)).toEqual(['d1', 'd2', 'un:aula-pfc', 'un:fixacao-pfc', 'p2'])
    // "só problemas hoje" dispensa a aula, e o problema volta à frente
    expect(idsOf(session(s, { focus: [PFC, DIV], un, onlyProblems: true })).slice(0, 2)).toEqual(['p2', 'p3'])
  })

  it('depois da aula de "faltou teoria", o problema da habilidade vem antes do das outras, mesmo com a frente longa (PR-P4)', () => {
    const s: Scenario = {
      declared: { ...declared, [EQ]: 'uso', [GEO]: 'uso' },
      problems: [short('p1'), short('p2'), short('d1', DIV), short('d2', DIV), short('e1', EQ), short('e2', EQ), short('g1', GEO)],
      attempts: [attempt('p1', 'nao-comecei', 1, { missing: 'teoria' })],
    }
    const un: UnNeed[] = [{ id: 'un:aula-pfc', skillId: PFC, reason: 'faltou-teoria', minutes: 15 }]
    // sem isto, o rodízio seguiria por Equações e Geometria, e o problema de PFC ficaria para outra sessão
    expect(idsOf(session(s, { focus: [PFC, DIV, EQ, GEO], un }))).toEqual(['d1', 'd2', 'un:aula-pfc', 'p2', 'e1'])
  })

  it('se a aula de "faltou teoria" não cabe, o problema da habilidade espera a próxima sessão', () => {
    const s: Scenario = {
      declared,
      problems: [short('p1'), short('p2'), short('p3'), short('d1', DIV), short('d2', DIV), short('d3', DIV), short('d4', DIV)],
      attempts: [attempt('p1', 'nao-comecei', 1, { missing: 'teoria' })],
    }
    const long: UnNeed[] = [{ id: 'un:aula-pfc', skillId: PFC, reason: 'faltou-teoria', minutes: 70 }]
    const plan = session(s, { focus: [PFC, DIV], un: long })
    // a aula não coube depois dos 40 min de problemas; o resto da sessão não leva problema de PFC
    expect(plan.unLeftOut).toEqual([{ id: 'un:aula-pfc', why: 'nao-coube' }])
    expect(idsOf(plan)).toEqual(['d1', 'd2', 'd3', 'd4'])
    expect(problemsOf(plan).some((p) => p.skillId === PFC)).toBe(false)
    // coube a aula, não a Fixação: ainda espera
    const half: UnNeed[] = [
      { id: 'un:aula-pfc', skillId: PFC, reason: 'faltou-teoria', minutes: 20 },
      { id: 'un:fixacao-pfc', skillId: PFC, reason: 'faltou-teoria', minutes: 45 },
    ]
    const partial = session(s, { focus: [PFC, DIV], un: half })
    expect(idsOf(partial)).toEqual(['d1', 'd2', 'un:aula-pfc', 'd3'])
    expect(partial.unLeftOut).toEqual([{ id: 'un:fixacao-pfc', why: 'nao-coube' }])
    // "só problemas hoje" é escolha sua: dispensa a aula e o problema entra
    expect(idsOf(session(s, { focus: [PFC, DIV], un: long, onlyProblems: true })).slice(0, 2)).toEqual(['p2', 'p3'])
  })

  it('tempo olímpico e sessão são ajustáveis', () => {
    const problems = [short('p1'), short('p2'), short('p3'), short('p4'), short('p5'), short('p6')]
    const plan = session({ declared, problems }, { sessionMinutes: 60, olympicMinutes: 30, un: [{ id: 'un:x', reason: 'escolha', minutes: 20 }] })
    expect(plan.items.map((i) => (i.kind === 'problema' ? i.role : 'un'))).toEqual(['frente', 'un', 'extra'])
    expect([plan.sessionMinutes, plan.olympicMinutes, plan.plannedMinutes]).toEqual([60, 30, 60])
  })

  it('`exclude`: o que já está em outra sessão do plano não entra, e não é lacuna do banco (PR-P4)', () => {
    const problems = [short('p1'), short('p2'), short('p3'), short('d1', DIV)]
    const first = session({ declared, problems }, { focus: [PFC, DIV], sessionMinutes: 50 })
    expect(idsOf(first)).toEqual(['p1', 'p2'])
    const second = session({ declared, problems }, { focus: [PFC, DIV], sessionMinutes: 50, exclude: idsOf(first) })
    expect(idsOf(second)).toEqual(['p3', 'd1'])
    // tudo em outra sessão: o tempo fica vazio, sem inventar "falta problema"
    const none = session({ declared, problems }, { focus: [PFC, DIV], exclude: ['p1', 'p2', 'p3', 'd1'] })
    expect(none.items).toEqual([])
    expect(none.gaps).toEqual([])
    // vale também para o problema em andamento, que continua na sessão em que já está
    const paused: Scenario = { declared, problems, inProgress: { p3: { pauses: [at(2)] } } }
    expect(idsOf(session(paused, { sessionMinutes: 50 }))[0]).toBe('p3')
    expect(idsOf(session(paused, { sessionMinutes: 50, exclude: ['p3'] }))).toEqual(['p1', 'p2'])
  })

  it('função pura: mesma entrada, mesma saída, e a entrada não muda', () => {
    const s: Scenario = { declared, problems: [short('p1'), short('p2'), short('d1', DIV)], attempts: [attempt('p1', 'sozinho', 1)], inProgress: { d1: { pauses: [at(2)] } } }
    const request: SessionRequest = { ...stateOf(s), focus: [PFC, DIV], un: [lesson] }
    const copy = structuredClone({ ...request, evidence: [...request.evidence], theoryKnown: [...request.theoryKnown] })
    const first = planSession(request)
    expect(planSession(request)).toEqual(first)
    expect(structuredClone({ ...request, evidence: [...request.evidence], theoryKnown: [...request.theoryKnown] })).toEqual(copy)
  })
})

describe('problema em andamento (D7)', () => {
  const declared = { [PFC]: 'uso' as const }
  const problems = [problem('pausado', PFC, 'solido', { minutes: 40 }), problem('novo', PFC, 'solido'), problem('novo-2', PFC, 'solido')]

  it('vem primeiro e continua; não é escolhido de novo como inédito', () => {
    const plan = session({ declared, problems, inProgress: { pausado: { pauses: [at(5)] } } }, { sessionMinutes: 50 })
    expect(problemsOf(plan).map((p) => [p.problemId, p.role, p.minutes])).toEqual([['pausado', 'andamento', 40]])
    expect(chosenId({ declared, problems, inProgress: { pausado: { pauses: [at(5)] } } })).toBe('novo')
  })

  it('com o tempo já gasto, reserva o que falta; sem saber, a estimativa inteira', () => {
    const s: Scenario = { declared, problems, inProgress: { pausado: { pauses: [at(5)] } } }
    expect(problemsOf(session(s, { minutesSpent: { pausado: 25 } }))[0]).toMatchObject({ problemId: 'pausado', minutes: 15 })
    expect(problemsOf(session(s, { minutesSpent: { pausado: 90 } }))[0]).toMatchObject({ problemId: 'pausado', minutes: 10 })
    expect(problemsOf(session(s))[0]).toMatchObject({ problemId: 'pausado', minutes: 40 })
  })

  it('o mais antigo primeiro, e o que não cabe espera a próxima sessão', () => {
    const three = [problem('a', PFC, 'solido', { minutes: 45 }), problem('b', PFC, 'solido', { minutes: 45 }), problem('c', PFC, 'solido', { minutes: 45 })]
    const plan = session({ declared, problems: three, inProgress: { a: { pauses: [at(7)] }, b: { pauses: [at(3)] }, c: { pauses: [at(5)] } } })
    expect(idsOf(plan)).toEqual(['b', 'c'])
  })

  it('depois de 3 sessões em andamento, oferece a próxima dica; a solução só depois das dicas', () => {
    const hinted = [problem('pausado', PFC, 'solido', {
      hints: ['dica fictícia 1', 'dica fictícia 2'],
      links: { statement: 'https://example.org/prova.pdf', solutionKind: 'oficial' },
      content: { statement: 'Enunciado de teste.', solution: 'Solução de teste.', credit: 'Fonte de teste' },
    })]
    const open = (pauses: number[], help?: InProgress['help']) => ({ pausado: { pauses: pauses.map(at), ...(help && { help }) } })
    const offer = (inProgress: Record<string, InProgress>, list = hinted) => problemsOf(session({ declared, problems: list, inProgress }))[0].offerHelp
    expect(offer(open([1, 2]))).toBeUndefined()
    // pausar duas vezes no mesmo dia é uma sessão só
    expect(offer(open([1, 2, 2]))).toBeUndefined()
    expect(offer(open([1, 2, 3]))).toBe('dica-1')
    expect(offer(open([1, 2, 3], 'dica-1'))).toBe('dica-2')
    expect(offer(open([1, 2, 3], 'dica-2'))).toBe('solucao')
    expect(offer(open([1, 2, 3], 'solucao'))).toBeUndefined()
    // sem dica confiável, vai direto à solução
    expect(offer(open([1, 2, 3]), [problem('pausado', PFC, 'solido')])).toBe('solucao')
  })

  it('problema sem classificação (pessoal) em andamento continua na sessão, com o tempo nominal', () => {
    const plan = session({ declared, problems, inProgress: { 'meu-problema': { pauses: [at(4)] } } }, { sessionMinutes: 30, olympicMinutes: 30 })
    expect(plan.items).toMatchObject([{ kind: 'problema', role: 'andamento', problemId: 'meu-problema', minutes: SELECT.unclassifiedMinutes }])
    expect(problemsOf(plan)[0].skillId).toBeUndefined()
  })
})

describe('manutenção na sessão (D6 e D7)', () => {
  const declared = { [PFC]: 'uso' as const }
  const div = conquer(DIV, 'solido')
  const base: Scenario = {
    declared,
    problems: [...div.problems, problem('d-novo', DIV, 'solido'), problem('d-novo-2', DIV, 'solido'), problem('p1', PFC, 'solido'), problem('p2', PFC, 'solido'), problem('p3', PFC, 'solido'), problem('p4', PFC, 'solido')],
    attempts: div.attempts,
  }
  const due = [{ skillId: DIV, band: 'solido' as const }]

  it('vem antes da frente, 1 por sessão', () => {
    const plan = session(base, { maintenance: { due } })
    expect(problemsOf(plan).map((p) => [p.problemId, p.role])).toEqual([
      ['d-novo', 'manutencao'],
      ['p1', 'frente'],
      ['p2', 'extra'],
      ['p3', 'extra'],
    ])
    expect(problemsOf(plan).filter((p) => p.role === 'manutencao')).toHaveLength(SELECT.maintenancePerSession)
  })

  it('orçamento de 2 por semana: gasto, a manutenção espera', () => {
    expect(problemsOf(session(base, { maintenance: { due, usedThisWeek: 1 } }))[0].role).toBe('manutencao')
    const plan = session(base, { maintenance: { due, usedThisWeek: SELECT.maintenancePerWeek } })
    expect(problemsOf(plan).some((p) => p.role === 'manutencao')).toBe(false)
    expect(plan.gaps).toEqual([])
  })

  it('a habilidade pode ser auxiliar, e o problema que cobre mais vencidas vem antes', () => {
    const comb = conquer(COMB, 'solido', 20)
    const s: Scenario = {
      declared,
      problems: [...div.problems, ...comb.problems, problem('a-so-div', DIV, 'solido'), problem('b-os-dois', PFC, 'solido', { alsoSkills: [DIV, COMB] })],
      attempts: [...div.attempts, ...comb.attempts],
    }
    const plan = session(s, { focus: [], maintenance: { due: [...due, { skillId: COMB, band: 'solido' }] } })
    expect(problemsOf(plan)[0]).toMatchObject({ problemId: 'b-os-dois', role: 'manutencao', skillId: DIV })
  })

  it('sem problema novo na faixa: diz o motivo e tenta a próxima vencida', () => {
    const comb = conquer(COMB, 'solido', 20)
    const s: Scenario = { declared, problems: [...div.problems, ...comb.problems, problem('c-novo', COMB, 'solido')], attempts: [...div.attempts, ...comb.attempts] }
    const plan = session(s, { focus: [], maintenance: { due: [...due, { skillId: COMB, band: 'solido' }] } })
    expect(problemsOf(plan)).toMatchObject([{ problemId: 'c-novo', role: 'manutencao', skillId: COMB }])
    expect(plan.gaps).toMatchObject([{ skillId: DIV, band: 'solido', kind: 'tudo-resolvido' }])
    expect(plan.gaps[0].message).toContain('Manutenção de Divisão euclidiana e divisibilidade (Sólido)')
  })
})

// ── Testes de referência: os três exemplos de D12 ─────────────────────────

describe('D12, exemplo 1: "Sei usar" vai direto aos problemas', () => {
  // PFC declarado "Sei usar": Aquecimento declarada, trabalho em Sólido. Sessão de 90 min.
  // O exemplo supõe 3 problemas de PFC em Sólido no banco.
  const PROB_A = 'p-2'
  const PROB_B = 'p-26'
  const THIRD = 'ex1-terceiro-de-pfc'
  const problems = [
    problem(PROB_A, PFC, 'solido', { minutes: 25, type: 'contagem-de-configuracoes', withinBand: 'baixa' }),
    problem(PROB_B, PFC, 'solido', { minutes: 20, type: 'contagem-com-restricao' }),
    problem(THIRD, PFC, 'solido', { minutes: 25, type: 'contagem-de-configuracoes', withinBand: 'alta' }),
    problem('ex1-pfc-aquecimento', PFC, 'aquecimento', { minutes: 8 }),
    // outra habilidade central, na faixa de trabalho dela (Combinações, "Domino": Forte)
    problem('ex1-outra-central', COMB, 'forte', { minutes: 45 }),
  ]
  const declared = { [PFC]: 'uso' as const, [COMB]: 'domino' as const }
  const s: Scenario = { problems, declared }

  it('nada de Embasamento obrigatório: dois problemas de Sólido, de tipos diferentes', () => {
    const e = evidenceOf(s).get(PFC)!
    expect(e.bands[0].state).toBe('declarada')
    expect(e.workBand).toBe('solido')

    const plan = session(s, { focus: [PFC, COMB], un: [{ id: 'un:aula-inclusao-exclusao', skillId: 'cnt.inclusao-exclusao', reason: 'teoria', minutes: 45 }] })
    const [first, second] = problemsOf(plan)
    expect([first.problemId, second.problemId]).toEqual([PROB_A, PROB_B])
    expect([first.band, second.band]).toEqual(['solido', 'solido'])
    expect([first.minutes, second.minutes]).toEqual([25, 20])
    // os outros 45 min: há motivo para o curso (a teoria de Inclusão-Exclusão ainda não foi estudada)
    expect(idsOf(plan)).toEqual([PROB_A, PROB_B, 'un:aula-inclusao-exclusao'])
    expect(plan.items[2]).toMatchObject({ kind: 'un', reason: 'teoria', minutes: 45 })
    expect(plan.plannedMinutes).toBe(90)
    expect(plan.gaps).toEqual([])
  })

  it('sem motivo para o curso: entra um problema de outra habilidade central, na faixa de trabalho dela', () => {
    const plan = session(s, { focus: [PFC, COMB] })
    expect(problemsOf(plan).map((p) => [p.problemId, p.skillId, p.band])).toEqual([
      [PROB_A, PFC, 'solido'],
      [PROB_B, PFC, 'solido'],
      ['ex1-outra-central', COMB, 'forte'],
    ])
    expect(plan.unMinutes).toBe(0)
    expect(plan.plannedMinutes).toBe(90)
  })

  it('resultado: "sozinho" conta 1 de 3; "achei o caminho" conta para a taxa, não para os 3', () => {
    const attempts = [attempt(PROB_A, 'sozinho', 1), attempt(PROB_B, 'caminho', 1, { missing: 'conta' })]
    const solido = evidenceOf({ ...s, attempts }).get(PFC)!.bands[1]
    expect(solido).toMatchObject({ band: 'solido', state: 'em-treino', solved: 1, recent: { good: 2, total: 2 } })
    // faltam 2 "sozinho" e mais 1 dia, pelo menos 7 dias depois
    expect(bandCount(solido)).toBe('1 de 3 resolvidos sozinho · 1 tipo de 2 · 1 dia de 2')
  })

  it('o banco só tem 3 de PFC nessa faixa: se um falhar, falta problema, e o plano diz', () => {
    const attempts = [attempt(PROB_A, 'sozinho', 1), attempt(PROB_B, 'caminho', 1, { missing: 'conta' })]
    expect(chosenId({ ...s, attempts })).toBe(THIRD)
    const failed: Scenario = { ...s, attempts: [...attempts, attempt(THIRD, 'nao-comecei', 9)] }
    const { choice, gaps } = choose(failed)
    expect(choice).toBeUndefined()
    expect(gaps).toMatchObject([{ skillId: PFC, band: 'solido', kind: 'tudo-resolvido' }])
    // e a sessão não preenche a vaga do PFC com outra faixa nem com curso
    const plan = session(failed, { focus: [PFC] })
    expect(plan.items).toEqual([])
    expect(plan.gaps).toMatchObject([{ kind: 'tudo-resolvido' }])
  })
})

describe('D12, exemplo 2: travou num difícil, e nada é rebaixado', () => {
  // Combinações com Sólido conquistada e trabalho em Forte. O único Forte do banco é o q20.
  const Q20 = 'p-15'
  const Q16 = 'p-16'
  const solid = conquer(COMB, 'solido', 1, 'ex2-solido')
  const q20 = problem(Q20, COMB, 'forte', { minutes: 30, type: 'equacao-diofantina', solutionTechniques: ['equacionar', 'dupla-contagem', 'casos'] })
  const problems = [
    ...solid.problems,
    q20,
    // o topo do Sólido, com as técnicas do q20 (equacionar, casos)
    problem(Q16, COMB, 'solido', { withinBand: 'alta', solutionTechniques: ['equacionar', 'casos'] }),
    problem('ex2-solido-facil', COMB, 'solido', { withinBand: 'baixa' }),
  ]
  const stuck = attempt(Q20, 'nao-comecei', 12, { missing: 'ideia' })
  const s: Scenario = { problems, attempts: [...solid.attempts, stuck], today: 12 }

  it('antes: Sólido conquistada, e o problema da vez é o q20, em Forte', () => {
    const before: Scenario = { problems, attempts: solid.attempts, today: 11 }
    expect(evidenceOf(before).get(COMB)).toMatchObject({ capacity: 'solido', workBand: 'forte' })
    expect(choose(before, COMB).choice).toMatchObject({ band: 'forte', problem: { id: Q20 } })
  })

  it('"não soube começar", faltou a ideia: nada é rebaixado', () => {
    const e = evidenceOf(s).get(COMB)!
    expect(e.capacity).toBe('solido')
    expect(e.bands[1].state).toBe('conquistada')
    expect(e.workBand).toBe('forte')
    expect(skillSignal(stateOf(s), COMB)).toBe('mesmo-tipo')
  })

  it('a ajuda vem em ordem: dica 1 se houver dica confiável; sem dica, direto a solução', () => {
    const asHelp = (p: OlympicProblemV2) => ({ hints: p.hints, solutionUrl: p.links.solution })
    expect(nextHelp(asHelp(q20), undefined)).toBe('solucao')
    const hinted = { ...q20, hints: ['dica fictícia: a técnica', 'dica fictícia: a observação-chave'] }
    expect(nextHelp(asHelp(hinted), undefined)).toBe('dica-1')
    expect(nextHelp(asHelp(hinted), 'dica-1')).toBe('dica-2')
    expect(nextHelp(asHelp(hinted), 'dica-2')).toBe('solucao')
  })

  it('não há outro Forte: o Atlas diz isso e usa o topo do Sólido', () => {
    const { choice, gaps } = choose(s, COMB)
    expect(gaps).toMatchObject([{ skillId: COMB, band: 'forte', kind: 'tudo-resolvido' }])
    expect(gaps[0].message).toBe('Combinações em Forte: você já passou pelo único problema que o banco tem nessa faixa. Falta problema novo.')
    expect(choice).toMatchObject({ band: 'solido', mode: 'faixa-anterior', problem: { id: Q16 } })
    expect(choice!.why).toContain('topo de Sólido')
    expect(choice!.why).toContain('sem contar para conquistar Forte')
    // na sessão, o mesmo: o problema entra com o motivo dito
    const plan = session(s, { focus: [COMB], sessionMinutes: 30, olympicMinutes: 30 })
    expect(problemsOf(plan)).toMatchObject([{ problemId: Q16, mode: 'faixa-anterior', band: 'solido' }])
    expect(plan.gaps).toMatchObject([{ kind: 'tudo-resolvido', band: 'forte' }])
  })

  it('resolver o do Sólido não conta como conquista de Forte, e depois dele volta a faltar problema', () => {
    const after: Scenario = { ...s, attempts: [...s.attempts!, attempt(Q16, 'sozinho', 13)], today: 13 }
    const e = evidenceOf(after).get(COMB)!
    expect(e.bands[2]).toMatchObject({ band: 'forte', solved: 0, state: 'em-treino' })
    expect(e.bands[1].solved).toBe(4)
    const { choice, gaps } = choose(after, COMB)
    expect(choice).toBeUndefined()
    expect(gaps).toMatchObject([{ band: 'forte', kind: 'tudo-resolvido' }])
  })

  it('revanche do q20 em 14 dias, sem contar para conquistar', () => {
    const state = stateOf(s)
    const on = (day: number) => rematches(state, new Date(at(day)))
    expect(on(12)).toEqual([{ problemId: Q20, skillId: COMB, band: 'forte', from: '2026-09-26', due: false }])
    expect(on(25)[0].due).toBe(false)
    expect(on(26)[0].due).toBe(true)
    // o q20 já foi visto: não volta como candidato inédito
    expect(choose(s, COMB).choice!.problem.id).not.toBe(Q20)
    // feita a revanche, mesmo resolvida sozinho, Forte não ganha um resolvido
    const again: Scenario = { ...s, attempts: [...s.attempts!, attempt(Q20, 'sozinho', 26)], today: 26 }
    expect(evidenceOf(again).get(COMB)!.bands[2]).toMatchObject({ solved: 0, rematches: 1 })
    expect(rematches(stateOf(again), new Date(at(40)))).toEqual([])
  })

  it('se a marca fosse "faltou teoria": a aula do curso mais 1 Fixação entram, com esse motivo', () => {
    const theory: Scenario = { ...s, attempts: [...solid.attempts, attempt(Q20, 'nao-comecei', 12, { missing: 'teoria' })] }
    expect(skillSignal(stateOf(theory), COMB)).toBe('faltou-teoria')
    const plan = session(theory, {
      focus: [COMB],
      un: [
        { id: 'un:aula-combinacoes', skillId: COMB, reason: 'faltou-teoria', minutes: 30 },
        { id: 'un:fixacao-combinacoes', skillId: COMB, reason: 'faltou-teoria', minutes: 15 },
      ],
    })
    expect(plan.items.map((i) => [i.kind, i.kind === 'un' ? i.reason : i.role])).toEqual([
      ['un', 'faltou-teoria'],
      ['un', 'faltou-teoria'],
    ])
    // sem a marca, não há rota para a teoria: nenhum curso entra sozinho
    expect(session(s, { focus: [COMB] }).items.every((i) => i.kind === 'problema')).toBe(true)
  })
})

describe('D12, exemplo 3: semana com prova, problema em andamento e manutenção', () => {
  // Semana de segunda 19/10 a domingo 25/10/2026. Sessões na quarta (21) e no sábado (24);
  // prova de Português na quinta (22). Dia N = N dias depois de 01/09: terça 20/10 é o dia
  // 50 e sexta 23/10 é o dia 53.
  const TUESDAY = 50
  const FRIDAY = 53
  const GEOMETRY = 'ex3-geometria-forte'
  const MAINTENANCE = 'ex3-divisibilidade-novo'
  // Divisibilidade: Sólido conquistada em 23/09, 30 dias antes da sexta
  const div = conquer(DIV, 'solido', 15, 'ex3-divisibilidade')
  const problems = [
    ...div.problems,
    problem(GEOMETRY, GEO, 'forte', { minutes: 60, type: 'geometria-plana' }),
    // "vem do banco ampliado": hoje o banco só tem 2 problemas de Divisibilidade
    problem(MAINTENANCE, DIV, 'solido', { minutes: 20, type: 'divisibilidade' }),
    problem('ex3-pfc-solido', PFC, 'solido', { minutes: 20 }),
  ]
  const s: Scenario = {
    problems,
    attempts: div.attempts,
    declared: { [GEO]: 'domino', [PFC]: 'uso' },
    // na terça, você pausou o problema de Geometria depois de 40 min
    inProgress: { [GEOMETRY]: { pauses: [at(TUESDAY)] } },
    today: FRIDAY,
  }
  const request: Partial<SessionRequest> = {
    focus: [PFC],
    minutesSpent: { [GEOMETRY]: 40 },
    maintenance: { due: [{ skillId: DIV, band: 'solido' }] },
    // por escolha sua: Embasamento de Funções
    un: [{ id: 'un:embasamento-funcoes', skillId: 'alg.funcoes', reason: 'escolha', minutes: 50 }],
  }

  it('quarta é véspera: o dia fica bloqueado e a sessão vai para a sexta (planejador atual)', () => {
    const challenge = (id: string) => ({ id, title: id, kind: 'desafio' as const, practiceLevel: 3 as const })
    const plan = generateWeeklyPlan({
      today: '2026-10-21',
      queue: [{ skillId: 'd', skillName: 'D', step: 'desafiar', activities: ['ob:1', 'ob:2', 'ob:3', 'ob:4'].map(challenge), reason: '', olympic: '', unlocks: [], requires: [] }],
      activities: [],
      progress: {},
      reviews: [],
      unavailable: [],
      postponed: {},
      exams: [{ id: 'pt', subject: 'Português', date: '2026-10-22', difficulty: 'normal', done: false }],
      preferences: { preferredWeekdays: [3, 6], optionalSessions: 0 },
    })
    expect(plan.blockedDays).toEqual([
      { date: '2026-10-21', kind: 'eve', subjects: ['Português'] },
      { date: '2026-10-22', kind: 'exam', subjects: ['Português'] },
    ])
    expect(plan.sessions.map((x) => x.date)).toEqual(['2026-10-23', '2026-10-24'])
  })

  it('a manutenção está vencida numa faixa conquistada há 30 dias', () => {
    const solido = evidenceOf(s).get(DIV)!.bands[1]
    expect(solido).toMatchObject({ state: 'conquistada', conqueredAt: at(23) })
  })

  it('sexta, tempo olímpico de 50 min: o problema em andamento, a manutenção, e o resto é curso por escolha', () => {
    const plan = session(s, request)
    expect(plan.items.map((i) => (i.kind === 'problema' ? [i.problemId, i.role, i.minutes] : [i.id, i.reason, i.minutes]))).toEqual([
      // 1. continua o problema de Geometria: cerca de 20 min restantes
      [GEOMETRY, 'andamento', 20],
      // 2. manutenção de Divisibilidade: um problema novo de Sólido, cerca de 20 min
      [MAINTENANCE, 'manutencao', 20],
      // o resto da sessão é curso (Embasamento de Funções, por escolha)
      ['un:embasamento-funcoes', 'escolha', 50],
    ])
    expect(problemsOf(plan)[0]).toMatchObject({ skillId: GEO, band: 'forte' })
    expect(problemsOf(plan)[1]).toMatchObject({ skillId: DIV, band: 'solido' })
    expect([plan.problemMinutes, plan.unMinutes, plan.plannedMinutes]).toEqual([40, 50, 90])
    expect(plan.gaps).toEqual([])
  })

  it('sem a escolha pelo curso, o resto da sessão seria de problemas', () => {
    const plan = session(s, { ...request, un: [] })
    expect(idsOf(plan)).toEqual([GEOMETRY, MAINTENANCE, 'ex3-pfc-solido'])
    expect(plan.unMinutes).toBe(0)
  })

  it('resultado: a estratégia da Geometria conta, e a manutenção "sozinho" mantém a faixa', () => {
    const attempts = [...div.attempts, attempt(GEOMETRY, 'caminho', FRIDAY, { missing: 'conta' }), attempt(MAINTENANCE, 'sozinho', FRIDAY)]
    const after: Scenario = { ...s, attempts, inProgress: {} }
    const evidence = evidenceOf(after)
    // Geometria: "achei o caminho, não concluí" (conta). A estratégia conta, a resolução não
    expect(evidence.get(GEO)!.bands[2]).toMatchObject({ band: 'forte', solved: 0, recent: { good: 1, total: 1 } })
    // Manutenção: um sucesso na faixa. O intervalo seguinte (30 → 60 dias) é de D6, no PR-P5
    expect(evidence.get(DIV)!.bands[1]).toMatchObject({ state: 'conquistada', solved: 4 })
    expect(evidence.get(DIV)!.bands[1].revalidate).toBeUndefined()
    // e nenhum dos dois volta como inédito
    expect(idsOf(session(after, { focus: [PFC, DIV, GEO], un: [] }))).toEqual(['ex3-pfc-solido'])
  })
})

// ── O banco de verdade ────────────────────────────────────────────────────

describe('com o banco atual', () => {
  beforeAll(async () => {
    await loadBank()
  })

  const bankState = (declared: Record<string, DeclaredLevel>, attempts: Attempt[] = []): SelectorState => {
    const problems = getBankSnapshot().classifications
    return stateOf({ problems, declared, attempts })
  }

  it('o banco carrega com as classificações v2', () => {
    expect(getBankSnapshot().issues).toEqual([])
    // 229 problemas até o lote B4c
    expect(getBankSnapshot().classifications.length).toBeGreaterThanOrEqual(229)
  })

  it('PFC "Sei usar": a sessão começa com dois problemas de Sólido com PFC como principal, de tipos diferentes', () => {
    const plan = planSession({ ...bankState({ [PFC]: 'uso' }), focus: [PFC] })
    const byId = new Map(getBankSnapshot().classifications.map((p) => [p.id, p]))
    const [first, second] = problemsOf(plan).map((p) => byId.get(p.problemId)!)
    for (const p of [first, second]) expect(p).toMatchObject({ mainSkill: PFC, band: 'solido' })
    expect(first.type).not.toBe(second.type)
    expect(plan.unMinutes).toBe(0)
  })

  it('todo problema escolhido é inédito, tem link https conferido e está na faixa de trabalho da habilidade', () => {
    const state = bankState(Object.fromEntries(ALL_SKILLS.map((id) => [id, 'uso' as const])))
    for (const skillId of ALL_SKILLS) {
      const { choice, gaps } = chooseProblem(state, skillId)
      if (!choice) {
        expect(gaps.length, skillId).toBeGreaterThan(0)
        continue
      }
      expect(choice.problem).toMatchObject({ mainSkill: skillId, band: 'solido' })
      expect(choice.problem.links.statement).toMatch(/^https:\/\//)
      expect(unmetRequirements(state, choice.problem)).toEqual([])
    }
  })

  it('pré-requisito do banco: o Sólido de Combinações que pede Equações em nível de aplicação', () => {
    const q16 = getBankSnapshot().classifications.find((p) => p.id === 'p-16')!
    expect(q16.requires).toMatchObject([{ skill: EQ, as: 'aplicacao' }])
    const without = bankState({ [COMB]: 'uso' })
    expect(unmetRequirements(without, q16)).toEqual([{ skill: EQ, as: 'aplicacao' }])
    expect(unmetRequirements(bankState({ [COMB]: 'uso', [EQ]: 'uso' }), q16)).toEqual([])
  })

  it('Combinações em Forte: oferece outro inédito e só indica falta depois de todos os candidatos tentados', () => {
    const declared = { [COMB]: 'domino' as const, [EQ]: 'uso' as const }
    const forte = getBankSnapshot().classifications.filter((p) => p.mainSkill === COMB && p.band === 'forte').map((p) => p.id).sort()
    expect(forte).toEqual([
      'p-49',
      'p-25',
      'p-31',
      'p-30',
      'p-29',
      'p-15',
      'exemplo-2009-q13',
    ])
    const tried: string[] = []
    const attempts = () => tried.map((id, i) => attempt(id, 'ideia', i + 1))
    for (let i = 0; i < forte.length; i++) {
      const { choice, gaps } = chooseProblem(bankState(declared, attempts()), COMB)
      const id = choice?.problem.id
      expect(forte, `escolha ${i + 1}: ${id}`).toContain(id)
      expect(tried, `escolha ${i + 1}: ${id}`).not.toContain(id)
      expect(gaps).toEqual([])
      tried.push(id!)
    }
    const exhausted = chooseProblem(bankState(declared, attempts()), COMB)
    expect(exhausted.choice).toBeUndefined()
    expect(exhausted.gaps).toMatchObject([{ skillId: COMB, band: 'forte', kind: 'tudo-resolvido' }])
  })
})
