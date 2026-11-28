import { getBankSnapshot, loadBank } from '../state/bank'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import bankFile from '../data/olympicBank.json'
import { buildCatalog } from '../state/catalog'
import { olympicOf } from '../state/olympic'
import { buildSkillsView } from '../state/skills'
import { initialState, reducer, type Action, type AtlasState } from '../state/store'
import {
  ATTEMPT_LABEL,
  ATTEMPT_OPTIONS,
  attemptLabel,
  attemptMeaning,
  challengeGap,
  challengesFor,
  legacyChallengeResult,
  nextChallenge,
  nextHelp,
  helpAfterMissingIdea,
  helpSteps,
  parseOlympicBank,
  problemLabel,
  validateAttempt,
  validateInProgress,
  validateProblem,
  validateProblemV2,
  type Attempt,
  type AttemptResult,
  type OlympicProblem,
  type OlympicProblemV2,
} from './olympic'
import { SKILLS } from './skills'

beforeAll(() => loadBank())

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

// Metadados FICTÍCIOS: exercitam o schema, não classificam um problema real.
const problemV2 = (): OlympicProblemV2 => ({
  id: 'teste-schema-v2',
  source: { contest: 'Teste', kind: 'olimpiada', year: 2020, level: 'Teste', phase: 'Teste', number: '1' },
  links: { statement: 'https://example.org/prova.pdf', solution: 'https://example.org/solucao.pdf', solutionKind: 'oficial' },
  format: 'discursiva',
  type: 'contagem-com-restricao',
  mainSkill: 'cnt.pfc',
  alsoSkills: ['log.raciocinio'],
  requires: [{ skill: 'fun.fracoes', as: 'aplicacao', why: 'Justificativa fictícia do pré-requisito.' }],
  solutionTechniques: ['paridade', 'graus-de-liberdade'],
  band: 'forte',
  withinBand: 'media',
  comparedTo: ['teste-ancora'],
  confidence: 'media',
  minutes: 40,
  hints: ['Observação fictícia usada somente neste teste.'],
  review: { status: 'ia-dupla', from: 'solucao-oficial', at: '2026-10-20' },
  sameAs: [],
  verifiedAt: '2026-10-20',
  origin: 'atlas',
})

