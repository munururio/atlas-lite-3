import { describe, expect, it } from 'vitest'
import {
  checkItem,
  formatItemAnswer,
  itemsOf,
  legacyAccept,
  validateAnswerItems,
  type AnswerItem,
  type AnswerSpec,
} from './answerItems'

const item = (...accept: AnswerSpec[]): AnswerItem => ({ accept })
const status = (input: string, it: AnswerItem) => checkItem(input, it).status

// Três itens de um problema inventado (respostas fictícias: x = 66, d = 8, y = 8 ou 16).
const a = item({ type: 'number', value: '66' })
const b = item({ type: 'number', value: '8' })
const c = item(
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

  it('grau é só o símbolo, opcional como sempre foi', () => {
    expect(status('60', n('60', '°'))).toBe('bateu')
    expect(status('60°', n('60', '°'))).toBe('bateu')
    expect(status('60 graus', n('60', '°'))).toBe('bateu')
    expect(status(' 50 ° ', n('50'))).toBe('bateu')
    expect(status('60 cm', n('60', '°')), 'sem conversão entre grau e comprimento').toBe('manual')
    expect(status('66 cm', n('66')), 'unidade onde o banco não pede nenhuma').toBe('manual')
  })
})

describe('conversões de unidade suportadas, sem falso "Não bateu"', () => {
  const n = (value: string, unit?: Extract<AnswerSpec, { type: 'number' }>['unit']) => item({ type: 'number', value, ...(unit && { unit }) })

  it('percentual e razão: 6,25% é 1/16', () => {
    const sixteenth = n('1/16')
    for (const input of ['6,25%', '6.25 %', '6,250%', '0,0625']) expect(status(input, sixteenth), input).toBe('bateu')
    expect(status('1/16', sixteenth)).toBe('bateu')
    expect(status('6,26%', sixteenth)).toBe('nao-bateu')
    expect(status('50%', sixteenth)).toBe('nao-bateu')
    // o mesmo número da razão com um % a mais (0,0625%) pode ser só o % sobrando: não dá para julgar
    expect(status('0,0625%', sixteenth)).toBe('manual')
    expect(status('1/16%', sixteenth)).toBe('manual')
    const half = n('1/2')
    expect(status('0,5%', half)).toBe('manual')
    expect(status('1/2 %', half)).toBe('manual')
    expect(status('0,25%', half)).toBe('nao-bateu')
    const fiftyFive = n('66')
    expect(status('66%', fiftyFive), 'o número bate, a unidade não era esperada').toBe('manual')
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
    const angles = s('80', '100')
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
    expect(formatItemAnswer(proof)).toMatch(/demonstração/)
  })
})

describe('resposta antiga, escrita como um texto só', () => {
  it('lê o que é claro e deixa o resto para conferência manual', () => {
    expect(legacyAccept('0125')).toEqual([{ type: 'number', value: '125' }])
    expect(legacyAccept('60°')).toEqual([{ type: 'number', value: '60', unit: '°' }])
    expect(legacyAccept('24 cm²')).toEqual([{ type: 'number', value: '24', unit: 'cm²' }])
    expect(legacyAccept('1/3')).toEqual([{ type: 'number', value: '1/3' }])
    expect(legacyAccept('1.234.567')).toEqual([{ type: 'number', value: '1234567' }])
    expect(legacyAccept('50° ou 1.234.567')).toEqual([{ type: 'set', values: ['50', '1234567'] }])
    expect(legacyAccept('Impossível')).toEqual([{ type: 'text', value: 'Impossível' }])
    expect(legacyAccept('Não é possível')).toEqual([{ type: 'text', value: 'Não é possível' }])
    for (const answer of ['2√2/3', '5^321', '5!/2^3', '1000 ≤ n ≤ 2000', 'h = a + b', '10°, 20°, 30° e 40°', '1 + 2√5 cm²', '(√3−1)/2 e (√5+1)/2']) {
      expect(legacyAccept(answer), answer).toEqual([{ type: 'expression', value: answer }])
    }
  })

  it('mantém o que a conferência antiga já fazia, e troca o falso "Não bateu" por conferência manual', () => {
    const one = (answer: string) => itemsOf({ answer })[0]
    expect(status('1 234 567', one('1.234.567'))).toBe('bateu')
    expect(status('40° OU 50 °', one('50 ou 40'))).toBe('bateu')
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
