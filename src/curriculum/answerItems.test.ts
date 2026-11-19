import { describe, expect, it } from 'vitest'
import {
  checkItem,
  formatItemAnswer,
  formatSpec,
  isFilled,
  isWellFormedExpression,
  itemsOf,
  legacyAccept,
  validateAnswerItems,
  type AnswerItem,
  type AnswerSpec,
} from './answerItems'

const item = (...accept: AnswerSpec[]): AnswerItem => ({ accept })
const status = (input: string, it: AnswerItem) => checkItem(input, it).status

// Três itens de um problema inventado (respostas fictícias: x = 66, d = 8, y = 8 ou 16).
const withVar = (name: string, ...accept: AnswerSpec[]): AnswerItem => ({ var: name, accept })
const a = withVar('x', { type: 'number', value: '66' })
const b = withVar('d', { type: 'number', value: '8' })
const c = withVar('y',
  { type: 'set', values: ['8', '16'] },
  { type: 'tuples', tuples: [['8', '32', '48'], ['16', '40', '56']] },
)

describe('caso de exemplo: itens a, b e c conferidos separadamente', () => {
  it('item a: x = 66', () => {
    expect(status('66', a)).toBe('bateu')
    expect(status(' x = 66 ', a)).toBe('bateu')
    expect(status('66.', a)).toBe('bateu')
    expect(status('67', a)).toBe('nao-bateu')
    expect(status('8', a)).toBe('nao-bateu')
    expect(status('d = 66', a), 'a variável do item é x, não d').toBe('manual')
  })

  it('item b: d = 8', () => {
    expect(status('8', b)).toBe('bateu')
    expect(status('d = 8', b)).toBe('bateu')
    expect(status('16', b)).toBe('nao-bateu')
  })

  it('item c: "8 ou 16", "16, 8", "8 e 16" e "8;16" são a mesma resposta', () => {
    for (const input of ['8 ou 16', '16 ou 8', '16, 8', '16,8', '8 e 16', '8e16', '8ou16', '8; 16', '8;16', 'y = 8 ou y = 16', 'y=8, y=16', '{8, 16}', '(16, 8)', '8 OU 16', '  8   ou   16 ']) {
      expect(status(input, c), input).toBe('bateu')
    }
  })

  it('item c: não aceita subconjunto, superset nem outro valor', () => {
    for (const input of ['8', '16', 'y = 8', '8 ou 16 ou 24', '8, 16, 32', '8 ou 17', '24 ou 32', '0']) {
      expect(status(input, c), input).toBe('nao-bateu')
    }
  })

  it('item c: a forma com triplas só vale completa e na ordem de cada tripla', () => {
    expect(status('(8,32,48) ou (16,40,56)', c)).toBe('bateu')
    expect(status('(16, 40, 56) e (8, 32, 48)', c)).toBe('bateu')
    expect(status('(8, 32, 48); (16, 40, 56)', c)).toBe('bateu')
    expect(status('(8,32,48)', c), 'uma tripla só é subconjunto').toBe('nao-bateu')
    expect(status('(48,32,8) ou (56,40,16)', c), 'a ordem dentro da tripla importa').toBe('nao-bateu')
    expect(status('(8,32,48) ou (16,40,56) ou (24,48,67)', c), 'sobra tripla').toBe('nao-bateu')
    expect(status('(8,32) ou (16,40)', c), 'tripla incompleta').toBe('nao-bateu')
  })

  it('campo vazio não é "Não bateu"', () => {
    for (const input of ['', '   ', '\n']) expect(checkItem(input, c)).toEqual({ status: 'vazio' })
  })

  it('o que não dá para ler fica para conferência manual, nunca "Não bateu"', () => {
    for (const input of ['oito ou dezesseis', '8 16', 'talvez', '8 ou ', '8 ou ??']) {
      expect(status(input, c), input).toBe('manual')
    }
    const result = checkItem('oito', a)
    expect(result.status).toBe('manual')
    expect(result.status === 'manual' && result.reason).toMatch(/Não consegui ler/)
  })
})

describe('número', () => {
  const n = (value: string, unit?: Extract<AnswerSpec, { type: 'number' }>['unit']) => item({ type: 'number', value, ...(unit && { unit }) })

  it('inteiros, decimais e frações exatas', () => {
    expect(status('0,5', n('0.5'))).toBe('bateu')
    expect(status('0.5', n('0.5'))).toBe('bateu')
    expect(status('1/2', n('0.5'))).toBe('bateu')
    expect(status('2/4', n('1/2'))).toBe('bateu')
    expect(status('0,50', n('1/2'))).toBe('bateu')
    expect(status('37/64', n('37/64'))).toBe('bateu')
    expect(status('0,578', n('37/64')), 'aproximação não é exata').toBe('nao-bateu')
    expect(status('−3', n('-3'))).toBe('bateu')
  })

  it('milhares só com grupos completos; decimais sem falsa equivalência', () => {
    expect(status('1 234 567', n('1234567'))).toBe('bateu')
    expect(status('1.234.567', n('1234567'))).toBe('bateu')
    expect(status('123456', n('1234567'))).toBe('nao-bateu')
    expect(status('0.123', n('123'))).toBe('nao-bateu')
    expect(status('0.005', n('5'))).toBe('nao-bateu')
    expect(status('1,234', n('1234')), 'a vírgula nunca é milhar').toBe('nao-bateu')
    expect(status('1,234', n('1.234'))).toBe('bateu')
    expect(status('1.234', n('1234')), 'ponto com 3 casas é milhar').toBe('bateu')
    expect(status('1.234', n('1.234')), '...ou decimal, quando o banco pede decimal').toBe('bateu')
    expect(status('1.234.56', n('1234.56')), 'misturado não é lido').toBe('manual')
  })

  it('zeros à esquerda valem só em inteiro isolado (grid de 4 dígitos)', () => {
    expect(status('5', n('5'))).toBe('bateu')
    expect(status('0005', n('5'))).toBe('bateu')
    expect(status('1/05', n('1/5')), 'fração com zero à esquerda não é lida').toBe('manual')
    expect(status('00,5', n('0.5'))).toBe('bateu')
  })

  it('uma lista com vários valores nunca é um número só', () => {
    expect(status('66 ou 67', n('66'))).toBe('nao-bateu')
    expect(status('66, 67', n('66'))).toBe('nao-bateu')
    expect(status('66 ou 66', n('66')), 'um valor repetido continua sendo um valor').toBe('manual')
  })

  it('unidades: a escrita pode variar, mas não vira outra unidade nem some em silêncio', () => {
    const area = n('24', 'cm²')
    expect(status('24 cm²', area)).toBe('bateu')
    expect(status('24cm2', area)).toBe('bateu')
    expect(status('24 cm^2', area)).toBe('bateu')
    expect(status('24 CM²', area)).toBe('bateu')
    expect(status('24 cm', area), 'cm não é cm²').toBe('nao-bateu')
    expect(status('24 m²', area)).toBe('nao-bateu')
    expect(status('25 cm²', area)).toBe('nao-bateu')
    const noUnit = checkItem('24', area)
    expect(noUnit.status, 'o número bate, mas falta a unidade: não se afirma nem que bateu nem que errou').toBe('manual')
    expect(noUnit.status === 'manual' && noUnit.reason).toMatch(/falta a unidade/)
    expect(status('25', area), 'número diferente erra com ou sem unidade').toBe('nao-bateu')
  })

  it('grau: opcional em item de ângulo; num item sem grau, 66° não é 66', () => {
    expect(status('60', n('60', '°'))).toBe('bateu')
    expect(status('60°', n('60', '°'))).toBe('bateu')
    expect(status('60 graus', n('60', '°'))).toBe('bateu')
    const noDegree = checkItem(' 50 ° ', n('50'))
    expect(noDegree.status, 'a questão não é de ângulo').toBe('manual')
    expect(noDegree.status === 'manual' && noDegree.valid).toBe(true)
    expect(noDegree.status === 'manual' && noDegree.reason).toMatch(/não pede grau/)
    expect(status('50', n('50'))).toBe('bateu')
    expect(status('60 cm', n('60', '°')), 'sem conversão entre grau e comprimento').toBe('manual')
    expect(status('66 cm', n('66')), 'unidade onde o banco não pede nenhuma').toBe('manual')
  })
})