describe('schema v2: referência e classificação explícitas, sem inferência', () => {
  it('recusa entradas que não são objetos', () => {
    for (const raw of [null, [], false, 'referência']) expect(validateProblemV2(raw, 'atlas', known)).toMatch(/formato inválido/)
  })

  it('preserva todos os metadados de C1, sem alterar a entrada', () => {
    const raw = problemV2()
    const before = structuredClone(raw)
    expect(validateProblemV2(raw, 'atlas', known)).toEqual(before)
    expect(raw).toEqual(before)
  })

  it('aceita resposta ausente e preserva o texto com até 60 caracteres', () => {
    const raw = problemV2()
    expect(validateProblemV2(raw, 'atlas', known)).not.toHaveProperty('answer')
    for (const answer of ['50° ou 40°', 'x'.repeat(60)]) {
      expect(validateProblemV2({ ...raw, answer }, 'atlas', known)).toEqual({ ...raw, answer })
    }
  })

  it.each([null, 42, [], {}, '', ' ', ' 42', '42 ', 'x'.repeat(61)])('recusa resposta inválida: %j', (answer) => {
    expect(validateProblemV2({ ...problemV2(), answer }, 'atlas', known)).toMatch(/answer/)
  })

  it('aceita uma letra de A a E em múltipla escolha', () => {
    const raw = { ...problemV2(), format: 'multipla-escolha' }
    for (const answer of ['A', 'e']) {
      expect(validateProblemV2({ ...raw, answer }, 'atlas', known)).toEqual({ ...raw, answer })
    }
    for (const answer of ['F', 'AB', '42']) {
      expect(validateProblemV2({ ...raw, answer }, 'atlas', known)).toMatch(/answer/)
    }
  })

  it('preserva o enunciado, as alternativas, as figuras e a solução local', () => {
    const raw: OlympicProblemV2 = {
      ...problemV2(),
      format: 'multipla-escolha',
      links: { statement: 'https://example.org/prova.pdf', solutionKind: 'oficial' },
      content: {
        statement: 'Observe o gráfico de $y=x^2$.\n\n[[fig:1]]',
        choices: ['$x$', '$y$', '$z$', 'Zero', 'Um'],
        figures: [{ src: '/figuras/exemplo/teste.png', alt: 'Gráfico de uma parábola.' }],
        solution: 'Ao substituir $x=0$, obtemos $y=0$.',
        credit: 'Fonte de teste',
      },
    }
    expect(validateProblemV2(raw, 'atlas', known)).toEqual(raw)
    expect(validateProblemV2({ ...raw, format: 'discursiva' }, 'atlas', known)).toMatch(/content.choices/)
    expect(validateProblemV2({ ...raw, content: { ...raw.content, choices: ['Zero'] } }, 'atlas', known)).toMatch(/content.choices/)
    expect(validateProblemV2({ ...raw, content: { ...raw.content, figures: undefined } }, 'atlas', known)).toMatch(/figura inexistente/)
    expect(validateProblemV2({ ...raw, content: { ...raw.content, figures: [{ src: '//example.org/teste.png', alt: 'Parábola.' }] } }, 'atlas', known)).toMatch(/content.figures/)
  })

  it('content sem solução em texto: a solução continua sendo o link oficial, que então é obrigatório', () => {
    const raw: OlympicProblemV2 = {
      ...problemV2(),
      content: { statement: 'Quanto vale $1+1$?', credit: 'Fonte de teste' },
    }
    expect(validateProblemV2(raw, 'atlas', known)).toEqual(raw)
    expect(validateProblemV2({ ...raw, content: { ...raw.content, solution: ' com espaços ' } }, 'atlas', known)).toMatch(/content.solution/)
    const { solution: _link, ...links } = raw.links
    expect(validateProblemV2({ ...raw, links }, 'atlas', known)).toMatch(/links.solution/)
  })

  it('preserva o aviso de curadoria na validação e na revalidação', () => {
    const raw = { ...problemV2(), warning: 'A solução oficial contém erro no item (b). A errata não corrige.' }
    const result = validateProblemV2(raw, 'atlas', known)
    expect(result).toEqual(raw)
    expect(validateProblemV2(result, 'atlas', known)).toEqual(raw)
    expect(validateProblem({ ...problem('aviso'), warning: raw.warning }, 'pessoal', known)).toMatch(/schema v2/)
  })

  it.each([null, 1, [], {}, '', ' ', ' Aviso', 'Aviso '])('recusa aviso inválido: %j', (warning) => {
    expect(validateProblemV2({ ...problemV2(), warning }, 'atlas', known)).toMatch(/warning/)
  })

  it.each(['teoria', 'aplicacao', 'fluencia'] as const)('aceita o nível de pré-requisito %s', (as) => {
    const raw = problemV2()
    raw.requires[0].as = as
    expect(validateProblemV2(raw, 'atlas', known)).toMatchObject({ requires: [{ as }] })
  })

  it.each(['aquecimento', 'solido', 'forte', 'profundo', 'extremo'] as const)('aceita a faixa %s sem derivá-la da prova', (band) => {
    expect(validateProblemV2({ ...problemV2(), band }, 'atlas', known)).toMatchObject({ band })
  })

  it('permite até duas dicas e também um problema sem dicas', () => {
    const raw = problemV2()
    delete raw.hints
    expect(validateProblemV2(raw, 'atlas', known)).toEqual(raw)
    raw.hints = ['Primeira observação fictícia.', 'Segunda observação fictícia.']
    expect(validateProblemV2(raw, 'atlas', known)).toEqual(raw)
  })

  it('aceita gabarito sem dicas e recusa revisão quando não há solução vinculada', () => {
    const raw = problemV2()
    delete raw.hints
    raw.links.solutionKind = 'gabarito'
    raw.review.from = 'gabarito'
    expect(validateProblemV2(raw, 'atlas', known)).toEqual(raw)
    raw.links.solutionKind = 'nenhuma'
    delete raw.links.solution
    expect(validateProblemV2(raw, 'atlas', known)).toMatch(/review.from/)
  })

  it('aceita revisão por gabarito quando o link contém a solução oficial', () => {
    const raw = problemV2()
    delete raw.hints
    raw.review.from = 'gabarito'
    expect(validateProblemV2(raw, 'atlas', known)).toEqual(raw)
  })

  it('aceita dica no limite de 160 caracteres', () => {
    const raw = problemV2()
    raw.hints = ['a'.repeat(160)]
    expect(validateProblemV2(raw, 'atlas', known)).toEqual(raw)
  })

  it('aceita uma passada com confiança baixa e sem dicas', () => {
    const raw = problemV2()
    delete raw.hints
    raw.review.status = 'ia'
    raw.confidence = 'baixa'
    expect(validateProblemV2(raw, 'atlas', known)).toEqual(raw)
  })

  it('aceita registros v2 pessoais e datas ISO completas, sem trocar sua origem', () => {
    const raw = problemV2()
    raw.origin = 'pessoal'
    raw.review.at = '2026-10-20T10:00:00-03:00'
    raw.verifiedAt = '2026-10-20T13:00:00.000Z'
    expect(validateProblemV2(raw, 'pessoal', known)).toEqual(raw)
  })

  it.each(['alsoSkills', 'solutionTechniques', 'comparedTo', 'sameAs', 'hints'])('recusa lacunas na lista %s', (field) => {
    expect(validateProblemV2({ ...problemV2(), [field]: Array(1) }, 'atlas', known)).toMatch(new RegExp(field))
  })

  const refusals: [string, (raw: Record<string, any>) => void, RegExp][] = [
    ['id vazio', p => { p.id = '' }, /id/],
    ['id com espaço interno', p => { p.id = 'exemplo 2007 q11' }, /id/],
    ['id com espaço nas pontas', p => { p.id = ' teste-schema-v2 ' }, /id/],
    ['id com quebra de linha final', p => { p.id = 'teste-schema-v2\n' }, /id/],
    ['id fora do padrão estável', p => { p.id = 'Teste_schema--v2' }, /id/],
    ['origem divergente', p => { p.origin = 'pessoal' }, /origin/],
    ['fonte ausente', p => { delete p.source }, /source/],
    ['competição ausente', p => { p.source.contest = '' }, /contest/],
    ['tipo de fonte desconhecido', p => { p.source.kind = 'inventado' }, /kind/],
    ['ano inválido', p => { p.source.year = 2020.5 }, /year/],
    ['questão ausente', p => { p.source.number = '' }, /number/],
    ['link inseguro', p => { p.links.statement = 'javascript:alert(1)' }, /statement.*https/],
    ['links ausentes', p => { delete p.links }, /links/],
    ['solução insegura', p => { p.links.solution = 'http://example.org/s.pdf' }, /solution.*https/],
    ['solução oficial sem link', p => { delete p.links.solution }, /solution/],
    ['link com tipo nenhuma', p => { p.links.solutionKind = 'nenhuma' }, /solution/],
    ['tipo de solução desconhecido', p => { p.links.solutionKind = 'blog' }, /solutionKind/],
    ['formato desconhecido', p => { p.format = 'inventado' }, /format/],
    ['tipo fora do vocabulário', p => { p.type = 'inventado' }, /type/],
    ['nome herdado do protótipo', p => { p.type = '__proto__' }, /type/],
    ['técnica fora do vocabulário', p => { p.solutionTechniques = ['inventada'] }, /solutionTechniques/],
    ['técnica com tipo errado', p => { p.solutionTechniques = ['paridade', 1] }, /solutionTechniques/],
    ['habilidade principal desconhecida', p => { p.mainSkill = 'inventada' }, /mainSkill/],
    ['auxiliar desconhecida', p => { p.alsoSkills = ['inventada'] }, /alsoSkills/],
    ['auxiliares com tipo errado', p => { p.alsoSkills = 'log.raciocinio' }, /alsoSkills/],
    ['auxiliar repetida', p => { p.alsoSkills.push(p.alsoSkills[0]) }, /alsoSkills/],
    ['principal também auxiliar', p => { p.alsoSkills = [p.mainSkill] }, /alsoSkills/],
    ['pré-requisito desconhecido', p => { p.requires[0].skill = 'inventada' }, /requires.*skill/],
    ['nível de pré-requisito inválido', p => { p.requires[0].as = 'domino' }, /requires.*as/],
    ['pré-requisito sem motivo', p => { p.requires[0].why = '' }, /requires.*why/],
    ['pré-requisito legado no v2', p => { p.requires = ['fun.fracoes'] }, /requires/],
    ['pré-requisito repetido', p => { p.requires.push(p.requires[0]) }, /requires/],
    ['principal também pré-requisito', p => { p.requires[0].skill = p.mainSkill }, /requires.*skill/],
    ['auxiliar também pré-requisito', p => { p.requires[0].skill = p.alsoSkills[0] }, /requires.*skill/],
    ['faixa inválida', p => { p.band = 5 }, /band/],
    ['ordenação inválida', p => { p.withinBand = 'facil' }, /withinBand/],
    ['confiança inválida', p => { p.confidence = 'certeza' }, /confidence/],
    ['tempo zero', p => { p.minutes = 0 }, /minutes/],
    ['tempo infinito', p => { p.minutes = Infinity }, /minutes/],
    ['âncoras ausentes', p => { delete p.comparedTo }, /comparedTo/],
    ['nenhuma âncora', p => { p.comparedTo = [] }, /comparedTo/],
    ['lista de âncoras inválida', p => { p.comparedTo = ['teste-ancora', null] }, /comparedTo/],
    ['id de âncora com espaço interno', p => { p.comparedTo = ['teste ancora'] }, /comparedTo/],
    ['comparação consigo mesmo', p => { p.comparedTo = [p.id] }, /comparedTo/],
    ['duplicata de si próprio', p => { p.sameAs = [p.id] }, /sameAs/],
    ['duplicatas com tipo errado', p => { p.sameAs = ['outro-id', 1] }, /sameAs/],
    ['id de duplicata fora do padrão', p => { p.sameAs = ['Outro_id'] }, /sameAs/],
    ['três dicas', p => { p.hints = ['Um', 'Dois', 'Três'] }, /hints/],
    ['dica vazia', p => { p.hints = [' '] }, /hints/],
    ['dicas repetidas', p => { p.hints = ['Observação fictícia.', 'Observação fictícia.'] }, /hints/],
    ['dica com 161 caracteres', p => { p.hints = ['a'.repeat(161)] }, /hints/],
    ['dica com 5000 caracteres', p => { p.hints = ['a'.repeat(5000)] }, /hints/],
    ['dica sem dupla passada', p => { p.review.status = 'ia'; p.confidence = 'baixa' }, /hints/],
    ['dica de gabarito', p => { p.review.from = 'gabarito' }, /hints/],
    ['revisão ausente', p => { delete p.review }, /review/],
    ['revisão desconhecida', p => { p.review.status = 'aprovada' }, /review.status/],
    ['fonte de revisão desconhecida', p => { p.review.from = 'intuicao' }, /review.from/],
    ['revisão oficial sem solução', p => { delete p.hints; p.links.solutionKind = 'nenhuma'; delete p.links.solution }, /review.from.*oficial/],
    ['revisão oficial com gabarito', p => { delete p.hints; p.links.solutionKind = 'gabarito' }, /review.from.*oficial/],
    ['revisão por gabarito sem solução', p => { delete p.hints; p.links.solutionKind = 'nenhuma'; delete p.links.solution; p.review.from = 'gabarito' }, /review.from.*gabarito/],
    ['solução atlas sem content.solution', p => { delete p.hints; p.links.solutionKind = 'atlas'; delete p.links.solution; p.review.from = 'solucao-atlas' }, /content\.solution/],
    ['solução atlas com links.solution', p => { delete p.hints; p.links.solutionKind = 'atlas'; p.content = { statement: 'Enunciado.', solution: 'Resolução.', credit: 'Crédito' }; p.review.from = 'solucao-atlas' }, /links\.solution/],
    ['solução atlas com review.from oficial', p => { delete p.hints; p.links.solutionKind = 'atlas'; delete p.links.solution; p.content = { statement: 'Enunciado.', solution: 'Resolução.', credit: 'Crédito' }; p.review.from = 'solucao-oficial' }, /review\.from.*oficial/],
    ['solução atlas com review.from gabarito', p => { delete p.hints; p.links.solutionKind = 'atlas'; delete p.links.solution; p.content = { statement: 'Enunciado.', solution: 'Resolução.', credit: 'Crédito' }; p.review.from = 'gabarito' }, /review\.from.*gabarito/],
    ['review.from solucao-atlas com solutionKind oficial', p => { delete p.hints; p.review.from = 'solucao-atlas' }, /review\.from.*atlas/],
    ['solução atlas com dicas (mesmo ia-dupla e confiança média)', p => { p.links.solutionKind = 'atlas'; delete p.links.solution; p.content = { statement: 'Enunciado.', solution: 'Resolução.', credit: 'Crédito' }; p.review.from = 'solucao-atlas'; p.hints = ['Dica proibida.'] }, /hints/],
    ['solução atlas com answerItems.disputed', p => { delete p.hints; p.links.solutionKind = 'atlas'; delete p.links.solution; p.content = { statement: 'Enunciado.', solution: 'Resolução.', credit: 'Crédito' }; p.review.from = 'solucao-atlas'; p.format = 'discursiva'; p.answer = '42'; p.answerItems = [{ label: 'a', accept: [{ type: 'number', value: '42' }], disputed: true }] }, /answerItems\.disputed/],
    ['revisão sem data', p => { p.review.at = '' }, /review.at/],
    ['uma passada com confiança alta', p => { delete p.hints; p.review.status = 'ia'; p.confidence = 'alta' }, /confidence/],
    ['dupla passada sem concordância', p => { delete p.hints; p.confidence = 'baixa' }, /confidence/],
    ['conferência sem data', p => { p.verifiedAt = '' }, /verifiedAt/],
    ['data impossível', p => { p.verifiedAt = '2026-02-30' }, /verifiedAt/],
    ['enunciado fora de content', p => { p.statement = 'Enunciado de teste.' }, /statement/],
    ['conteúdo dentro dos links', p => { p.links.answer = 'A' }, /links.*answer/],
    ['formato misturado com o legado', p => { p.skills = ['cnt.pfc'] }, /skills/],
  ]
  it.each(refusals)('recusa com motivo: %s', (_name, change, reason) => {
    const raw = structuredClone(problemV2())
    change(raw)
    const before = structuredClone(raw)
    expect(validateProblemV2(raw, 'atlas', known)).toMatch(reason)
    expect(raw).toEqual(before)
  })

  it('aceita solutionKind atlas com content.solution, sem links.solution, review.from solucao-atlas e sem dicas', () => {
    const raw = problemV2()
    delete raw.hints
    delete raw.links.solution
    raw.links.solutionKind = 'atlas'
    raw.content = { statement: 'Enunciado de teste.', solution: 'Resolução produzida pelo Atlas.', credit: 'Fonte: teste.' }
    raw.review = { status: 'ia', from: 'solucao-atlas', at: '2026-11-26' }
    raw.confidence = 'baixa'
    expect(validateProblemV2(raw, 'atlas', known)).toEqual(raw)
  })

  it.each(['contest', 'number', 'level', 'phase'] as const)('recusa espaços nas pontas de source.%s sem aparar a entrada', (field) => {
    const raw = problemV2()
    raw.source[field] = ' X '
    expect(validateProblemV2(raw, 'atlas', known)).toMatch(new RegExp(`source\\.${field}`))
    expect(raw.source[field]).toBe(' X ')
  })

  it('recusa espaços nas pontas do motivo, das dicas e dos links', () => {
    const raw = problemV2()
    raw.requires[0].why = '  a  '
    expect(validateProblemV2(raw, 'atlas', known)).toMatch(/requires.*why/)
    raw.requires[0].why = 'Motivo fictício.'
    raw.hints = [' Dica fictícia. ']
    expect(validateProblemV2(raw, 'atlas', known)).toMatch(/hints/)
    delete raw.hints
    raw.links.statement = ' https://example.org/prova.pdf '
    expect(validateProblemV2(raw, 'atlas', known)).toMatch(/links.statement/)
    raw.links.statement = raw.links.statement.trim()
    raw.links.solution = ' https://example.org/solucao.pdf '
    expect(validateProblemV2(raw, 'atlas', known)).toMatch(/links.solution/)
  })

  it('não converte v2 para o legado descartando metadados', () => {
    expect(validateProblem(problemV2(), 'atlas', known)).toMatch(/v2/)
    expect(validateProblem({ ...problem('legado'), band: 'forte' }, 'pessoal', known)).toMatch(/v2/)
  })
})