describe('conversões de unidade suportadas, sem falso "Não bateu"', () => {
  const n = (value: string, unit?: Extract<AnswerSpec, { type: 'number' }>['unit']) => item({ type: 'number', value, ...(unit && { unit }) })

  it('percentual e razão: 6,25% é 1/16 só em item de razão ou probabilidade', () => {
    const ratio = (value: string) => item({ type: 'number', value, percent: true })
    const sixteenth = ratio('1/16')
    for (const input of ['6,25%', '6.25 %', '6,250%', '0,0625', '1/16']) expect(status(input, sixteenth), input).toBe('bateu')
    expect(status('6,26%', sixteenth)).toBe('nao-bateu')
    expect(status('50%', sixteenth)).toBe('nao-bateu')
    // o mesmo número da razão com um % a mais (0,0625%) pode ser só o % sobrando: não dá para julgar
    expect(status('0,0625%', sixteenth)).toBe('manual')
    expect(status('1/16%', sixteenth)).toBe('manual')
    const half = ratio('1/2')
    expect(status('50%', half)).toBe('bateu')
    expect(status('0,5%', half)).toBe('manual')
    expect(status('0,25%', half)).toBe('nao-bateu')
  })

  it('percentual numa contagem nunca é convertido: 6600% não é 66, e a dúvida vai para manual (sem falsa rejeição)', () => {
    const count = n('66')
    for (const input of ['6600%', '66%', '6.600 %']) {
      const result = checkItem(input, count)
      expect(result.status, input).toBe('manual')
      expect(result.status === 'manual' && result.valid, `${input} é uma entrada bem formada`).toBe(true)
      expect(result.status === 'manual' && result.reason, input).toMatch(/Percentual só vale/)
    }
    expect(status('66', count)).toBe('bateu')
    expect(status('67', count)).toBe('nao-bateu')
    // sem a marca, nem a razão aceita o percentual
    expect(status('6,25%', n('1/16'))).toBe('manual')
  })

  it('o banco com percentual: a unidade pode faltar ou ser a razão', () => {
    const pct = n('6.25', '%')
    expect(status('6,25%', pct)).toBe('bateu')
    expect(status('6,26%', pct)).toBe('nao-bateu')
    expect(status('6,25', pct), 'falta o %').toBe('manual')
    expect(status('0,0625', pct), 'a razão equivalente: pode ser a mesma resposta').toBe('manual')
    expect(status('8', pct)).toBe('nao-bateu')
    expect(status('6,25 cm', pct), 'unidade sem conversão suportada').toBe('manual')
    expect(status('6,25°', pct)).toBe('manual')
  })

  it('área e comprimento métricos: 0,0024 m² é 24 cm²', () => {
    const area = n('24', 'cm²')
    for (const input of ['0,0024 m²', '0,0024m2', '0.0024 m^2', '2400 mm²', '0,24 dm²', '24 cm²', '24 CM²']) expect(status(input, area), input).toBe('bateu')
    expect(status('0,0025 m²', area)).toBe('nao-bateu')
    expect(status('24 m²', area), '24 m² são 240 000 cm²').toBe('nao-bateu')
    expect(status('24 mm²', area)).toBe('nao-bateu')
    const km = n('1.5', 'km')
    expect(status('1500 m', km)).toBe('bateu')
    expect(status('150000 cm', km)).toBe('bateu')
    expect(status('1,5 km', km)).toBe('bateu')
    expect(status('1,5 m', km)).toBe('nao-bateu')
    const volume = n('2', 'm³')
    expect(status('2000000 cm³', volume)).toBe('bateu')
    expect(status('2000 dm³', volume)).toBe('bateu')
    expect(status('2000 cm³', volume)).toBe('nao-bateu')
  })

  it('unidades incompatíveis: outra grandeza nunca bate; o que não se converte vai para manual', () => {
    const area = n('24', 'cm²')
    expect(status('24 cm', area), 'comprimento contra área').toBe('nao-bateu')
    expect(status('0,24 m', area)).toBe('nao-bateu')
    expect(status('24 cm³', area)).toBe('nao-bateu')
    expect(status('24%', area), 'percentual onde se pede área').toBe('manual')
    expect(status('24°', area)).toBe('manual')
    expect(status('24 kg', area), 'unidade fora do banco: não é lida como unidade').toBe('manual')
    expect(status('24 cm²', n('24', '°'))).toBe('manual')
    expect(status('24 m', n('24'))).toBe('manual')
  })

  it('unidade faltando: se o número bate em alguma unidade possível, é manual; senão, é outro valor', () => {
    const area = n('24', 'cm²')
    expect(checkItem('24', area)).toMatchObject({ status: 'manual' })
    for (const input of ['0,0024', '2400', '0,24']) expect(status(input, area), `${input}: pode estar em m², mm² ou dm²`).toBe('manual')
    expect(status('25', area)).toBe('nao-bateu')
    expect(status('8', n('24', 'cm²'))).toBe('nao-bateu')
    expect(status('1500', n('1.5', 'km')), 'pode ser em metros').toBe('manual')
    expect(status('1,5', n('1.5', 'km'))).toBe('manual')
  })

  it('a resposta com unidade continua batendo contra ela mesma', () => {
    for (const [value, unit] of [['24', 'cm²'], ['6.25', '%'], ['2', 'm³'], ['1.5', 'km'], ['60', '°']] as const) {
      expect(status(formatItemAnswer(n(value, unit)), n(value, unit)), `${value} ${unit}`).toBe('bateu')
    }
  })
})

describe('conjunto', () => {
  const s = (...values: string[]) => item({ type: 'set', values })

  it('ordem, separador e repetição não importam; o conjunto precisa ser exatamente o mesmo', () => {
    const angles = item({ type: 'set', values: ['80', '100'], unit: '°' })
    for (const input of ['80 e 100', '100, 80', '80°, 80°, 100°, 100°', '80 ou 100', '100° e 80°']) expect(status(input, angles), input).toBe('bateu')
    for (const input of ['80', '100', '80 e 100 e 60', '80 e 90']) expect(status(input, angles), input).toBe('nao-bateu')
  })

  it('vírgula entre dígitos é decimal quando o banco espera decimais: ambíguo, vai para conferência manual', () => {
    const decimals = s('0.5', '1.5')
    expect(status('0,5 e 1,5', decimals)).toBe('bateu')
    expect(status('0,5; 1,5', decimals)).toBe('bateu')
    expect(status('0,5, 1,5', decimals)).toBe('bateu')
    expect(status('0,5,1,5', decimals), 'sem espaço não dá para saber o que é separador').toBe('manual')
  })

  it('frações no conjunto', () => {
    const odds = s('3/16', '18/125')
    expect(status('18/125 ou 3/16', odds)).toBe('bateu')
    expect(status('3/16', odds)).toBe('nao-bateu')
  })
})

describe('tuplas', () => {
  const t = item({ type: 'tuples', tuples: [['3', '4'], ['5', '12']] })

  it('exige parênteses e ordem dentro de cada tupla, mas não entre as tuplas', () => {
    expect(status('(3,4) ou (5,12)', t)).toBe('bateu')
    expect(status('(5, 12); (3, 4)', t)).toBe('bateu')
    expect(status('(4,3) ou (12,5)', t)).toBe('nao-bateu')
    expect(status('(3,4)', t)).toBe('nao-bateu')
    expect(status('3, 4, 5, 12', t), 'um conjunto de números não é uma tupla').toBe('manual')
    expect(status('(3,4) talvez (5,12)', t)).toBe('manual')
  })
})

describe('expressão e texto: só bate se for igual; senão, manual', () => {
  const root = item({ type: 'expression', value: '√10' })
  it('expressão', () => {
    expect(status('√10', root)).toBe('bateu')
    expect(status('  √ 10 ', root)).toBe('bateu')
    expect(status('sqrt(10)', root)).toBe('bateu')
    const other = checkItem('3,1623', root)
    expect(other.status, 'um decimal não é prova de que seja diferente: o app não avalia expressões').toBe('manual')
    expect(status('√11', root)).toBe('manual')
    expect(status('5^321', item({ type: 'expression', value: '5^321' }))).toBe('bateu')
    expect(status('5**321', item({ type: 'expression', value: '5^321' }))).toBe('bateu')
    expect(status('1000<=n<=2000', item({ type: 'expression', value: '1000 ≤ n ≤ 2000' }))).toBe('bateu')
    expect(status('3 − 2√2', item({ type: 'expression', value: '3 - 2√2' }))).toBe('bateu')
  })

  it('texto', () => {
    const impossible = item({ type: 'text', value: 'Impossível' })
    expect(status('impossível', impossible)).toBe('bateu')
    expect(status('IMPOSSIVEL.', impossible)).toBe('bateu')
    expect(status('não dá', impossible), 'sinônimo: o app não julga texto livre').toBe('manual')
  })

  it('nada é executado: a entrada é só texto', () => {
    const g = globalThis as { __atlasPwned?: boolean }
    for (const input of ['1+1', 'alert(1)', '__atlasPwned=true', '(() => { globalThis.__atlasPwned = true })()', 'eval("1")']) {
      checkItem(input, root)
      checkItem(input, a)
      checkItem(input, c)
    }
    expect(g.__atlasPwned).toBeUndefined()
  })
})

describe('item aberto (demonstração ou texto livre)', () => {
  it('só mostra a solução: não julga', () => {
    const proof: AnswerItem = { label: 'b', proof: true }
    expect(checkItem('qualquer texto', proof).status).toBe('manual')
    expect(checkItem('', proof).status).toBe('vazio')
    expect(formatItemAnswer(proof)).toMatch(/sem campo/)
  })
})

describe('resposta antiga, escrita como um texto só', () => {
  it('lê o que é claro e deixa o resto para conferência manual', () => {
    expect(legacyAccept('0125')).toEqual([{ type: 'number', value: '125' }])
    expect(legacyAccept('60°')).toEqual([{ type: 'number', value: '60', unit: '°' }])
    expect(legacyAccept('24 cm²')).toEqual([{ type: 'number', value: '24', unit: 'cm²' }])
    expect(legacyAccept('1/3')).toEqual([{ type: 'number', value: '1/3' }])
    expect(legacyAccept('1.234.567')).toEqual([{ type: 'number', value: '1234567' }])
    expect(legacyAccept('50° ou 1.234.567')).toEqual([{ type: 'set', values: ['50', '1234567'], unit: '°' }])
    expect(legacyAccept('50 ou 1.234.567')).toEqual([{ type: 'set', values: ['50', '1234567'] }])
    expect(legacyAccept('Impossível')).toEqual([{ type: 'text', value: 'Impossível' }])
    expect(legacyAccept('Não é possível')).toEqual([{ type: 'text', value: 'Não é possível' }])
    for (const answer of ['2√2/3', '5^321', '5!/2^3', '1000 ≤ n ≤ 2000', 'h = a + b', '10°, 20°, 30° e 40°', '1 + 2√5 cm²', '(√3−1)/2 e (√5+1)/2']) {
      expect(legacyAccept(answer), answer).toEqual([{ type: 'expression', value: answer }])
    }
  })

  it('mantém o que a conferência antiga já fazia, e troca o falso "Não bateu" por conferência manual', () => {
    const one = (answer: string) => itemsOf({ answer })[0]
    expect(status('1 234 567', one('1.234.567'))).toBe('bateu')
    expect(status('40 OU 50', one('50 ou 40'))).toBe('bateu')
    expect(status('40° OU 50 °', one('50° ou 40°'))).toBe('bateu')
    expect(status('40° OU 50 °', one('50 ou 40')), 'resposta sem grau não recebe grau').toBe('manual')
    expect(status('  TRIÂNGULO  ', one('triângulo'))).toBe('bateu')
    expect(status('5', one('0005'))).toBe('bateu')
    expect(status('123456', one('1.234.567'))).toBe('nao-bateu')
    expect(status('50', one('50 ou 40'))).toBe('nao-bateu')
    expect(status('40 ou 50 ou 60', one('50 ou 40'))).toBe('nao-bateu')
    expect(status('0.123', one('123'))).toBe('nao-bateu')
    expect(status('0.005', one('5'))).toBe('nao-bateu')
    expect(status('1,234', one('1234'))).toBe('nao-bateu')
    // expressão, lista com vírgula e texto livre: antes davam "Não bateu" mesmo com resposta certa escrita de outro jeito
    expect(status('(40, 50)', one('(50, 40)'))).toBe('manual')
    expect(status('40, 30, 20 e 10', one('10°, 20°, 30° e 40°'))).toBe('manual')
    expect(status('3-2√2', one('3 − 2√2'))).toBe('bateu')
    expect(status('não dá', one('Não é possível'))).toBe('manual')
  })

  it('sem resposta, não há item', () => {
    expect(itemsOf({})).toEqual([])
  })
})

describe('Ver resposta', () => {
  it('mostra cada forma aceita', () => {
    expect(formatItemAnswer(a)).toBe('66')
    expect(formatItemAnswer(item({ type: 'number', value: '0.5', unit: 'cm²' }))).toBe('0,5 cm²')
    expect(formatItemAnswer(c)).toBe('8 e 16; ou também: (8, 32, 48) e (16, 40, 56)')
    expect(formatItemAnswer(item({ type: 'set', values: ['5', '6'], show: '5 ou 6' }))).toBe('5 ou 6')
    expect(formatItemAnswer(item({ type: 'number', value: '1/16' }, { type: 'number', value: '1/25', note: 'contando o térreo' }))).toBe('1/16; ou também: 1/25 (contando o térreo)')
  })
})

describe('validação do banco', () => {
  const ok = [{ label: 'a', accept: [{ type: 'number', value: '66' }] }, { label: 'b', proof: true }]

  it('aceita itens bem formados e devolve cópia limpa', () => {
    expect(validateAnswerItems(ok)).toEqual(ok)
    expect(validateAnswerItems([{ accept: [{ type: 'set', values: ['80', '100'], unit: '°' }] }])).toHaveLength(1)
  })

  it.each([
    ['sem itens', []],
    ['mais de 6', Array.from({ length: 7 }, (_, i) => ({ label: 'abcdefg'[i], proof: true }))],
    ['rótulo repetido', [{ label: 'a', proof: true }, { label: 'a', proof: true }]],
    ['rótulo ausente com vários itens', [{ proof: true }, { label: 'b', proof: true }]],
    ['rótulo inválido', [{ label: 'A', proof: true }]],
    ['campo extra', [{ label: 'a', proof: true, extra: 1 }]],
    ['proof com accept', [{ label: 'a', proof: true, accept: [{ type: 'number', value: '1' }] }]],
    ['sem proof nem accept', [{ label: 'a' }]],
    ['accept vazio', [{ label: 'a', accept: [] }]],
    ['número com vírgula', [{ label: 'a', accept: [{ type: 'number', value: '0,5' }] }]],
    ['número com milhar', [{ label: 'a', accept: [{ type: 'number', value: '1.234.567' }] }]],
    ['fração com denominador zero', [{ label: 'a', accept: [{ type: 'number', value: '1/0' }] }]],
    ['unidade desconhecida', [{ label: 'a', accept: [{ type: 'number', value: '1', unit: 'léguas' }] }]],
    ['conjunto de um valor', [{ label: 'a', accept: [{ type: 'set', values: ['8'] }] }]],
    ['conjunto com valores iguais', [{ label: 'a', accept: [{ type: 'set', values: ['1/2', '0.5'] }] }]],
    ['tuplas de tamanhos diferentes', [{ label: 'a', accept: [{ type: 'tuples', tuples: [['1', '2'], ['1', '2', '3']] }] }]],
    ['tuplas repetidas', [{ label: 'a', accept: [{ type: 'tuples', tuples: [['1', '2'], ['1', '2']] }] }]],
    ['tipo desconhecido', [{ label: 'a', accept: [{ type: 'js', value: '1+1' }] }]],
    ['expressão vazia', [{ label: 'a', accept: [{ type: 'expression', value: '' }] }]],
    ['texto com espaços nas pontas', [{ label: 'a', accept: [{ type: 'text', value: ' x ' }] }]],
  ])('recusa %s', (_name, raw) => {
    expect(typeof validateAnswerItems(raw)).toBe('string')
  })
})

describe('lista com repetição (multiset): preserva as 4 ocorrências, sem pedir ordem', () => {
  const angles = item({ type: 'multiset', values: ['80', '80', '100', '100'], unit: '°' })

  it('aceita qualquer ordem e escrita, mas só as quatro ocorrências', () => {
    for (const input of ['80, 80, 100, 100', '100° e 80° e 100° e 80°', '80°; 100°; 80°; 100°', '100, 100, 80, 80', '80 ou 80 ou 100 ou 100']) {
      expect(status(input, angles), input).toBe('bateu')
    }
  })

  it('recusa multiplicidade errada: 80,80,80,100 e 80,100,100', () => {
    for (const input of ['80, 80, 80, 100', '80, 100, 100', '80, 80, 100', '80 e 100', '80, 80, 100, 100, 100', '100, 100, 100, 100']) {
      expect(status(input, angles), input).toBe('nao-bateu')
    }
  })

  it('vírgulas coladas em lista longa são ambíguas: manual', () => {
    expect(status('80,80,100,100', angles)).toBe('manual')
  })
})