describe('compatibilidade do schema: dados e tentativas existentes', () => {
  it('os 45 mantêm os ids e metadados legados, sem faixa inventada', () => {
    const before = structuredClone(bankFile)
    const { problems, issues } = parseOlympicBank(bankFile, known)
    expect(issues).toEqual([])
    expect(problems).toHaveLength(45)
    expect(problems.map(p => p.id)).toEqual(bankFile.problems.map(p => p.id))
    for (const [i, p] of problems.entries()) {
      expect(p).toEqual({ ...bankFile.problems[i], origin: 'atlas', review: { status: 'a-reclassificar' } })
    }
    expect(bankFile).toEqual(before)
  })

  it('preserva problemas pessoais com técnicas livres e todas as tentativas dos dois bancos', () => {
    const personal = problem('pessoal-antigo', { techniques: ['técnica livre antiga'], requires: ['fun.fracoes'] })
    const ids = [...bankFile.problems.map(p => p.id), personal.id]
    const attempts = ids.flatMap((problemId, i) => (['sozinho', 'com-dica', 'nao-resolvi'] as const).map((result, j) => ({
      id: `tentativa-${i}-${j}`, problemId, at: '2026-10-20T10:00:00Z', result, minutes: 20, notes: 'Nota antiga',
    })))
    const state = { olympic: { problems: [personal], attempts } }
    const before = structuredClone(state)
    const view = olympicOf(state)
    expect(view.problems).toHaveLength(getBankSnapshot().problems.length + 1)
    for (const id of ids) expect(view.problems.filter(p => p.id === id), id).toHaveLength(1)
    expect(view.problems.find(p => p.id === personal.id)).toEqual({ ...personal, review: { status: 'a-reclassificar' } })
    expect(view.attempts).toEqual(attempts)
    expect(view.attempts.every(a => view.problems.some(p => p.id === a.problemId))).toBe(true)
    expect(state).toEqual(before)
  })

  it('cadastrar pelo validador e addProblem salva sem review; a leitura deriva o marcador sem regravar', () => {
    const raw = problem('pessoal-novo')
    const validated = validateProblem(raw, 'pessoal', known)
    expect(validated).toEqual(raw)
    if (typeof validated === 'string') throw new Error(validated)
    const state = run(initialState, { type: 'addProblem', problem: validated })
    expect(state.olympic!.problems[0]).not.toHaveProperty('review')
    const persisted = JSON.stringify(state)
    expect(JSON.parse(persisted).olympic.problems).toEqual([raw])
    expect(olympicOf(state).problems.find(p => p.id === raw.id)).toEqual({ ...raw, review: { status: 'a-reclassificar' } })
    expect(JSON.stringify(state)).toBe(persisted)
  })

  it('não troca em silêncio uma revisão já presente por a-reclassificar', () => {
    const raw = { ...problem('pessoal-com-review'), review: { status: 'ia', from: 'gabarito', at: '2026-10-20' } }
    const before = structuredClone(raw)
    expect(validateProblem(raw, 'pessoal', known)).toBe(`${raw.id}: review incompatível com o legado: use validateProblemV2 para preservar os metadados v2`)
    expect(validateProblem({ ...raw, id: '' }, 'pessoal', known)).toBe('falta o id')
    expect(raw).toEqual(before)
  })

  it('tolera um marcador antigo na leitura sem devolvê-lo no objeto para salvar', () => {
    const raw = problem('pessoal-com-marcador', { review: { status: 'a-reclassificar' } })
    const { review: _review, ...unmarked } = raw
    expect(validateProblem(raw, 'pessoal', known)).toEqual(unmarked)
    expect(olympicOf({ olympic: { problems: [raw], attempts: [] } }).problems.find(p => p.id === raw.id)).toEqual(raw)
    expect(raw.review).toEqual({ status: 'a-reclassificar' })
  })

  it('desfazer com um problema da leitura preserva tentativas sem salvar o marcador', () => {
    const personal = problem('pessoal-desfeito')
    const attempt = { id: 'tentativa-desfeita', problemId: personal.id, at: '2026-10-20T10:00:00Z', result: 'sozinho' as const, notes: 'Nota antiga', minutes: 20 }
    const saved = run(initialState, { type: 'addProblem', problem: personal }, { type: 'recordAttempt', attempt })
    const read = olympicOf(saved).problems.find(p => p.id === personal.id)!
    expect(read.review).toEqual({ status: 'a-reclassificar' })
    const removed = run(saved, { type: 'removeProblem', problemId: personal.id })
    const restored = run(removed, { type: 'addProblem', problem: read, attempts: [attempt] })
    expect(restored.olympic).toEqual({ problems: [personal], attempts: [attempt] })
    expect(read.review).toEqual({ status: 'a-reclassificar' })
  })
})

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

  it('na mesma faixa, a Olimpíada Exemplo continua na frente da Olimpíada Modelo (ordem das fontes do plano); o id só desempata dentro da fonte', () => {
    const ready = stages({ 'cnt.pfc': 'desafiar' })
    const from = (competition: string) => ({ source: { competition, year: 2020, number: '1' }, difficulty: 2 as const })
    const problems = [problem('p-8', from('Olimpíada Modelo')), problem('p-2', from('Olimpíada Exemplo')), problem('p-11', from('Olimpíada Exemplo'))]
    expect(challengesFor('cnt.pfc', problems, [], ready).map(v => v.problem.id)).toEqual(['p-11', 'p-2', 'p-8'])
    // a faixa vem antes da fonte: um problema mais fácil da Olimpíada Modelo continua na frente
    const easier = [...problems, problem('p-19', { ...from('Olimpíada Modelo'), difficulty: 1 })]
    expect(nextChallenge(challengesFor('cnt.pfc', easier, [], ready))?.problem.id).toBe('p-19')
    // fonte fora da lista (problema pessoal, por exemplo) empata com a primeira: vale o id, como antes
    const personal = [...problems, problem('a-pessoal', from('Olimpíada Teste'))]
    expect(challengesFor('cnt.pfc', personal, [], ready).map(v => v.problem.id)).toEqual(['a-pessoal', 'p-11', 'p-2', 'p-8'])
  })
})