describe('vírgula decimal com separadores explícitos', () => {
  const ys = withVar('y', { type: 'set', values: ['8', '16'] })

  it('8,0 e 16,0 são 8 e 16; 8 e 16,8 nunca bate', () => {
    for (const input of ['8,0 e 16,0', '8,0 ou 16,0', '8,0; 16,0', '8,0, 16,0', '16,00 e 8,00', 'y = 8,0 ou y = 16,0']) {
      expect(status(input, ys), input).toBe('bateu')
    }
    // a vírgula de "16,8" não pode ser descartada nem dividida em silêncio quando há separador explícito
    for (const input of ['8 e 16,8', '8 ou 16,8', '8; 16,8', '8,5 e 16', '8, 16,8']) {
      const result = checkItem(input, ys)
      expect(result.status, input).toBe('manual')
      expect(result.status === 'manual' && result.valid, input).toBe(false)
    }
    // sem outro separador, "16,8" continua sendo a lista 16 e 8 (forma já declarada); com três valores colados, é ambíguo
    expect(status('16,8', ys)).toBe('bateu')
    expect(status('8,16,24', ys)).toBe('manual')
  })

  it('tuplas com decimais conferem com ponto e vírgula; sem separador explícito a vírgula é ambígua', () => {
    const decimals = item({ type: 'tuples', tuples: [['1.5', '2.5'], ['3.5', '4.5']] })
    for (const input of ['(1,5; 2,5) ou (3,5; 4,5)', '(3,5; 4,5) e (1,5; 2,5)', '(1,5, 2,5); (3,5, 4,5)', '(1.5; 2.5) e (3.5; 4.5)']) {
      expect(status(input, decimals), input).toBe('bateu')
    }
    expect(status('(1,5; 2,5)', decimals)).toBe('nao-bateu')
    expect(status('(2,5; 1,5) e (3,5; 4,5)', decimals), 'a ordem da tupla importa').toBe('nao-bateu')
    expect(status('(1,5,2,5) e (3,5,4,5)', decimals)).toBe('manual')
    const ints = c
    expect(status('(8,0; 32,0; 48,0) ou (16,0; 40,0; 56,0)', ints)).toBe('bateu')
    expect(status('(8,32, 48) ou (16,40,56)', ints), 'mistura de estilos: ambígua').toBe('manual')
    expect(status('(8,32,48) ou (16,40,56)', ints)).toBe('bateu')
  })
})

describe('variável e grau: nada de apagar informação relevante', () => {
  it('só o prefixo da variável do item é aceito', () => {
    expect(status('x = 66', a)).toBe('bateu')
    expect(status('X=66', a)).toBe('bateu')
    const wrong = checkItem('d = 66', a)
    expect(wrong.status, 'd = 66 não responde ao item x').toBe('manual')
    expect(wrong.status === 'manual' && wrong.valid).toBe(true)
    expect(wrong.status === 'manual' && wrong.reason).toMatch(/variável/)
    expect(status('z = 8 ou w = 16', c), 'z e w não são y').toBe('manual')
    expect(status('y = 8 ou z = 16', c)).toBe('manual')
    expect(status('y = 8 ou y = 16', c)).toBe('bateu')
    // sem variável declarada no item, nenhum prefixo é descartado
    expect(status('x = 66', item({ type: 'number', value: '66' }))).toBe('manual')
  })

  it('o grau só vale no fim do número: 6°6 não é 66', () => {
    const fiftyFive = item({ type: 'number', value: '66' })
    expect(status('6°6', fiftyFive)).toBe('manual')
    expect(status('66°', fiftyFive), 'item sem grau').toBe('manual')
    expect(status('66°', item({ type: 'number', value: '66', unit: '°' }))).toBe('bateu')
    const set = item({ type: 'set', values: ['4', '20'], unit: '°' })
    expect(status('4°, 20°', set)).toBe('bateu')
    expect(status('4°, 20°', item({ type: 'set', values: ['4', '20'] })), 'sem grau no item').toBe('manual')
    expect(status('4°0, 20', set), '4°0 não vira 40, nem 4 nem 0').toBe('manual')
    expect(status('2°0 e 4', set)).toBe('manual')
    expect(status('4 e 2°0', set)).toBe('manual')
  })
})

describe('o que conta como item preenchido', () => {
  it('só a entrada bem formada conta; texto ilegível não', () => {
    expect(isFilled(checkItem('8', c))).toBe(true)
    expect(isFilled(checkItem('8 ou 16', c))).toBe(true)
    expect(isFilled(checkItem('oito ou dezesseis', c))).toBe(false)
    expect(isFilled(checkItem('asdf', c))).toBe(false)
    expect(isFilled(checkItem('8 e 16,8', c)), 'vírgula ambígua não é resposta comparável').toBe(false)
    expect(isFilled(checkItem('', c))).toBe(false)
    expect(isFilled(undefined)).toBe(false)
  })

  it('bem formada e não comparável conta: unidade faltando, percentual numa contagem, variável de outro item', () => {
    expect(isFilled(checkItem('24', item({ type: 'number', value: '24', unit: 'cm²' })))).toBe(true)
    expect(isFilled(checkItem('66%', item({ type: 'number', value: '66' })))).toBe(true)
    expect(isFilled(checkItem('d = 66', a))).toBe(true)
  })

  it('expressão e texto: só conta o que parece uma resposta, mesmo errada', () => {
    const root = item({ type: 'expression', value: '√10' })
    expect(isFilled(checkItem('√11', root))).toBe(true)
    expect(isFilled(checkItem('3,1623', root))).toBe(true)
    expect(isFilled(checkItem('uma frase qualquer sem conta nenhuma', root))).toBe(false)
    // texto que não confere não permite saber se é uma resposta: não conta (só o override conta)
    const word = item({ type: 'text', value: 'Impossível' })
    expect(isFilled(checkItem('impossivel', word))).toBe(true)
    for (const input of ['nao da', 'banana', '123', 'sim']) expect(isFilled(checkItem(input, word)), input).toBe(false)
  })
})

describe('gabarito contestado pelo aviso da questão (disputed)', () => {
  const stored = { disputed: true as const, accept: [{ type: 'number', value: '9' } as AnswerSpec] }
  it('só confirma o que bate com o gabarito oficial; o resto é manual, nunca "Não bateu"', () => {
    expect(status('9', stored)).toBe('bateu')
    const other = checkItem('8', stored)
    expect(other.status).toBe('manual')
    expect(other.status === 'manual' && other.valid, 'um número é uma resposta bem formada').toBe(true)
    expect(other.status === 'manual' && other.reason).toMatch(/aviso desta questão/)
  })
})

describe('as duas leituras válidas valem por item, sem exigir combinação', () => {
  const reading = (first: string, second: string) => item({ type: 'number', value: first, percent: true }, { type: 'number', value: second, percent: true, note: 'contando o térreo' })
  it('cada item aceita a sua leitura A ou B, em qualquer mistura entre itens', () => {
    const a1 = reading('1/16', '1/25'), b1 = reading('37/64', '61/125'), c1 = reading('3/16', '18/125')
    for (const [item1, first, second] of [[a1, '1/16', '1/25'], [b1, '37/64', '61/125'], [c1, '3/16', '18/125']] as const) {
      expect(status(first, item1)).toBe('bateu')
      expect(status(second, item1)).toBe('bateu')
    }
    expect([status('1/16', a1), status('61/125', b1), status('3/16', c1), status('1/25', a1), status('37/64', b1), status('18/125', c1)]).toEqual(Array(6).fill('bateu'))
    expect(status('1/17', a1)).toBe('nao-bateu')
  })
})