describe('tentativas viram domínio demonstrado (sem as regras antigas: PR-P2, plano D3 e D6)', () => {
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
  const seal = (state: AtlasState) => buildSkillsView(state, catalog).evidence.get('cnt.pfc')!.legacyMastered

  it('dois resolvidos sozinho não encerram os desafios; o que a regra antiga deu vira selo', () => {
    const state = run(base(), attempt('1', 'a', 'sozinho', 22), attempt('2', 'b', 'sozinho', 23))
    expect(stage(state)).toMatchObject({ stage: 'desafiar', challenges: { sozinho: 2, comDica: 0, naoResolvi: 0 } })
    expect(stage(state).reasons.at(-1)).toMatch(/resolvido sozinho/)
    // estas tentativas são de outubro, quando a regra antiga valia: "dominada (regra antiga)"
    expect(seal(state)).toEqual({ at: at(23) })
  })

  it('o mesmo problema resolvido duas vezes (ou clique repetido) conta uma vez só', () => {
    const state = run(base(), attempt('1', 'a', 'sozinho', 22), attempt('2', 'a', 'sozinho', 23))
    expect(stage(state)).toMatchObject({ stage: 'desafiar', challenges: { sozinho: 2 } })
    expect(seal(state)).toBeUndefined()
    expect(seal(run(state, attempt('3', 'b', 'sozinho', 24)))).toEqual({ at: at(24) })
  })

  it('falhar em desafios, quantas vezes for, não devolve ao Embasamento', () => {
    const inChallenges = run(base(), attempt('1', 'a', 'sozinho', 22))
    expect(stage(inChallenges).stage).toBe('desafiar')
    const stuck = run(inChallenges, attempt('2', 'b', 'nao-resolvi', 23), attempt('3', 'b', 'nao-resolvi', 24), attempt('4', 'a', 'nao-resolvi', 25))
    expect(stage(stuck)).toMatchObject({ stage: 'desafiar', challenges: { sozinho: 1, naoResolvi: 3 } })
    // e sem ter resolvido nenhum, as falhas não tiram a habilidade de onde a declaração a pôs
    const never = run(base(), attempt('1', 'a', 'nao-resolvi', 22), attempt('2', 'b', 'nao-resolvi', 23))
    expect(stage(never).stage).toBe(stage(base()).stage)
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
    expect(seal(before)).toBeDefined()
    expect(seal(removed)).toBeUndefined()
    const undone = run(removed, { type: 'addProblem', problem: problem('a'), attempts: lost })
    expect(undone.olympic!.attempts.map((a) => a.id)).toEqual(['1', '2', '3'])
    expect(stage(undone).stage).toBe('desafiar')
    expect(seal(undone)).toEqual(seal(before))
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

describe('novo registro da tentativa (PR-P1, plano D2 e D9)', () => {
  const at = (day: number, hour = 10) => `2026-10-${day}T${String(hour).padStart(2, '0')}:00:00.000Z`
  const withProblem = () => run(initialState, { type: 'addProblem', problem: problem('p', { solutionUrl: 'https://example.org/p-sol.pdf' }) })
  const record = (id: string, result: AttemptResult, day = 22): Action => ({ type: 'recordAttempt', attempt: { id, problemId: 'p', at: at(day), result } })
  const saved = (state: AtlasState, id: string) => state.olympic!.attempts.find((a) => a.id === id)!

  it('as cinco opções de D2, na ordem da tela; o "não resolvi" antigo não é mais opção', () => {
    expect(ATTEMPT_OPTIONS).toEqual(['sozinho', 'caminho', 'ideia', 'com-dica', 'nao-comecei'])
    expect(ATTEMPT_OPTIONS.map((r) => ATTEMPT_LABEL[r])).toEqual([
      'Resolvi sozinho',
      'Achei o caminho, mas não concluí',
      'Tive uma ideia, mas não fechou',
      'Resolvi com dica',
      'Não soube começar',
    ])
    expect(ATTEMPT_OPTIONS).not.toContain('nao-resolvi')
  })

  it('cada opção grava o certo em 1 toque, sem nenhuma pergunta respondida', () => {
    const meanings: Record<string, string> = { sozinho: 'independente', caminho: 'estrategia', ideia: 'apoio', 'com-dica': 'apoio', 'nao-comecei': 'sem-evidencia' }
    for (const result of ATTEMPT_OPTIONS) {
      const state = run(withProblem(), record('t', result))
      // só o 1º toque: a tentativa está completa e válida, sem "o que faltou" nem técnicas
      expect(saved(state, 't')).toEqual({ id: 't', problemId: 'p', at: at(22), result })
      expect(validateAttempt(saved(state, 't'))).toEqual(saved(state, 't'))
      expect(attemptMeaning(saved(state, 't'))).toBe(meanings[result])
      expect(olympicOf(state).attempts).toEqual([saved(state, 't')])
    }
  })

  it('tentativas antigas são lidas com o novo sentido, sem regravar nada', () => {
    const old = [
      { id: '1', problemId: 'p', at: at(20), result: 'sozinho' as const },
      { id: '2', problemId: 'p', at: at(21), result: 'com-dica' as const, minutes: 30 },
      { id: '3', problemId: 'p', at: at(22), result: 'nao-resolvi' as const },
    ]
    const state: AtlasState = { ...initialState, olympic: { problems: [problem('p')], attempts: old } }
    const frozen = JSON.stringify(state)
    const view = olympicOf(state)
    expect(view.attempts).toEqual(old)
    expect(view.attempts.map(attemptMeaning)).toEqual(['independente', 'apoio', 'sem-evidencia'])
    expect(view.attempts.map(attemptLabel)).toEqual(['Resolvi sozinho', 'Resolvi com dica', 'Não resolvi (registro antigo)'])
    expect(old.map((a) => validateAttempt(a))).toEqual(old)
    expect(JSON.stringify(state)).toBe(frozen)
    // e uma ação qualquer não mexe nas tentativas antigas
    expect(run(state, record('4', 'caminho', 23)).olympic!.attempts.slice(0, 3)).toEqual(old)
  })

  it('"Pedir dica": dica 1, dica 2 e depois a solução; sem dica confiável, direto à solução', () => {
    const noHints = problem('a', { solutionUrl: 'https://example.org/a.pdf' })
    const twoHints = { ...noHints, hints: ['Use uma técnica.', 'Observe algo.'] }
    expect(helpSteps(noHints)).toEqual(['solucao'])
    expect(helpSteps(twoHints)).toEqual(['dica-1', 'dica-2', 'solucao'])
    expect(helpSteps({ ...twoHints, hints: ['Só uma.'] })).toEqual(['dica-1', 'solucao'])
    expect(helpSteps(problem('b'))).toEqual([])
    expect([undefined, 'dica-1', 'dica-2', 'solucao'].map((seen) => nextHelp(twoHints, seen as never))).toEqual(['dica-1', 'dica-2', 'solucao', undefined])
    expect(nextHelp(noHints, undefined)).toBe('solucao')
    // "faltou a ideia" (H, marco 2, item 7): dica 1, depois dica 2, depois a solução
    const stuck = { result: 'nao-comecei', missing: 'ideia' } as const
    expect(helpAfterMissingIdea(twoHints, stuck)).toBe('dica-1')
    expect(helpAfterMissingIdea(twoHints, stuck, { help: 'dica-1' })).toBe('dica-2')
    expect(helpAfterMissingIdea(twoHints, stuck, { help: 'dica-2' })).toBe('solucao')
    expect(helpAfterMissingIdea(twoHints, stuck, { help: 'solucao' })).toBeUndefined()
    // a ajuda já usada na própria tentativa conta: não se oferece de novo
    expect(helpAfterMissingIdea(twoHints, { result: 'ideia', missing: 'ideia', help: 'dica-1' })).toBe('dica-2')
    // sem dica confiável, vai direto à solução
    expect(helpAfterMissingIdea(noHints, stuck)).toBe('solucao')
    expect(helpAfterMissingIdea({ ...noHints, solutionUrl: undefined }, stuck)).toBeUndefined()
    // só para quem não resolveu e marcou a ideia: o resto não muda nada (D9)
    for (const missing of ['teoria', 'conta', 'tempo', undefined] as const) expect(helpAfterMissingIdea(twoHints, { result: 'nao-comecei', missing })).toBeUndefined()
    for (const result of ['caminho', 'com-dica'] as const) expect(helpAfterMissingIdea(twoHints, { result, missing: 'ideia' })).toBeUndefined()
  })

  it('a ajuda pedida é registrada na tentativa, a maior delas, e encerra o andamento', () => {
    const state = run(
      withProblem(),
      { type: 'useHelp', problemId: 'p', help: 'dica-2' },
      { type: 'useHelp', problemId: 'p', help: 'dica-1' },
      record('t', 'com-dica'),
    )
    expect(saved(state, 't')).toMatchObject({ result: 'com-dica', help: 'dica-2' })
    expect(attemptLabel(saved(state, 't'))).toBe('Resolvi com dica (dica 2)')
    expect(state.olympic).not.toHaveProperty('inProgress')
  })

  it('depois de qualquer ajuda, "sozinho" vira "com dica" e "achei o caminho" conta como apoio', () => {
    const sozinho = run(withProblem(), { type: 'useHelp', problemId: 'p', help: 'dica-1' }, record('t', 'sozinho'))
    expect(saved(sozinho, 't')).toMatchObject({ result: 'com-dica', help: 'dica-1' })
    expect(attemptMeaning(saved(sozinho, 't'))).toBe('apoio')
    const caminho = run(withProblem(), { type: 'useHelp', problemId: 'p', help: 'solucao' }, record('t', 'caminho'))
    expect(saved(caminho, 't')).toMatchObject({ result: 'caminho', help: 'solucao' })
    expect(attemptMeaning(saved(caminho, 't'))).toBe('apoio')
    // a leitura protege também contra dado gravado fora das regras
    const raw = { ...initialState, olympic: { problems: [problem('p')], attempts: [{ id: 'x', problemId: 'p', at: at(22), result: 'sozinho', help: 'dica-1' } as Attempt] } }
    expect(olympicOf(raw).attempts[0]).toMatchObject({ result: 'com-dica', help: 'dica-1' })
  })

  it('"Pausar" não é tentativa: o problema fica em andamento, com as pausas, até o resultado final', () => {
    let state = run(withProblem(), { type: 'pauseProblem', problemId: 'p' })
    expect(state.olympic!.attempts).toEqual([])
    expect(state.olympic!.inProgress).toEqual({ p: { pauses: ['2026-10-21T10:00:00.000Z'] } })
    vi.setSystemTime(new Date('2026-10-23T10:00:00Z'))
    state = run(state, { type: 'useHelp', problemId: 'p', help: 'dica-1' }, { type: 'pauseProblem', problemId: 'p' })
    expect(olympicOf(state).inProgress.p).toEqual({ pauses: ['2026-10-21T10:00:00.000Z', '2026-10-23T10:00:00.000Z'], help: 'dica-1' })
    // pausar não muda nada na habilidade (nenhuma evidência)
    expect(buildSkillsView(state, catalog).status.get('cnt.pfc')).toEqual(buildSkillsView(withProblem(), catalog).status.get('cnt.pfc'))
    const done = run(state, record('t', 'ideia', 24))
    expect(saved(done, 't')).toMatchObject({ result: 'ideia', help: 'dica-1' })
    expect(done.olympic).not.toHaveProperty('inProgress')
  })

  it('desfazer: tira só a pausa desfeita; o registro volta e devolve o andamento', () => {
    const paused = run(withProblem(), { type: 'pauseProblem', problemId: 'p' })
    const first = paused.olympic!.inProgress!.p.pauses[0]
    vi.setSystemTime(new Date('2026-10-22T10:00:00Z'))
    const twice = run(paused, { type: 'pauseProblem', problemId: 'p' })
    expect(run(twice, { type: 'undoPause', problemId: 'p', pausedAt: '2026-10-22T10:00:00.000Z' })).toEqual(paused)
    expect(run(paused, { type: 'undoPause', problemId: 'p', pausedAt: first })).toEqual(withProblem())
    // pausa já desfeita, ou andamento encerrado por um resultado final: nada a desfazer
    expect(run(paused, { type: 'undoPause', problemId: 'p', pausedAt: 'outra' })).toBe(paused)
    const closed = run(paused, record('f', 'ideia'))
    expect(run(closed, { type: 'undoPause', problemId: 'p', pausedAt: first })).toBe(closed)
    const recorded = run(paused, record('t', 'caminho'))
    expect(run(recorded, { type: 'removeAttempt', attemptId: 't', inProgress: paused.olympic!.inProgress!.p })).toEqual(paused)
    // um andamento novo (outro toque depois do registro) não é sobrescrito
    const again = run(recorded, { type: 'useHelp', problemId: 'p', help: 'dica-1' })
    expect(run(again, { type: 'removeAttempt', attemptId: 't', inProgress: paused.olympic!.inProgress!.p }).olympic!.inProgress).toEqual({ p: { pauses: [], help: 'dica-1' } })
  })

  it('revisão do PR #23: desfazer a pausa não apaga a ajuda vista depois dela', () => {
    const paused = run(withProblem(), { type: 'pauseProblem', problemId: 'p' })
    const pausedAt = paused.olympic!.inProgress!.p.pauses[0]
    const sawSolution = run(paused, { type: 'useHelp', problemId: 'p', help: 'solucao' })
    const undone = run(sawSolution, { type: 'undoPause', problemId: 'p', pausedAt })
    expect(undone.olympic!.inProgress).toEqual({ p: { pauses: [], help: 'solucao' } })
    expect(olympicOf(undone).inProgress.p).toEqual({ pauses: [], help: 'solucao' })
    // e "sozinho" depois disso continua sendo "com dica": não vira evidência independente
    const solo = run(undone, record('t', 'sozinho'))
    expect(saved(solo, 't')).toMatchObject({ result: 'com-dica', help: 'solucao' })
    expect(attemptMeaning(saved(solo, 't'))).toBe('apoio')
  })

  it('o 2º toque é opcional: "o que faltou?" só quando não foi "sozinho"; "técnicas que usei" só depois de "sozinho"', () => {
    const missed = run(withProblem(), record('t', 'ideia'), { type: 'amendAttempt', attemptId: 't', missing: 'ideia' })
    expect(saved(missed, 't')).toEqual({ id: 't', problemId: 'p', at: at(22), result: 'ideia', missing: 'ideia' })
    expect(saved(run(missed, { type: 'amendAttempt', attemptId: 't', missing: null }), 't')).not.toHaveProperty('missing')
    expect(run(missed, { type: 'amendAttempt', attemptId: 't', techniques: ['casos'] })).toBe(missed)

    const solved = run(withProblem(), record('t', 'sozinho'))
    expect(run(solved, { type: 'amendAttempt', attemptId: 't', missing: 'conta' })).toBe(solved)
    const tech = run(solved, { type: 'amendAttempt', attemptId: 't', techniques: [' casos ', 'Casos', 'simetria', ''] })
    expect(saved(tech, 't').techniques).toEqual(['casos', 'simetria'])
    expect(saved(run(tech, { type: 'amendAttempt', attemptId: 't', techniques: null }), 't')).not.toHaveProperty('techniques')

    // "com dica" sem "Pedir dica" no app: dizer qual ajuda é opcional, e pode ser corrigido
    const helped = run(withProblem(), record('t', 'com-dica'))
    expect(saved(helped, 't')).not.toHaveProperty('help')
    const told = run(helped, { type: 'amendAttempt', attemptId: 't', help: 'solucao' })
    expect(saved(told, 't').help).toBe('solucao')
    expect(saved(run(told, { type: 'amendAttempt', attemptId: 't', help: 'dica-1' }), 't').help).toBe('dica-1')
    expect(run(solved, { type: 'amendAttempt', attemptId: 't', help: 'dica-1' })).toBe(solved)
  })

  it('o estágio (material do curso) lê cada tentativa pelo sentido novo', () => {
    expect((['sozinho', 'caminho', 'ideia', 'com-dica', 'nao-comecei', 'nao-resolvi'] as const).map((result) => legacyChallengeResult({ result }))).toEqual([
      'sozinho', 'com-dica', 'com-dica', 'com-dica', 'nao-resolvi', 'nao-resolvi',
    ])
    expect(legacyChallengeResult({ result: 'sozinho', help: 'dica-1' })).toBe('com-dica')
    const stage = (state: AtlasState) => buildSkillsView(state, catalog).status.get('cnt.pfc')!.stage
    const base = run(
      initialState,
      { type: 'declareSkills', skillIds: ['cnt.pfc'], level: 'uso' },
      { type: 'addProblem', problem: problem('a') },
      { type: 'addProblem', problem: problem('b') },
    )
    const go = (id: string, problemId: string, result: AttemptResult, day: number): Action => ({ type: 'recordAttempt', attempt: { id, problemId, result, at: at(day) } })
    // achar o caminho, ou ter uma ideia, não é resolver sozinho nem falhar
    expect(stage(run(base, go('1', 'a', 'caminho', 22), go('2', 'b', 'caminho', 23)))).toBe(stage(base))
    const inChallenges = run(base, go('1', 'a', 'sozinho', 22))
    expect(stage(run(inChallenges, go('2', 'b', 'ideia', 23), go('3', 'b', 'ideia', 24)))).toBe('desafiar')
    // "não soube começar" é sem evidência, e não rebaixa: a regra "2 falhas → Embasamento" acabou (PR-P2)
    expect(stage(run(inChallenges, go('2', 'b', 'nao-comecei', 23), go('3', 'b', 'nao-comecei', 24)))).toBe('desafiar')
  })

  it('só a resolução independente tira o desafio da frente', () => {
    const problems = [problem('p')]
    const ready = () => 'desafiar' as const
    const attempts = (result: AttemptResult, help?: 'dica-1') => [{ id: 'x', problemId: 'p', at: at(22), result, ...(help && { help }) }]
    for (const result of ['caminho', 'ideia', 'com-dica', 'nao-comecei'] as const) {
      expect(nextChallenge(challengesFor('cnt.pfc', problems, attempts(result), ready))?.problem.id).toBe('p')
    }
    expect(nextChallenge(challengesFor('cnt.pfc', problems, attempts('sozinho'), ready))).toBeUndefined()
  })

  it('a validação recusa com o motivo o que o registro não grava', () => {
    const ok = { id: 't', problemId: 'p', at: at(22), result: 'caminho' }
    expect(validateAttempt({ ...ok, result: 'talvez' })).toBe('resultado desconhecido')
    expect(validateAttempt({ ...ok, help: 'dica-3' })).toBe('ajuda desconhecida')
    expect(validateAttempt({ ...ok, result: 'sozinho', help: 'dica-1' })).toMatch(/sozinho/)
    expect(validateAttempt({ ...ok, result: 'sozinho', missing: 'conta' })).toMatch(/faltou/)
    expect(validateAttempt({ ...ok, missing: 'sorte' })).toMatch(/faltou/)
    expect(validateAttempt({ ...ok, techniques: ['casos'] })).toMatch(/técnicas/)
    expect(validateAttempt({ ...ok, result: 'sozinho', techniques: ['casos', 'casos'] })).toMatch(/técnicas/)
    expect(validateAttempt({ ...ok, result: 'sozinho', techniques: [] })).toMatch(/técnicas/)
    expect(validateAttempt({ ...ok, outro: 1 })).toMatch(/campo desconhecido/)
    expect(validateInProgress({ pauses: [] })).toBe('andamento vazio')
    expect(validateInProgress({ pauses: ['ontem'] })).toBe('pausas inválidas')
    expect(validateInProgress({ pauses: [], help: 'dica-1' })).toEqual({ pauses: [], help: 'dica-1' })
  })

  it('dado salvo estragado: o campo opcional ruim fica de fora, a tentativa não; andamento de problema desconhecido fica escondido', () => {
    const state = {
      olympic: {
        problems: [problem('p')],
        attempts: [{ id: 't', problemId: 'p', at: at(22), result: 'ideia', help: 'muita', missing: 'teoria' } as never],
        inProgress: { p: { pauses: [at(22)] }, sumiu: { pauses: [at(22)] }, ruim: { pauses: 'x' } } as never,
      },
    }
    const view = olympicOf(state)
    expect(view.attempts).toEqual([{ id: 't', problemId: 'p', at: at(22), result: 'ideia', missing: 'teoria' }])
    expect(view.inProgress).toEqual({ p: { pauses: [at(22)] } })
  })

  it('remover um problema leva o andamento junto; desfazer devolve', () => {
    const paused = run(withProblem(), { type: 'pauseProblem', problemId: 'p' })
    const removed = run(paused, { type: 'removeProblem', problemId: 'p' })
    expect(removed.olympic).toEqual({ problems: [], attempts: [] })
    const back = run(removed, { type: 'addProblem', problem: paused.olympic!.problems[0], inProgress: paused.olympic!.inProgress!.p })
    expect(back).toEqual(paused)
  })
})