describe('contrato do banco: o que valida é o que se mostra e se aceita', () => {
  const one = (spec: object, extra: object = {}) => validateAnswerItems([{ label: 'a', accept: [spec], ...extra }])

  it('número canônico sem zeros à esquerda', () => {
    for (const value of ['01', '01/02', '1/02', '00', '007', '0.5', '1/2']) {
      const result = one({ type: 'number', value })
      expect(typeof result === 'string', value).toBe(['01', '01/02', '1/02', '00', '007'].includes(value))
    }
  })

  it('show divergente do valor é recusado; o consistente é aceito', () => {
    expect(typeof one({ type: 'number', value: '66', show: '99' })).toBe('string')
    expect(typeof one({ type: 'number', value: '66', show: '67' })).toBe('string')
    expect(typeof one({ type: 'set', values: ['8', '16'], show: '8 ou 17' })).toBe('string')
    expect(typeof one({ type: 'expression', value: '√10', show: '√11' })).toBe('string')
    expect(typeof one({ type: 'number', value: '66', show: '66' })).toBe('object')
    expect(typeof one({ type: 'set', values: ['8', '16'], show: '8 ou 16' })).toBe('object')
    expect(typeof one({ type: 'number', value: '1/2', show: '0,5' })).toBe('object')
  })

  it('só demonstrações não é resposta: o contrato exige ao menos um item com resposta', () => {
    expect(typeof validateAnswerItems([{ label: 'a', proof: true }, { label: 'b', proof: true }])).toBe('string')
    expect(typeof validateAnswerItems([{ label: 'a', proof: true }, { label: 'b', accept: [{ type: 'number', value: '1' }] }])).toBe('object')
  })

  it('percent só em razão ou probabilidade (entre 0 e 1), sem unidade', () => {
    expect(typeof one({ type: 'number', value: '1/16', percent: true })).toBe('object')
    expect(typeof one({ type: 'number', value: '1', percent: true })).toBe('object')
    expect(typeof one({ type: 'number', value: '66', percent: true })).toBe('string')
    expect(typeof one({ type: 'number', value: '3/2', percent: true })).toBe('string')
    expect(typeof one({ type: 'number', value: '-1/2', percent: true })).toBe('string')
    expect(typeof one({ type: 'number', value: '1/2', unit: '%', percent: true })).toBe('string')
    expect(typeof one({ type: 'number', value: '1/2', percent: false })).toBe('string')
  })

  it('multiset precisa ter repetição; set não pode tê-la', () => {
    expect(typeof one({ type: 'multiset', values: ['80', '80', '100', '100'], unit: '°' })).toBe('object')
    expect(typeof one({ type: 'multiset', values: ['80', '100'] })).toBe('string')
    expect(typeof one({ type: 'set', values: ['80', '80', '100'] })).toBe('string')
  })

  it('var e disputed e note', () => {
    expect(typeof one({ type: 'number', value: '1' }, { var: 'x' })).toBe('object')
    for (const bad of ['', 'xyz', '1', 'x y', 5]) expect(typeof one({ type: 'number', value: '1' }, { var: bad }), String(bad)).toBe('string')
    expect(typeof validateAnswerItems([{ disputed: true, accept: [{ type: 'number', value: '1' }] }])).toBe('object')
    expect(typeof validateAnswerItems([{ disputed: true, proof: true }, { label: 'b', proof: true }])).toBe('string')
    expect(typeof validateAnswerItems([{ label: 'a', disputed: 1, accept: [{ type: 'number', value: '1' }] }])).toBe('string')
    // a nota só existe em item sem campo
    expect(typeof validateAnswerItems([{ label: 'a', proof: true, note: 'sem resposta' }, { label: 'b', accept: [{ type: 'number', value: '1' }] }])).toBe('object')
    expect(typeof validateAnswerItems([{ label: 'a', note: 'x', accept: [{ type: 'number', value: '1' }] }])).toBe('string')
  })

  it('o que "Ver resposta" mostra sempre bate com a própria entrada', () => {
    const specs: AnswerSpec[] = [
      { type: 'number', value: '1/16', percent: true },
      { type: 'number', value: '24', unit: 'cm²' },
      { type: 'set', values: ['8', '16'] },
      { type: 'multiset', values: ['80', '80', '100', '100'], unit: '°' },
      { type: 'tuples', tuples: [['8', '32', '48'], ['16', '40', '56']] },
      { type: 'expression', value: '1 + 2√5 cm²' },
      { type: 'text', value: 'Impossível' },
    ]
    for (const spec of specs) expect(status(formatSpec(spec), item(spec)), formatSpec(spec)).toBe('bateu')
  })
})

describe('entradas que não são resposta nunca contam como preenchidas (escapes da revisão final)', () => {
  const filled = (input: string, it: AnswerItem) => isFilled(checkItem(input, it))

  it('prefixo de variável sem valor: "d=" não é resposta', () => {
    for (const input of ['d=', 'd =', 'x=', 'x =  ', 'y= ou y=', 'd=,']) {
      expect(filled(input, a), input).toBe(false)
      expect(filled(input, c), input).toBe(false)
    }
    // com valor inteiro, a variável errada é uma resposta bem formada, só que de outro item
    expect(filled('d=66', a)).toBe(true)
    expect(status('d=66', a)).toBe('manual')
  })

  it('expressão: só uma expressão bem formada conta, entendida por inteiro', () => {
    const root = item({ type: 'expression', value: '3 − 2√2' })
    for (const bad of ['!!!1!!!', '!!!', '1!!!!1', '((1', '1 + ', '+*3', 'banana', '1 2 banana', '√', '3 −', '(1+2', '1+2)', '', '   ']) {
      expect(filled(bad, root), JSON.stringify(bad)).toBe(false)
    }
    for (const good of ['3 - √2', '3−2√2', '√2', '2√2 + 3', '(3 − 2√2)', '3 - 2*sqrt(2)', '2^3', '10!/2^3', '1,5', '3 − 2√2 cm²']) {
      expect(filled(good, root), good).toBe(true)
    }
    // as letras permitidas são as do valor cadastrado
    const eq = item({ type: 'expression', value: 'h = a + b' })
    expect(filled('h = b + a', eq)).toBe(true)
    expect(filled('h = x + y', eq), 'x e y não existem nesta resposta').toBe(false)
    expect(status('h=a+b', eq)).toBe('bateu')
    const range = item({ type: 'expression', value: '1000 ≤ n ≤ 2000' })
    expect(filled('1200<=n<=1500', range)).toBe(true)
    expect(filled('n entre 1000 e 2000', range)).toBe(false)
  })

  it('texto que não confere (banana) fica manual e não conta; só o texto igual bate', () => {
    const word = item({ type: 'text', value: 'Não é possível' })
    for (const input of ['banana', 'impossível', 'sim', 'não dá', '??', '1']) {
      const result = checkItem(input, word)
      expect(result.status, input).toBe('manual')
      expect(isFilled(result), input).toBe(false)
    }
    expect(status('nao e possivel', word)).toBe('bateu')
  })

  it('só uma entrada que o Atlas entende conta: !!!1!!!, banana e d= em itens de número, conjunto e tupla', () => {
    for (const input of ['!!!1!!!', 'banana', 'd=', '1 2 3', '--', '()', '(,)', ';;']) {
      expect(filled(input, a), input).toBe(false)
      expect(filled(input, c), input).toBe(false)
    }
  })
})

describe('grau e item de ângulo', () => {
  it('66° em x e 8°e16° em y não batem numa questão sem grau', () => {
    const x = checkItem('66°', a)
    expect(x.status).toBe('manual')
    expect(x.status === 'manual' && x.reason).toMatch(/não pede grau/)
    const y = checkItem('8° e 16°', c)
    expect(y.status).toBe('manual')
    for (const input of ['8°e16°', '8°, 16°', '(8°; 16°)', '66 °']) expect(status(input, input.startsWith('66') ? a : c), input).toBe('manual')
  })

  it('os quatro ângulos 80°,100°,80°,100° são lidos com a vírgula depois do grau', () => {
    const angles = item({ type: 'multiset', values: ['80', '80', '100', '100'], unit: '°' })
    for (const input of ['80°,100°,80°,100°', '80°, 100°, 80°, 100°', '100°;80°;100°;80°', '80, 100, 80, 100']) {
      expect(status(input, angles), input).toBe('bateu')
    }
    expect(status('80°,100°,80°', angles)).toBe('nao-bateu')
    expect(status('80,100,80,100', angles), 'vírgulas coladas sem grau: ambíguo').toBe('manual')
  })
})

describe('expressão: equivalência conservadora', () => {
  const area = item({ type: 'expression', value: '3 + 2√7 cm²' })
  it('parênteses que embrulham tudo e a grafia da unidade não mudam a resposta', () => {
    for (const input of ['3 + 2√7 cm²', '(3 + 2√7) cm²', '(3+2√7)cm²', '(3+2√7) cm2', '3+2√7 cm^2', '(3 + 2√7 cm²)', '(3+2sqrt(7)) cm²']) {
      expect(status(input, area), input).toBe('bateu')
    }
  })
  it('o que muda a conta continua manual, sem avaliar nada', () => {
    for (const input of ['3 + 2√7', '2√7 + 3 cm²', '(3 + 2)√7 cm²', '3 + (2√7) cm²', '(3) + (2√7) cm²', '3 + 2√6 cm²']) {
      expect(status(input, area), input).toBe('manual')
    }
    const frac = item({ type: 'expression', value: '(√3−1)/2 e (√5+1)/2' })
    expect(status('(√3−1)/2 e (√5+1)/2', frac)).toBe('bateu')
    expect(status('√3−1)/2 e (√5+1', frac)).toBe('manual')
  })
})

describe('contrato: show com variável', () => {
  it('um item com var x e valor 66 aceita show "x=66" (o show é conferido no contexto do item)', () => {
    const ok = validateAnswerItems([{ label: 'a', var: 'x', accept: [{ type: 'number', value: '66', show: 'x=66' }] }])
    expect(typeof ok).toBe('object')
    expect(typeof validateAnswerItems([{ label: 'a', var: 'x', accept: [{ type: 'number', value: '66', show: 'x = 66' }] }])).toBe('object')
    // outra variável, ou variável num item que não a declara, ou valor diferente: recusado
    expect(typeof validateAnswerItems([{ label: 'a', var: 'x', accept: [{ type: 'number', value: '66', show: 'y=66' }] }])).toBe('string')
    expect(typeof validateAnswerItems([{ label: 'a', accept: [{ type: 'number', value: '66', show: 'x=66' }] }])).toBe('string')
    expect(typeof validateAnswerItems([{ label: 'a', var: 'x', accept: [{ type: 'number', value: '66', show: 'x=67' }] }])).toBe('string')
    expect(typeof validateAnswerItems([{ label: 'a', var: 'y', accept: [{ type: 'set', values: ['8', '16'], show: 'y = 8 ou y = 16' }] }])).toBe('object')
  })
})

describe('escapes compostos: valide todos os valores antes de concluir "manual válido"', () => {
  const filled = (input: string, it: AnswerItem) => isFilled(checkItem(input, it))
  const wantInvalid = (input: string, it: AnswerItem) => {
    const result = checkItem(input, it)
    expect(result.status, input).toBe('manual')
    expect(result.status === 'manual' && result.valid, `${JSON.stringify(input)} tem um valor ilegível`).toBe(false)
    expect(isFilled(result), input).toBe(false)
  }

  it('um valor ilegível em qualquer posição invalida a entrada, mesmo depois de um grau ou de uma variável alheia', () => {
    for (const input of ['8°;xyz', '8°, 16 e ??', '8°;1x', 'z=8;xyz', 'z=8 e y=??', 'y=8;xyz', '8°; ??; 16', 'z=8; 16; xyz', '8°;']) wantInvalid(input, c)
    // a ordem não importa: o ilegível pode vir antes
    for (const input of ['xyz;8°', '??, z=8', 'xyz e 8°']) wantInvalid(input, c)
    // o valor ilegível também não é mascarado no multiset e no conjunto com grau
    const angles = item({ type: 'multiset', values: ['80', '80', '100', '100'], unit: '°' })
    for (const input of ['z=80; xyz; 100; 100', '80; 80; 100; 1x0']) wantInvalid(input, angles)
  })

  it('todas as tuplas precisam ser bem formadas: uma ilegível adiante invalida, mesmo depois de grau ou variável alheia', () => {
    for (const input of ['(8°,32,48) ou (xyz)', '(z=8,32,48) ou (16,40,xyz)', '(8,32,48) ou (16,40)x', '(8°,32,48) ou (16°,40,??)', '(8,32,48) ou ()']) wantInvalid(input, c)
    // controle: com todas as tuplas lidas, o grau continua sendo uma resposta bem formada, só que num item sem grau
    for (const input of ['(8°;32;48) ou (16;40;56)', '(z=8,32,48) ou (16,40,56)']) {
      expect(filled(input, c), input).toBe(true)
      expect(status(input, c), input).toBe('manual')
    }
  })

  it('o que foi lido por inteiro continua sendo uma resposta bem formada', () => {
    for (const input of ['8° e 16', '8°; 16°', 'z=8; w=16', 'z=8 e 16']) {
      const result = checkItem(input, c)
      expect(result.status, input).toBe('manual')
      expect(isFilled(result), input).toBe(true)
    }
    expect(status('y=8; y=16', c)).toBe('bateu')
    expect(status('8°; 16°', item({ type: 'set', values: ['8', '16'], unit: '°' }))).toBe('bateu')
  })

  it('dígitos separados por espaço não se juntam: 6 6 não é 66, 7^12 34 não é 7^1234', () => {
    const fiftyFive = item({ type: 'expression', value: '66' })
    for (const input of ['6 6', '5  5', '5 5', '5\t5', '6 6 ', '67 6', '6 65']) {
      expect(status(input, fiftyFive), JSON.stringify(input)).toBe('manual')
      expect(filled(input, fiftyFive), JSON.stringify(input)).toBe(false)
    }
    const power = item({ type: 'expression', value: '7^1234' })
    for (const input of ['7^12 34', '7^1 234', '7 ^ 12 34', '7^1234 8']) {
      expect(status(input, power), input).toBe('manual')
      expect(filled(input, power), input).toBe(false)
    }
    // outra expressão, mas bem formada por inteiro: não bate e conta como resposta
    expect(status('77^1234', power)).toBe('manual')
    expect(filled('77^1234', power)).toBe(true)
    const range = item({ type: 'expression', value: '1000 ≤ n ≤ 2000' })
    for (const input of ['10 00 ≤ n ≤ 2000', '1000 ≤ n ≤ 2 000', '1000 ≤ n ≤ 20 00']) {
      expect(status(input, range), input).toBe('manual')
      expect(filled(input, range), input).toBe(false)
    }
    // o espaço que não separa dígitos continua sem importar
    for (const input of ['7 ^ 1234', ' 7^1234 ', '7 ^1234']) expect(status(input, power), input).toBe('bateu')
    expect(status('1000 <= n <= 2000', range)).toBe('bateu')
    expect(status('3 + 2 √7 cm²', item({ type: 'expression', value: '3 + 2√7 cm²' }))).toBe('bateu')
  })

  it('a gramática não junta fatores numéricos: 6 6 não é 6·6, mas 2√2, 3(4) e 2x valem', () => {
    expect(isWellFormedExpression('6 6', '66')).toBe(false)
    expect(isWellFormedExpression('2 3', '6')).toBe(false)
    expect(isWellFormedExpression('3 (4)', '12')).toBe(true)
    expect(isWellFormedExpression('2√2', '√2')).toBe(true)
    expect(isWellFormedExpression('2 √7', '√2')).toBe(true)
    expect(isWellFormedExpression('2x', 'x')).toBe(true)
    expect(isWellFormedExpression('5!/2^3', '5!/2^3')).toBe(true)
    expect(isWellFormedExpression('6 6', '66')).toBe(false)
  })

  it('número, conjunto e unidades legítimos seguem iguais: vírgula decimal, 24 cm², multiset', () => {
    expect(status('8,0 e 16,0', c)).toBe('bateu')
    expect(status('x = 66', a)).toBe('bateu')
    expect(status('0,0024 m²', item({ type: 'number', value: '24', unit: 'cm²' }))).toBe('bateu')
    expect(status('80°,100°,80°,100°', item({ type: 'multiset', values: ['80', '80', '100', '100'], unit: '°' }))).toBe('bateu')
    for (const input of ['6 6', 'x = 6 6', '6°6', '5 ,5']) expect(filled(input, a) && status(input, a) !== 'nao-bateu', input).toBe(false)
  })
})

describe('expressões: uma leitura léxica e sintática inteira, antes da igualdade (tokens não nascem juntando partes com espaço)', () => {
  const power = item({ type: 'expression', value: '7^1234' })
  const root = item({ type: 'expression', value: '√10' })
  const range = item({ type: 'expression', value: '1000 ≤ n ≤ 2000' })
  const filled = (input: string, it: AnswerItem) => isFilled(checkItem(input, it))

  it('o espaço nunca junta pedaços: "* *" não é "**", "s q r t(10)" não é "sqrt(10)"', () => {
    for (const input of ['7* *1234', '7 * * 1234', '7*  *1234', '7 ** * 1234']) {
      expect(status(input, power), JSON.stringify(input)).toBe('manual')
      expect(filled(input, power), JSON.stringify(input)).toBe(false)
    }
    for (const input of ['s q r t(10)', 's qrt(10)', 'sq rt(10)', 'sqr t(10)', 'r a i z(10)', 'ra iz(10)', 'sqrt(1 0)']) {
      expect(status(input, root), input).toBe('manual')
      expect(filled(input, root), input).toBe(false)
    }
    for (const input of ['1000 < = n ≤ 2000', '1000 ≤ n > = 2000', '1000 ≤ n ≤ 2 000', '10 00 ≤ n ≤ 2000']) {
      expect(status(input, range), input).toBe('manual')
      expect(filled(input, range), input).toBe(false)
    }
    const area = item({ type: 'expression', value: '1 + 2√5 cm²' })
    for (const input of ['1 + 2√5 c m²', '1 + 2√5 cm 2', '1 + 2√5 cm ²', '1 + 2√5 c m 2']) {
      expect(status(input, area), input).toBe('manual')
      expect(filled(input, area), input).toBe(false)
    }
  })

  it('o espaço entre tokens inteiros continua sem importar', () => {
    for (const input of ['7 ** 1234', '7**1234', ' 7 ^ 1234 ', '7 ^1234', '7^ 1234']) expect(status(input, power), input).toBe('bateu')
    for (const input of ['sqrt (10)', 'sqrt( 10 )', '√ 10', 'raiz(10)', '√(10)', '√ ( 10 )']) expect(status(input, root), input).toBe('bateu')
    for (const input of ['1000 <= n <= 2000', '1000≤n≤2000', ' 1000 ≤ n ≤ 2000 ']) expect(status(input, range), input).toBe('bateu')
    for (const input of ['1 + 2√5 cm²', '1+2√5cm2', '1 + 2√5 cm^2', '(1 + 2√5) cm²']) expect(status(input, area0), input).toBe('bateu')
  })
  const area0 = item({ type: 'expression', value: '1 + 2√5 cm²' })

  it('radicando e parênteses só aceitam uma conta: sem relação nem lista', () => {
    for (const input of ['√(1=2)', '√(1, 2)', '√(1 e 2)', '√(1 ou 2)', '√(1; 2)', '√(1<2)', 'sqrt(1=2)', 'sqrt(1, 2)', '√((1=2))', '(1=2)', '(1, 2)', '(1 e 2)']) {
      expect(status(input, root), input).toBe('manual')
      expect(filled(input, root), input).toBe(false)
    }
    // dentro dos parênteses a relação também não vale onde a resposta cadastrada a tem no nível de cima
    expect(filled('√(1≤2)', range)).toBe(false)
    expect(filled('(1000 ≤ n) ≤ 2000', range)).toBe(false)
    // relação e lista só existem onde a resposta cadastrada as tem
    expect(filled('1=2', root)).toBe(false)
    expect(filled('1, 2', root)).toBe(false)
    expect(filled('1, 2', power)).toBe(false)
    expect(filled('1 e 2', power)).toBe(false)
    for (const input of ['√(2+1)', '√(10)', '√(1+2*3)', '√((1+2))', '√(10)!']) expect(filled(input, root), input).toBe(true)
    expect(status('√(10)', root)).toBe('bateu')
  })

  it('a mesma leitura vale para igual e divergente: 7^1233, 7**1233 e 7**1234', () => {
    expect([status('7^1234', power), status('7**1234', power)]).toEqual(['bateu', 'bateu'])
    for (const input of ['7^1233', '7**1233', '7 ** 1233', '8**1234', '7**1235']) {
      expect(status(input, power), input).toBe('manual')
      expect(filled(input, power), input).toBe(true)
    }
  })

  it('o grau tem a mesma leitura com e sem ele: 30°,60°,240/8°,90° e 30,60,240/8,90', () => {
    const angles = item({ type: 'expression', value: '10°, 20°, 30° e 40°' })
    for (const input of ['30°,60°,240/8°,90°', '30,60,240/8,90', '30°, 60°, 240/8°, 90°', '30° e 60°', '10, 20, 30 e 40', '10°, 20°, 30° e 40°']) {
      expect(filled(input, angles), input).toBe(true)
    }
    expect(status('10°, 20°, 30° e 40°', angles)).toBe('bateu')
    expect(status('10°,20°,30°e40°', angles)).toBe('bateu')
    for (const input of ['30°,60°,240/8°,90°°', '10°°', '°30', '30°°, 60', '6°6', '30° 60°']) expect(filled(input, angles), input).toBe(false)
  })

  it('o schema usa a mesma leitura: show e value precisam ser expressões bem formadas e iguais', () => {
    const shown = (value: string, show: string) => validateAnswerItems([{ label: 'a', accept: [{ type: 'expression', value, show }] }])
    for (const bad of ['7* *1234', '7 * * 1234', '7^1 234', '7^1233', '7^1234 ^', '√(1=2)']) expect(typeof shown('7^1234', bad), bad).toBe('string')
    for (const good of ['7**1234', '7 ^ 1234', '7^1234']) expect(typeof shown('7^1234', good), good).toBe('object')
    expect(typeof shown('√10', 's q r t(10)')).toBe('string')
    expect(typeof shown('√10', 'sqrt(10)')).toBe('object')
    const valued = (value: string) => validateAnswerItems([{ label: 'a', accept: [{ type: 'expression', value }] }])
    for (const bad of ['√(1=2)', '√(1, 2)', '7* *1234', '!!!1!!!', '1 +', '6 6', '(1', '7^1 234']) expect(typeof valued(bad), bad).toBe('string')
    for (const good of ['7^1234', '7**1234', '√10', '3 + 2√7 cm²', '(√3−1)/2 e (√5+1)/2', '1000 ≤ n ≤ 2000', '10°, 20°, 30° e 40°', '5!/2^3', 'h = a + b']) expect(typeof valued(good), good).toBe('object')
  })

  it('propriedade: bater, ser resposta bem formada e o schema decidem pela mesma leitura (entradas geradas)', () => {
    const specs = ['7^1234', '√10', '1000 ≤ n ≤ 2000', '10°, 20°, 30° e 40°', '3 + 2√7 cm²', '(√3−1)/2 e (√5+1)/2']
    const alphabet = ['0', '1', '2', '3', '4', '5', '8', ' ', ' ', '*', '*', '^', '(', ')', '√', 's', 'q', 'r', 't', 'e', '=', '<', '≤', ',', ';', '°', '!', '-', '+', '/', 'c', 'm', '²', 'n', 'u']
    let seed = 12345
    const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
    const generated: string[] = []
    for (let i = 0; i < 4000; i++) generated.push(Array.from({ length: 1 + Math.floor(next() * 12) }, () => alphabet[Math.floor(next() * alphabet.length)]).join(''))
    for (const value of specs) {
      const spec = item({ type: 'expression', value })
      const samples = [...generated, value, value.replace(/ /g, ''), value.replace(/\^/g, '**')]
      for (const input of samples) {
        const result = checkItem(input, spec)
        const wellFormed = isWellFormedExpression(input, value)
        // 1. quem bate é bem formado; 2. ser resposta preenchida é exatamente ser bem formado (expressão só bate ou fica manual)
        if (result.status === 'bateu') expect(wellFormed, `${value} ← ${JSON.stringify(input)}`).toBe(true)
        expect(isFilled(result), `${value} ← ${JSON.stringify(input)}`).toBe(wellFormed)
        // 3. o schema aceita como `show` exatamente o que bate
        if (input.trim() && input === input.trim() && input.length <= 60) {
          const accepted = typeof validateAnswerItems([{ label: 'a', accept: [{ type: 'expression', value, show: input }] }]) === 'object'
          expect(accepted, `${value} show ${JSON.stringify(input)}`).toBe(result.status === 'bateu')
        }
      }
    }
  })
})

describe('pontuação final de frase: um ponto no fim é aceito, sem afrouxar o léxico', () => {
  const area = item({ type: 'expression', value: '1 + 2√5 cm²' })
  const root = item({ type: 'expression', value: '√10' })
  const power = item({ type: 'expression', value: '7^1234' })
  const filled = (input: string, it: AnswerItem) => isFilled(checkItem(input, it))

  it('√10., 7^1234. e (1+2√5) cm². batem como sem o ponto', () => {
    for (const [input, it] of [['√10.', root], ['√10 .', root], ['7^1234.', power], ['7 ^ 1234 .', power], ['(1+2√5) cm².', area], ['1 + 2√5 cm².', area], ['1+2√5cm2.', area]] as const) {
      expect(status(input, it), input).toBe('bateu')
    }
  })

  it('dois pontos, ponto no meio ou ponto sozinho continuam inválidos; o ponto não vira decimal novo', () => {
    for (const [input, it] of [['√10..', root], ['√10. .', root], ['.√10', root], ['.', root], ['√1.0', root], ['7^1234..', power], ['7^12.34', power], ['(1+2√5). cm²', area], ['1 + 2√5 cm².', root]] as const) {
      expect(status(input, it), input).not.toBe('bateu')
    }
    for (const [input, it] of [['√10..', root], ['√10. .', root], ['.√10', root], ['.', root], ['7^1234..', power], ['(1+2√5). cm²', area]] as const) {
      expect(filled(input, it), input).toBe(false)
    }
    // um decimal continua decimal: 13.5 não é 13 com ponto final
    expect(status('√10.5', root)).toBe('manual')
    expect(filled('√10.5', root)).toBe(true)
    expect(status('√10.5.', root)).toBe('manual')
  })

  it('número, lista e o schema com ponto final seguem a mesma leitura', () => {
    expect([status('66.', a), status('x = 66.', a), status('66..', a)]).toEqual(['bateu', 'bateu', 'manual'])
    expect(isFilled(checkItem('66..', a))).toBe(false)
    expect([status('8 e 16.', c), status('8 e 16..', c)]).toEqual(['bateu', 'manual'])
    const shown = (show: string) => validateAnswerItems([{ label: 'a', accept: [{ type: 'expression', value: '√10', show }] }])
    expect(typeof shown('√10.')).toBe('object')
    expect(typeof shown('√10..')).toBe('string')
    expect(typeof validateAnswerItems([{ label: 'a', accept: [{ type: 'expression', value: '√10..' }] }])).toBe('string')
  })

  it('propriedade com ponto no alfabeto: bater, preencher e o schema seguem a mesma leitura', () => {
    const alphabet = ['1', '3', '2', '8', '0', '4', '.', '.', ' ', '√', '^', '*', '(', ')', '+', 'c', 'm', '²', ',', 'e']
    let seed = 777
    const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
    for (const value of ['√10', '7^1234', '1 + 2√5 cm²', '1000 ≤ n ≤ 2000']) {
      const spec = item({ type: 'expression', value })
      for (let i = 0; i < 3000; i++) {
        const input = Array.from({ length: 1 + Math.floor(next() * 10) }, () => alphabet[Math.floor(next() * alphabet.length)]).join('')
        const result = checkItem(input, spec)
        const wellFormed = isWellFormedExpression(input, value)
        if (result.status === 'bateu') expect(wellFormed, `${value} ← ${JSON.stringify(input)}`).toBe(true)
        expect(isFilled(result), `${value} ← ${JSON.stringify(input)}`).toBe(wellFormed)
        // nunca mais de um ponto final é tolerado
        if (/\.\s*\.\s*$/.test(input)) expect(result.status, input).not.toBe('bateu')
        if (input.trim() && input === input.trim()) {
          const accepted = typeof validateAnswerItems([{ label: 'a', accept: [{ type: 'expression', value, show: input }] }]) === 'object'
          expect(accepted, `${value} show ${JSON.stringify(input)}`).toBe(result.status === 'bateu')
        }
      }
    }
  })
})

describe('notação científica em item numérico: manual honesto, nunca "Não bateu" falso', () => {
  it('660e-1, 6,6E1 e 66e0 (que valem 66) não viram lista nem "Não bateu"', () => {
    for (const input of ['660e-1', '6.6e1', '6,6E1', '66e0', '660E-1', '6.6e+1', 'x = 660e-1', '660e-1.', '+660e-1']) {
      const result = checkItem(input, a)
      expect(result.status, input).toBe('manual')
      expect(result.status === 'manual' && result.reason, input).toMatch(/Notação científica/)
      expect(isFilled(result), input).toBe(false)
    }
    // com espaços, "66 e 1" é a lista 66 e 1 (dois valores): continua não sendo um número só
    expect(status('66 e 1', a)).toBe('nao-bateu')
    expect(status('66', a)).toBe('bateu')
  })

  it('no conjunto, "8e16" segue sendo 8 e 16 (forma aprovada); uma leitura científica nunca seria um conjunto de dois valores', () => {
    expect(status('8e16', c)).toBe('bateu')
    // com sinal no expoente, a leitura científica é provável: manual, sem julgar
    expect(status('8e-1', c)).toBe('manual')
    // na expressão, a notação científica não é parte da gramática
    expect(status('660e-1', item({ type: 'expression', value: '66' }))).toBe('manual')
  })
})

describe('guarda científica lexicalmente consistente: variantes Unicode do sinal antes da guarda', () => {
  it('660e−1 (U+2212), 660e–1 e 6,6E−1 ficam manuais e não contam como resposta, como 660e-1', () => {
    for (const input of ['660e-1', '660e−1', '660e–1', '660e—1', '660E−1', '6,6E−1', 'x = 660e−1', '660e−1.', '−6,6e−1', '6,6e＋1']) {
      const result = checkItem(input, a)
      expect(result.status, input).toBe('manual')
      expect(isFilled(result), input).toBe(false)
      expect(result.status === 'manual' && result.reason, input).not.toMatch(/extenso/)
    }
    for (const input of ['660e−1', '660e–1', '6,6E−1']) {
      const result = checkItem(input, a)
      expect(result.status === 'manual' && result.reason, input).toMatch(/Notação científica não é lida/)
    }
    // a mensagem não usa um exemplo que seja a resposta do item
    const message = checkItem('660e−1', a)
    expect(message.status === 'manual' && message.reason).not.toMatch(/\b66\b|660e/)
  })

  it('com espaço, o "e" continua separador de lista; no conjunto, 8e16 continua sendo 8 e 16', () => {
    // expoente com sinal, mesmo com espaços, se lê como notação científica: manual
    expect(status('66 e −1', a)).toBe('manual')
    expect(status('66 e 1', a)).toBe('nao-bateu')
    expect(status('8e16', c)).toBe('bateu')
    expect(status('8 e 16', c)).toBe('bateu')
    // uma leitura científica nunca seria um conjunto de dois valores
    expect(status('8e−1', c)).toBe('manual')
  })

  it('o schema não aceita notação científica como show de um número', () => {
    for (const show of ['660e-1', '660e−1', '6,6E1']) {
      expect(typeof validateAnswerItems([{ label: 'a', accept: [{ type: 'number', value: '66', show }] }]), show).toBe('string')
    }
    expect(typeof validateAnswerItems([{ label: 'a', accept: [{ type: 'number', value: '66', show: '66' }] }])).toBe('object')
  })
})

describe('guarda científica por lexema: vale com qualquer sinal, grau, unidade, prefixo ou pontuação em volta', () => {
  const mantissas = ['660', '6,6', '6.6', '66', '3']
  const es = ['e', 'E']
  const signs = ['-', '−', '–', '—', '+', '', ' -', '- ', ' − ']
  const exps = ['1', '0']
  const suffixes = ['', '°', ' °', 'º', '.', '.°', '°.', ' cm', ' cm²', '%']
  const prefixes = ['', 'x=', 'x = ', 'X = ', 'd=']
  const all: string[] = []
  for (const m of mantissas) for (const e of es) for (const sg of signs) for (const ex of exps) for (const sf of suffixes) for (const pf of prefixes) all.push(`${pf}${m}${e}${sg}${ex}${sf}`)

  it('item de número (x = 66), de ângulo (30°) e de área (24 cm²): toda combinação fica manual e não conta como resposta', () => {
    const angle = item({ type: 'number', value: '30', unit: '°' })
    const area = item({ type: 'number', value: '24', unit: 'cm²' })
    for (const it of [a, angle, area]) {
      for (const input of all) {
        const result = checkItem(input, it)
        expect(result.status, input).toBe('manual')
        expect(isFilled(result), input).toBe(false)
      }
    }
    for (const input of ['3e1°', '3E1 °', '3e1º', '3e+1°', '4e1°', '3e1°.']) expect(checkItem(input, angle), input).toMatchObject({ status: 'manual', valid: false })
  })

  it('conjunto: a parte científica junto de outras partes é ambígua (manual); "8e16" sozinho continua sendo 8 e 16', () => {
    for (const input of ['8e0 e 16', '8 ou 1.6e1', '1,4e1 e 8', '8; 1.4E1', 'y = 8e0 ou y = 16', '8e0, 16', '16 e 8e0°', '8e−1', '8 e −1', '8e16 e 16']) {
      const result = checkItem(input, c)
      expect(result.status, input).toBe('manual')
      expect(isFilled(result), input).toBe(false)
    }
    for (const input of ['8e16', '8E16', '8e16.', ' 8e16 ', '16e8']) expect(status(input, c), input).toBe('bateu')
    expect(status('8e17', c)).toBe('nao-bateu')
  })

  it('lista com repetição e tupla: nenhuma parte científica é lida como lista', () => {
    const angles = item({ type: 'multiset', values: ['80', '80', '100', '100'], unit: '°' })
    for (const input of ['8e1°,100°,80°,100°', '80e0, 80, 100, 100', '80°; 80°; 1e2°; 100°', '8e1, 8e1, 1e2, 1e2']) {
      const result = checkItem(input, angles)
      expect(result.status, input).toBe('manual')
      expect(isFilled(result), input).toBe(false)
    }
    for (const input of ['(5e1,3)', '(8,32,48) ou (1.6e1,40,56)', '(8e0;32;48) e (16;40;56)', '(8,32,48) ou (16,40,4.9e1)']) {
      const result = checkItem(input, c)
      expect(result.status, input).toBe('manual')
      expect(isFilled(result), input).toBe(false)
    }
    expect(status('80°,100°,80°,100°', angles)).toBe('bateu')
  })

  it('expressão, validade e schema leem igual: a parte científica nunca é uma expressão', () => {
    const fiftyFive = item({ type: 'expression', value: '66' })
    for (const input of ['660e-1', '660e−1°', '6,6E1', '660 e −1', '2^8e1', '√1.0e1']) {
      expect(checkItem(input, fiftyFive), input).toMatchObject({ status: 'manual', valid: false })
      expect(isWellFormedExpression(input, '66'), input).toBe(false)
    }
    const shown = (spec: object) => validateAnswerItems([{ label: 'a', accept: [spec] }])
    for (const show of ['660e-1°', '660e−1', '6,6e1°']) expect(typeof shown({ type: 'number', value: '66', show }), show).toBe('string')
    expect(typeof shown({ type: 'number', value: '30', unit: '°', show: '3e1°' })).toBe('string')
    expect(typeof shown({ type: 'expression', value: '6.6e1' })).toBe('string')
    // a forma aprovada continua aceita como show de conjunto, porque bate
    expect(typeof shown({ type: 'set', values: ['8', '16'], show: '8e16' })).toBe('object')
    expect(typeof shown({ type: 'set', values: ['8', '16'], show: '8e0 e 16' })).toBe('string')
  })

  it('o "e" de lista continua: com espaço e sem sinal, "66 e 1" e "8 e 16" são listas', () => {
    expect(status('66 e 1', a)).toBe('nao-bateu')
    expect(status('8 e 16', c)).toBe('bateu')
    expect(status('8ou16', c)).toBe('bateu')
    expect(status('8,0 e 16,0', c)).toBe('bateu')
  })
})
