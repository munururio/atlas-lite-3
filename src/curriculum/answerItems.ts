/*
 * Conferência de resposta por item (a, b, c…), sem IA, sem rede e sem executar a entrada.
 *
 * Cada item do banco diz, em dados, que forma a resposta tem: um número, um conjunto sem ordem, uma lista com
 * repetição, uma lista de tuplas com ordem, uma expressão ou um texto. O comparador só afirma o que consegue saber:
 *  • "bateu": a resposta lida é equivalente a uma das aceitas;
 *  • "nao-bateu": a resposta foi lida com segurança e é diferente (falta valor, sobra valor, outro valor);
 *  • "manual": não deu para comparar com segurança (formato não reconhecido, expressão, texto livre, unidade
 *    faltando, vírgula ambígua, variável de outro item). Nunca vira "Não bateu".
 * Uma resposta "manual" pode ou não ser uma entrada válida (`valid`): só a válida conta como item preenchido.
 *
 * O arquivo evita sintaxe só de TypeScript (enum, parameter properties): `scripts/bank/read.mjs` o lê direto no Node.
 */

export const ANSWER_UNITS = ['°', '%', 'cm', 'm', 'km', 'mm', 'dm', 'cm²', 'm²', 'km²', 'mm²', 'dm²', 'cm³', 'm³', 'dm³', 'mm³', 'km³'] as const
export type AnswerUnit = (typeof ANSWER_UNITS)[number]

/** Número em forma canônica: inteiro, decimal com ponto ou fração `a/b`, sem zeros à esquerda nem agrupamento. */
export type AnswerNumber = string

interface SpecBase {
  /** Como a resposta aparece em "Ver resposta" (padrão: derivado do valor). Precisa bater com a própria forma. */
  show?: string
  /** Condição curta que se aplica só a esta forma (ex.: "contando o térreo"). */
  note?: string
}
/**
 * `percent`: o item é de razão ou probabilidade (valor entre 0 e 1), e o percentual equivalente também vale
 * (6,25% = 1/16). Fora dos itens marcados, um percentual nunca é convertido: vai para conferência manual.
 */
export interface NumberSpec extends SpecBase { type: 'number'; value: AnswerNumber; unit?: AnswerUnit; percent?: true }
/** Conjunto sem ordem e sem repetição: "8 ou 16", "16, 8" e "8 e 16" são a mesma resposta. Faltar ou sobrar valor não vale. */
export interface SetSpec extends SpecBase { type: 'set'; values: AnswerNumber[]; unit?: '°' }
/** Lista sem ordem que conta repetições: 80, 80, 100, 100 não é 80, 100, 100. */
export interface MultisetSpec extends SpecBase { type: 'multiset'; values: AnswerNumber[]; unit?: '°' }
/** Lista de tuplas: a ordem dentro de cada tupla importa; a ordem entre as tuplas, não. Exige parênteses. */
export interface TuplesSpec extends SpecBase { type: 'tuples'; tuples: AnswerNumber[][] }
/** Expressão: só "bate" se for escrita igual (depois de ajustar espaços e sinais); senão, conferência manual. */
export interface ExpressionSpec extends SpecBase { type: 'expression'; value: string }
/** Texto curto: "bate" se igual sem maiúsculas/acentos; senão, conferência manual. */
export interface TextSpec extends SpecBase { type: 'text'; value: string }
export type AnswerSpec = NumberSpec | SetSpec | MultisetSpec | TuplesSpec | ExpressionSpec | TextSpec

export interface AnswerItem {
  /** "a", "b"…; pode faltar só quando o problema tem um item. */
  label?: string
  /** O que se pede, em poucas palavras nossas (ex.: "valor de x"). Nunca o enunciado copiado. */
  ask?: string
  /** A variável do item ("x", "d"…). Só um prefixo "x =" igual a ela é aceito; qualquer outro vai para manual. */
  var?: string
  /** Formas aceitas (qualquer uma). Ausente em item aberto. */
  accept?: AnswerSpec[]
  /** Sem campo: demonstração, construção, texto livre ou item sem resposta cadastrada. O app só mostra a solução e não julga. */
  proof?: true
  /** Em item sem campo: o que dizer no lugar do texto padrão (ex.: uma divergência entre o enunciado e a fonte). */
  note?: string
  /**
   * A resposta cadastrada vem de uma solução oficial que o aviso da questão contesta. O Atlas não a adota como certa: só
   * "bateu" é decidido, e qualquer outra resposta vai para conferência manual (nunca "Não bateu").
   */
  disputed?: true
}

export type ItemCheck =
  | { status: 'vazio' }
  | { status: 'bateu' }
  | { status: 'nao-bateu' }
  | { status: 'manual'; reason: string; valid: boolean }

// ── Racionais exatos ──────────────────────────────────────────────────────

interface Rat { n: bigint; d: bigint }
const abs = (a: bigint) => (a < 0n ? -a : a)
function gcd(a: bigint, b: bigint): bigint {
  a = abs(a)
  b = abs(b)
  while (b) [a, b] = [b, a % b]
  return a
}
function rat(n: bigint, d: bigint): Rat | null {
  if (d === 0n) return null
  if (d < 0n) { n = -n; d = -d }
  const g = gcd(n, d) || 1n
  return { n: n / g, d: d / g }
}
const ratKey = (r: Rat) => `${r.n}/${r.d}`
const CANONICAL = /^-?(?:0|[1-9]\d*)(?:\.\d+|\/[1-9]\d*)?$/

/** Lê um número canônico do banco. */
export function parseCanonical(value: string): Rat | null {
  if (!CANONICAL.test(value)) return null
  const negative = value.startsWith('-')
  const body = negative ? value.slice(1) : value
  let r: Rat | null
  if (body.includes('/')) {
    const [a, b] = body.split('/')
    r = rat(BigInt(a), BigInt(b))
  } else if (body.includes('.')) {
    const [a, b] = body.split('.')
    r = rat(BigInt(a + b), 10n ** BigInt(b.length))
  } else r = rat(BigInt(body), 1n)
  return r && negative ? { n: -r.n, d: r.d } : r
}

const canonicalOf = (r: Rat) => (r.d === 1n ? `${r.n}` : `${r.n}/${r.d}`)

// ── Leitura da resposta digitada ──────────────────────────────────────────

const SPACES = /[\u00a0\u2007\u2009\u202f]/g
const MINUS = /[\u2212\u2013\u2014]/g
const PREFIX = /^([a-zA-Z]{1,2})\s*=\s*([\s\S]*)$/
/**
 * Notação científica (ou algo que se lê como ela): um número seguido de "e" e de um expoente, colado ("660e-1", "6,6E1",
 * "1.6e1") ou com sinal explícito no expoente ("660 e −1", "660e -1"). É um lexema: vale onde quer que apareça, com grau,
 * unidade, prefixo ou ponto em volta, sempre depois da mesma normalização de espaços e sinais da lista. Não é lida em lugar
 * nenhum (fica manual e não conta como resposta) e o "e" dela nunca vira separador de lista.
 */
const SCIENTIFIC_LEXEME = /(?<![\p{L}\d])\d+(?:[.,]\d+)?(?:[eE]\d|\s*[eE]\s*[+-]\s*\d)/u
const looksScientific = (raw: string) => SCIENTIFIC_LEXEME.test(raw.replace(SPACES, ' ').replace(MINUS, '-'))
/** A forma aprovada "8e16" (= 8 e 16) num conjunto: a entrada inteira é um só par colado de inteiros, sem sinal nem unidade. */
const isCompactPair = (raw: string) => /^\d+[eE]\d+$/.test(raw.replace(SPACES, ' ').trim().replace(/\.$/, ''))
/** O grau é só o símbolo do fim do número: "6°6" não é 66. */
const stripDegree = (s: string) => s.replace(/\s*[°º]\s*$/, '')

/** Um número isolado; devolve as leituras possíveis (só "1.234" tem duas: milhar ou decimal). Não aceita prefixo nem unidade. */
function numberReadings(raw: string): Rat[] | null {
  const s = raw.replace(SPACES, ' ').replace(MINUS, '-').trim().replace(/\.$/, '').replace(/^\+/, '').trim()
  let m: RegExpMatchArray | null
  // fração a/b, sem zeros à esquerda e sem decimais (evita confundir com o preenchimento de um grid de 4 dígitos)
  if ((m = s.match(/^(-?)(0|[1-9]\d*)\s*\/\s*([1-9]\d*)$/))) {
    const r = rat(BigInt(m[2]), BigInt(m[3]))
    return r ? [m[1] ? { n: -r.n, d: r.d } : r] : null
  }
  // inteiro isolado (zeros à esquerda valem só aqui: o grid de 4 dígitos)
  if ((m = s.match(/^(-?)(\d+)$/))) return [{ n: BigInt(m[1] + m[2]), d: 1n }]
  const out: Rat[] = []
  // milhares com grupos completos de 3 dígitos, separados por ponto ou espaço
  if ((m = s.match(/^(-?)([1-9]\d{0,2}(?:[. ]\d{3})+)$/))) out.push({ n: BigInt(m[1] + m[2].replace(/[. ]/g, '')), d: 1n })
  // decimal com vírgula ou ponto (a vírgula nunca é milhar)
  if ((m = s.match(/^(-?)(\d+)[.,](\d+)$/))) {
    const r = rat(BigInt(m[2] + m[3]), 10n ** BigInt(m[3].length))
    if (r) out.push(m[1] ? { n: -r.n, d: r.d } : r)
  }
  return out.length ? out : null
}

type Token = { readings: Rat[] } | { error: 'variavel' | 'grau'; valid: boolean } | null

/**
 * Um número com prefixo opcional da variável do item e grau no fim. O prefixo só é aceito se for a variável do item
 * (outro vai para manual, e só conta como resposta se vier com um valor inteiro). O grau só vale se o item pede grau.
 */
function readToken(raw: string, name: string | undefined, allowDegree: boolean): Token {
  const m = raw.trim().match(PREFIX)
  const body = m ? m[2] : raw
  const mismatch = !!m && !(name && m[1].toLowerCase() === name.toLowerCase())
  const degree = /[°º]\s*$/.test(body)
  const readings = numberReadings(degree ? stripDegree(body) : body)
  if (!readings) return mismatch ? { error: 'variavel', valid: false } : null
  if (mismatch) return { error: 'variavel', valid: true }
  return degree && !allowDegree ? { error: 'grau', valid: true } : { readings }
}

const UNIT_ALIASES: Record<string, string> = { 'º': '°', graus: '°', grau: '°', deg: '°' }
function normalizeUnit(raw: string): string {
  let u = raw.toLowerCase().replace(/\s+/g, '').replace('^2', '²').replace('^3', '³')
  u = UNIT_ALIASES[u] ?? u
  const m = u.match(/^(mm|cm|dm|km|m)([23])$/)
  return m ? m[1] + (m[2] === '2' ? '²' : '³') : u
}

/** Separa o número da unidade digitada ("24 cm²", "60°", "24cm2"). */
function splitUnit(raw: string): { number: string; unit?: string } {
  const s = raw.replace(SPACES, ' ').trim()
  const m = s.match(/^(.*?\d)\s*([a-zA-Zµ°º%][a-zA-Zµ°º%²³^0-9]*)$/)
  // só vale como unidade o que o banco conhece; "8ou16" não é "8" com a unidade "ou16"
  return m && (ANSWER_UNITS as readonly string[]).includes(normalizeUnit(m[2])) ? { number: m[1], unit: normalizeUnit(m[2]) } : { number: s }
}

type Outcome = { kind: 'bateu' } | { kind: 'diferente' } | { kind: 'indeterminado'; reason: string; valid: boolean }
const SAME: Outcome = { kind: 'bateu' }
const DIFFERENT: Outcome = { kind: 'diferente' }
/** Entrada que não deu para comparar. `valid`: foi uma resposta bem formada (conta como item preenchido). */
const unreadable = (reason: string, valid = false): Outcome => ({ kind: 'indeterminado', reason, valid })

export const MANUAL_REASONS: Record<string, string> = {
  formato: 'Não consegui ler sua resposta neste formato. Confira na solução.',
  virgula: 'Uma vírgula entre números pode ser decimal ou separador. Separe os valores com “;” ou “e” e confira de novo.',
  unidade: 'O número bate, mas falta a unidade. Confira na solução.',
  conversao: 'Não consigo converter essa unidade com segurança. Confira na solução.',
  grau: 'Este item não pede grau. Escreva só o valor, ou confira na solução.',
  cientifica: 'Notação científica não é lida aqui. Escreva o número só com algarismos, sem a letra e (por exemplo, 1200 em vez de 1,2e3), ou confira na solução.',
  percentual: 'Percentual só vale como alternativa em itens de razão ou probabilidade. Confira na solução.',
  variavel: 'A variável escrita não é a deste item. Confira na solução.',
  comparacao: 'Não consigo comparar este tipo de resposta automaticamente. Confira na solução.',
  contestada: 'O aviso desta questão diz que a solução oficial tem erro: só confirmo quando a resposta bate com o gabarito oficial. Confira na solução.',
}

const isInteger = (value: string) => /^-?\d+$/.test(value)
const BRACKETS: Record<string, string> = { '(': ')', '{': '}', '[': ']' }

function stripOuterBrackets(s: string): string {
  const t = s.trim()
  return t.length > 1 && BRACKETS[t[0]] === t[t.length - 1] && !/[()[\]{}]/.test(t.slice(1, -1)) ? t.slice(1, -1) : t
}

/** "ou" e "e" entre valores valem como separador, mesmo sem espaços ("8ou16"). Não há notação científica aqui. */
const CONNECTOR = /(?<=[\d)°º])\s*(?:ou|e)\s*(?=[\d(+-]|[a-zA-Z]{1,2}\s*=)/gi

/**
 * Parte uma lista em valores. Com separador explícito (`;`, "e", "ou" ou vírgula fora de um decimal), a vírgula dentro de
 * um valor é decimal e é preservada. Só com vírgulas coladas ("16,8"), a vírgula pode ser separador quando o banco
 * espera inteiros e há uma só (ou, nas tuplas, qualquer quantidade); fora disso a leitura é ambígua.
 */
function splitList(raw: string, wantInteger: boolean, bareMany = false): string[] | 'virgula' | null {
  // uma vírgula que não está entre dois dígitos ("80°,100°", "8, 16") é separador; só "16,8" pode ser decimal
  const s = raw.replace(SPACES, ' ').replace(MINUS, '-').trim().replace(CONNECTOR, ';').replace(/(?<!\d),|,(?!\d)/g, ';')
  const explicit = s.includes(';')
  let parts: string[]
  if (explicit) parts = s.split(';')
  else {
    const commas = (s.match(/,/g) ?? []).length
    if (commas === 0 || (commas === 1 && !wantInteger)) parts = [s]
    else if (wantInteger && (commas === 1 || bareMany)) parts = s.split(',')
    else return 'virgula'
  }
  // um separador sobrando ("8;", "8;;16") não é uma lista bem formada
  parts = parts.map((p) => p.trim())
  if (!parts.length || parts.some((p) => !p)) return null
  // Lista de inteiros com decimal fracionário colado a um separador explícito ("8 e 16,8", "(8,32, 48)"): não dá para
  // saber se a vírgula era decimal ou um separador mal escrito. Decimal inteiro ("8,0") é só um inteiro.
  if (wantInteger && explicit) {
    const fractional = (p: string) => {
      const r = numberReadings(stripDegree(p.replace(PREFIX, '$2')))
      return !r || r.every((x) => x.d !== 1n)
    }
    if (parts.some((p) => /\d,\d/.test(p) && fractional(p))) return 'virgula'
  }
  return parts
}

type Keys = { keys: string[] } | { error: 'variavel' | 'grau'; valid: boolean } | 'formato'

function readKeys(parts: string[], wanted: Set<string>, name: string | undefined, allowDegree: boolean): Keys {
  const keys: string[] = []
  let error: { error: 'variavel' | 'grau'; valid: boolean } | undefined
  for (const part of parts) {
    const token = readToken(part, name, allowDegree)
    // um valor ilegível em QUALQUER posição invalida a entrada toda: nenhum token bom antes dele a salva
    if (!token) return 'formato'
    if ('error' in token) {
      error = error ? { error: error.error, valid: error.valid && token.valid } : token
      continue
    }
    keys.push(ratKey(token.readings.find((r) => wanted.has(ratKey(r))) ?? token.readings[0]))
  }
  // grau ou variável de outro item: só vale como resposta bem formada se TODOS os valores foram entendidos
  return error ?? { keys }
}

const keyError = (read: Exclude<Keys, { keys: string[] }>): Outcome => (read === 'formato' ? unreadable('formato') : unreadable(read.error === 'grau' ? 'grau' : 'variavel', read.valid))

const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((k) => b.has(k))
const sameBag = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join('|') === [...b].sort().join('|')

// ── Unidades: só conversões que se fazem com segurança ──────────────────────
//  • comprimento, área e volume métricos (mm, cm, dm, m, km, com ² e ³), na mesma dimensão;
//  • percentual ↔ razão sem unidade, só nos itens marcados `percent` (razão ou probabilidade).
// Qualquer outra combinação não é convertida: ou é incompatível de forma certa (cm contra cm²) ou vai para conferência manual.

const ratMul = (a: Rat, b: Rat): Rat => rat(a.n * b.n, a.d * b.d) as Rat
const ratDiv = (a: Rat, b: Rat): Rat => rat(a.n * b.d, a.d * b.n) as Rat
const ratPow = (a: Rat, k: number): Rat => ({ n: a.n ** BigInt(k), d: a.d ** BigInt(k) })
const METERS: Record<string, Rat> = { mm: { n: 1n, d: 1000n }, cm: { n: 1n, d: 100n }, dm: { n: 1n, d: 10n }, m: { n: 1n, d: 1n }, km: { n: 1000n, d: 1n } }
const POWERS: Record<string, number> = { '': 1, '²': 2, '³': 3 }

/** Medida métrica: a unidade em metros (elevada à potência) e a potência. Outras unidades: indefinido. */
function metric(unit: string): { power: number; factor: Rat } | undefined {
  const m = unit.match(/^(mm|cm|dm|km|m)([²³]?)$/)
  return m ? { power: POWERS[m[2]], factor: ratPow(METERS[m[1]], POWERS[m[2]]) } : undefined
}
const sameValue = (readings: Rat[], expected: Rat) => readings.some((r) => ratKey(r) === ratKey(expected))
const HUNDRED: Rat = { n: 100n, d: 1n }

function checkNumber(input: string, spec: NumberSpec, name: string | undefined): Outcome {
  const expected = parseCanonical(spec.value)
  if (!expected) return unreadable('comparacao')
  if (looksScientific(input)) return unreadable('cientifica')
  const prefix = input.trim().match(PREFIX)
  const mismatch = !!prefix && !(name && prefix[1].toLowerCase() === name.toLowerCase())
  const { number, unit } = splitUnit(prefix ? prefix[2] : input)
  const readings = numberReadings(number)
  // outra variável que não a do item nunca é descartada em silêncio; só conta como resposta com um valor inteiro
  if (mismatch) return unreadable('variavel', !!readings)
  if (!readings) {
    // uma lista com vários valores nunca é um número só
    const parts = splitList(input, false)
    if (Array.isArray(parts) && parts.length > 1) {
      const read = readKeys(parts, new Set(), name, true)
      if (typeof read === 'object' && 'keys' in read && new Set(read.keys).size > 1) return DIFFERENT
    }
    return unreadable('formato')
  }
  const wanted = spec.unit
  const equal = sameValue(readings, expected)

  if (!wanted) {
    if (unit === undefined) return equal ? SAME : DIFFERENT
    // um item sem grau não recebe grau: 66° não é 66 (a questão não é de ângulo)
    if (unit === '°') return unreadable('grau', true)
    if (unit === '%') {
      // 6,25% é a razão 1/16, mas só nos itens de razão ou probabilidade; numa contagem, 6600% não é 66
      if (!spec.percent) return unreadable('percentual', true)
      if (sameValue(readings.map((r) => ratDiv(r, HUNDRED)), expected)) return SAME
      // o mesmo número da razão com um % a mais pode ser só o % sobrando: não dá para julgar
      return equal ? unreadable('percentual', true) : DIFFERENT
    }
    return unreadable('conversao', true)
  }

  // item de ângulo: o símbolo de grau é opcional
  if (wanted === '°') return unit === undefined || unit === '°' ? (equal ? SAME : DIFFERENT) : unreadable('conversao', true)

  // sem unidade onde o banco pede uma: se o número bate em qualquer unidade possível, falta a unidade (manual); senão, é outro valor
  if (unit === undefined) {
    const target = metric(wanted)
    const suffix = wanted.replace(/^[a-z]+/, '')
    const possible = wanted === '%'
      ? [expected, ratDiv(expected, HUNDRED)]
      : target ? Object.keys(METERS).map((u) => ratMul(expected, ratDiv(target.factor, metric(u + suffix)!.factor))) : [expected]
    return possible.some((candidate) => sameValue(readings, candidate)) ? unreadable('unidade', true) : DIFFERENT
  }

  if (wanted === '%') return unit === '%' ? (equal ? SAME : DIFFERENT) : unreadable('conversao', true)
  const target = metric(wanted)
  const given = metric(unit)
  // percentual ou grau onde o banco pede uma medida (ou o contrário): sem conversão suportada
  if (!target || !given) return unreadable('conversao', true)
  // comprimento contra área ou volume nunca são a mesma grandeza
  if (given.power !== target.power) return DIFFERENT
  const converted = readings.map((r) => ratMul(r, ratDiv(given.factor, target.factor)))
  return sameValue(converted, expected) ? SAME : DIFFERENT
}

function checkList(input: string, values: string[], bag: boolean, name: string | undefined, degree: boolean): Outcome {
  // "8e16" sozinho é a lista 8 e 16 (aprovada): a leitura científica daria um valor só, que nunca é um conjunto de dois.
  // Com mais partes ("8e0 e 16", "8 ou 1.6e1"), a leitura é ambígua: manual, sem julgar.
  if (looksScientific(input) && !isCompactPair(input)) return unreadable('cientifica')
  const expected = values.map(parseCanonical)
  if (expected.some((r) => !r)) return unreadable('comparacao')
  const keys = (expected as Rat[]).map(ratKey)
  const parts = splitList(stripOuterBrackets(input), values.every(isInteger))
  if (parts === 'virgula') return unreadable('virgula')
  if (!parts) return unreadable('formato')
  const read = readKeys(parts, new Set(keys), name, degree)
  if (read === 'formato' || 'error' in read) return keyError(read)
  return (bag ? sameBag(read.keys, keys) : sameSet(new Set(read.keys), new Set(keys))) ? SAME : DIFFERENT
}

function checkTuples(input: string, spec: TuplesSpec): Outcome {
  if (looksScientific(input)) return unreadable('cientifica')
  const commaSeparates = spec.tuples.every((t) => t.every(isInteger))
  const parsed: Array<Rat[] | null> = spec.tuples.map((t) => (t.every((v) => parseCanonical(v)) ? t.map((v) => parseCanonical(v) as Rat) : null))
  if (parsed.some((t) => !t)) return unreadable('comparacao')
  const wanted = new Set((parsed as Rat[][]).map((t) => t.map(ratKey).join('|')))
  const tupleWanted = new Set([...wanted].flatMap((t) => t.split('|')))
  const found = [...input.matchAll(/\(([^()]*)\)/g)]
  if (!found.length) return unreadable('formato')
  // fora dos parênteses só cabem conectores entre as tuplas
  const rest = input.replace(/\([^()]*\)/g, '§').replace(SPACES, ' ').trim()
  if (!/^§(?:\s*(?:;|,|ou|e)?\s*§)*$/i.test(rest)) return unreadable('formato')
  const keys: string[] = []
  let error: Exclude<Keys, { keys: string[] } | 'formato'> | undefined
  for (const [, body] of found) {
    const parts = splitList(body, commaSeparates, true)
    if (parts === 'virgula') return unreadable('virgula')
    if (!parts) return unreadable('formato')
    const tuple = readKeys(parts, tupleWanted, undefined, false)
    if (tuple === 'formato') return unreadable('formato')
    if ('error' in tuple) {
      // não conclui pela primeira tupla: uma tupla ilegível adiante invalida a entrada toda
      error = error ? { error: error.error, valid: error.valid && tuple.valid } : tuple
      continue
    }
    keys.push(tuple.keys.join('|'))
  }
  if (error) return keyError(error)
  return sameSet(new Set(keys), wanted) ? SAME : DIFFERENT
}

// ── Expressões: um léxico e uma gramática para tudo ──────────────────────────
// A mesma leitura decide se a resposta bate, se é uma resposta bem formada e se o valor cadastrado (e o seu `show`) é válido.
// Primeiro vem a leitura léxica e sintática INTEIRA; só depois a igualdade. Os tokens são lidos no texto como foi escrito:
// um token de vários caracteres (`**`, `<=`, `sqrt`, `cm²`, um número) tem de estar colado. O espaço nunca junta pedaços
// ("* *" não é `**`, "s q r t(10)" não é `sqrt(10)`, "6 6" não é 66) e nada é avaliado.

const RELATIONS = new Set(['<=', '>=', '<', '>', '=', '≤', '≥', '≠'])
const isConnector = (t: string | undefined) => t === ';' || t === ',' || t === 'ou' || t === 'e'
const isLetter = (t: string | undefined) => !!t && /^[a-zπ]$/.test(t)
const isNumberToken = (t: string | undefined) => !!t && /^\d/.test(t)
const isUnitToken = (t: string | undefined) => !!t && /^(mm|cm|dm|km|m)(\^?[23]|[²³])?$/.test(t)
const LEXER_SOURCE = /\s*(\d+(?:[.,]\d+)?|\*\*|<=|>=|sqrt|raiz|ou(?![a-zπ])|(?:mm|cm|dm|km|m)(?:\^?[23]|[²³])?(?![a-zπ])|[a-zπ]|[+\-*/^!()√≤≥<>=≠×·;,°])/y.source

function lexExpression(raw: string): string[] | null {
  // um único ponto final de frase ("√10.", "(1+2√5) cm².") não faz parte da expressão; dois pontos ("√10..") continuam inválidos
  const text = raw.toLowerCase().replace(SPACES, ' ').replace(MINUS, '-').trimEnd().replace(/(?<!\.)\.$/, '')
  const lexer = new RegExp(LEXER_SOURCE, 'y')
  const tokens: string[] = []
  let end = 0
  for (let m = lexer.exec(text); m; m = lexer.exec(text)) {
    tokens.push(m[1])
    end = lexer.lastIndex
  }
  return tokens.length && text.slice(end).trim() === '' ? tokens : null
}

/** O que a resposta cadastrada permite: relações e listas só onde ela as tem, e as letras que ela usa. */
interface ExpressionShape { relation: boolean; list: boolean; letters: Set<string> }

function shapeOf(spec: string): ExpressionShape | null {
  const tokens = lexExpression(spec)
  if (!tokens) return null
  return {
    relation: tokens.some((t) => RELATIONS.has(t)),
    list: tokens.some(isConnector),
    letters: new Set(tokens.filter((t) => isLetter(t) && t !== 'e')),
  }
}

function wellFormedTokens(tokens: string[], shape: ExpressionShape): boolean {
  let i = 0
  const peek = () => tokens[i]
  const eat = (t: string) => (peek() === t ? (i++, true) : false)
  const isVariable = (t: string | undefined) => isLetter(t) && t !== 'e' && shape.letters.has(t as string)
  const startsFactor = (t: string | undefined) => isNumberToken(t) || t === '(' || t === '√' || t === 'sqrt' || t === 'raiz' || isVariable(t)
  // dentro de parênteses e de raiz só cabe uma conta: nem relação nem lista (√(1=2) e √(1, 2) não são radicandos)
  const atom = (): boolean => {
    const t = peek()
    if (isNumberToken(t)) { i++; eat('°'); return true }
    if (isVariable(t)) { i++; return true }
    if (t === '(') { i++; return sum() && eat(')') }
    if (t === '√') { i++; return atom() }
    if (t === 'sqrt' || t === 'raiz') { i++; return eat('(') && sum() && eat(')') }
    return false
  }
  const post = () => { if (!atom()) return false; eat('!'); return true }
  const pow = () => { if (!post()) return false; if (eat('^') || eat('**')) { eat('-'); return post() } return true }
  const prod = (): boolean => {
    if (!pow()) return false
    for (;;) {
      if (eat('*') || eat('×') || eat('·') || eat('/')) { if (!pow()) return false }
      // juntar fatores vale com raiz, parêntese ou letra (2√2, 3(4), 2x), nunca com outro número: "6 6" não é 6·6 nem 66
      else if (startsFactor(peek()) && !isNumberToken(peek())) { if (!pow()) return false } else return true
    }
  }
  function sum(): boolean {
    eat('+') || eat('-')
    if (!prod()) return false
    while (peek() === '+' || peek() === '-') { i++; if (!prod()) return false }
    if (isUnitToken(peek())) i++
    return true
  }
  const relation = () => {
    if (!sum()) return false
    while (shape.relation && RELATIONS.has(peek() ?? '')) { i++; if (!sum()) return false }
    return true
  }
  const list = () => {
    if (!relation()) return false
    while (shape.list && isConnector(peek())) { i++; if (!relation()) return false }
    return true
  }
  return list() && i === tokens.length
}

/** A forma canônica: grafias equivalentes dos mesmos tokens (`**` e `^`, `<=` e `≤`, `sqrt(10)` e `√10`, `cm2` e `cm²`). */
function canonicalTokens(tokens: string[]): string {
  let out = tokens.map((t) => {
    if (t === '**') return '^'
    if (t === '×' || t === '·') return '*'
    if (t === '<=') return '≤'
    if (t === '>=') return '≥'
    if (t === 'sqrt' || t === 'raiz') return '√'
    if (isNumberToken(t)) return t.replace(',', '.')
    const unit = t.match(/^(mm|cm|dm|km|m)(?:\^?([23])|([²³]))$/)
    return unit ? unit[1] + (unit[2] ? (unit[2] === '2' ? '²' : '³') : unit[3]) : t
  })
  // √(10) é √10
  for (let i = 0; i + 3 < out.length; i++) {
    if (out[i] === '√' && out[i + 1] === '(' && isNumberToken(out[i + 2]) && out[i + 3] === ')') out = [...out.slice(0, i + 1), out[i + 2], ...out.slice(i + 4)]
  }
  // parênteses que embrulham a expressão toda (antes de uma unidade final) não mudam nada: (17+12√2) cm² é 17+12√2 cm²
  if (out[0] === '(') {
    const unit = isUnitToken(out.at(-1)) && out.at(-1) !== ')' ? 1 : 0
    const close = out.length - 1 - unit
    let depth = 0
    let wraps = out[close] === ')'
    for (let i = 0; i <= close && wraps; i++) {
      depth += out[i] === '(' ? 1 : out[i] === ')' ? -1 : 0
      if (depth === 0 && i < close) wraps = false
    }
    if (wraps) out = [...out.slice(1, close), ...out.slice(close + 1)]
  }
  return out.join('\u0001')
}

/** A expressão lida por inteiro e em forma canônica, ou nulo se não for bem formada para esta resposta cadastrada. */
function parseExpression(raw: string, shape: ExpressionShape): string | null {
  // a mesma guarda das outras formas: notação científica não faz parte da gramática (nem na resposta, nem no valor cadastrado)
  if (looksScientific(raw)) return null
  const tokens = lexExpression(raw)
  return tokens && wellFormedTokens(tokens, shape) ? canonicalTokens(tokens) : null
}

/** A entrada é uma expressão bem formada por inteiro (como a resposta cadastrada)? Só a sintaxe, sem avaliar nada. */
export function isWellFormedExpression(raw: string, spec: string): boolean {
  const shape = shapeOf(spec)
  return !!shape && parseExpression(raw, shape) !== null
}

export function canonicalText(raw: string): string {
  return raw.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '')
}

function checkOne(input: string, spec: AnswerSpec, name: string | undefined): Outcome {
  switch (spec.type) {
    case 'number': return checkNumber(input, spec, name)
    case 'set': return checkList(input, spec.values, false, name, spec.unit === '°')
    case 'multiset': return checkList(input, spec.values, true, name, spec.unit === '°')
    case 'tuples': return checkTuples(input, spec)
    case 'expression': {
      if (looksScientific(input)) return unreadable('cientifica')
      // a leitura inteira vem ANTES da igualdade, e é a mesma para bater, errar, contar como preenchida e validar o banco
      const shape = shapeOf(spec.value)
      const want = shape && parseExpression(spec.value, shape)
      const got = shape && parseExpression(input, shape)
      return want && got && want === got ? SAME : unreadable('comparacao', got !== null && got !== undefined)
    }
    // texto que não confere não permite saber se é uma resposta: fica manual e não conta como preenchido (só o override conta)
    case 'text': return canonicalText(input) === canonicalText(spec.value) ? SAME : unreadable('comparacao', false)
  }
}

/** Confere a resposta de um item contra todas as formas aceitas. Item aberto não é conferido. */
export function checkItem(input: string, item: AnswerItem): ItemCheck {
  if (!input.trim()) return { status: 'vazio' }
  if (item.proof || !item.accept?.length) return { status: 'manual', reason: MANUAL_REASONS.comparacao, valid: false }
  const outcomes = item.accept.map((spec) => checkOne(input, spec, item.var))
  if (outcomes.some((o) => o.kind === 'bateu')) return { status: 'bateu' }
  if (outcomes.some((o) => o.kind === 'diferente')) {
    // o gabarito oficial é contestado pelo aviso da questão: diferente dele não prova que errou
    return item.disputed ? { status: 'manual', reason: MANUAL_REASONS.contestada, valid: true } : { status: 'nao-bateu' }
  }
  const open = outcomes.filter((o): o is Extract<Outcome, { kind: 'indeterminado' }> => o.kind === 'indeterminado')
  const pick = open.find((o) => o.valid) ?? open[0]
  return { status: 'manual', reason: MANUAL_REASONS[pick?.reason ?? 'formato'] ?? MANUAL_REASONS.formato, valid: open.some((o) => o.valid) }
}

/** O item conta como preenchido: a resposta foi conferida (bateu ou não) ou bem formada mas não comparável. */
export const isFilled = (check: ItemCheck | undefined) =>
  check?.status === 'bateu' || check?.status === 'nao-bateu' || (check?.status === 'manual' && check.valid)

// ── Resposta de texto livre do banco antigo ───────────────────────────────

/**
 * Forma aceita de uma resposta antiga, escrita como um texto só. Só reconhece o que é claro: um número (com unidade),
 * números ligados por "ou" (conjunto, como já era comparado) e texto só com letras. O resto (raízes, potências,
 * listas com vírgula, desigualdades) vira expressão: bate se for escrito igual e, senão, fica para conferência manual.
 */
export function legacyAccept(answer: string): AnswerSpec[] {
  const text = answer.trim()
  const { number, unit } = splitUnit(text)
  const single = numberReadings(number)
  if (single && (unit === undefined || (ANSWER_UNITS as readonly string[]).includes(unit))) {
    return [{ type: 'number', value: canonicalOf(single[0]), ...(unit && { unit: unit as AnswerUnit }) }]
  }
  const parts = text.split(/\s+ou\s+/i)
  if (parts.length > 1) {
    const values = parts.map((p) => numberReadings(stripDegree(p))?.[0])
    if (values.every(Boolean)) {
      const keys = [...new Set((values as Rat[]).map(canonicalOf))]
      if (keys.length > 1) return [{ type: 'set', values: keys, ...(parts.some((p) => /[°º]\s*$/.test(p)) && { unit: '°' as const }) }]
    }
  }
  if (/^[\p{L}\s]+$/u.test(text)) return [{ type: 'text', value: text }]
  return [{ type: 'expression', value: text }]
}

/** Os itens de um problema: os do banco ou, sem eles, um item único derivado da resposta antiga. */
export function itemsOf(problem: { answer?: string; answerItems?: AnswerItem[] }): AnswerItem[] {
  if (problem.answerItems?.length) return problem.answerItems
  return problem.answer === undefined ? [] : [{ accept: legacyAccept(problem.answer) }]
}

// ── Como a resposta aparece ───────────────────────────────────────────────

const show = (value: string, unit?: string) => `${value.replace('.', ',')}${unit ? (unit === '°' || unit === '%' ? unit : ` ${unit}`) : ''}`
const list = (values: string[], joiner: string) => (values.length < 3 ? values.join(` ${joiner} `) : `${values.slice(0, -1).join(', ')} ${joiner} ${values.at(-1)}`)

export function formatSpec(spec: AnswerSpec): string {
  if (spec.show) return spec.show
  switch (spec.type) {
    case 'number': return show(spec.value, spec.unit)
    case 'set':
    case 'multiset': return list(spec.values.map((v) => show(v, spec.unit)), 'e')
    case 'tuples': return list(spec.tuples.map((t) => `(${t.map((v) => show(v)).join(', ')})`), 'e')
    case 'expression':
    case 'text': return spec.value
  }
}

export function formatItemAnswer(item: AnswerItem): string {
  if (item.proof || !item.accept?.length) return 'sem campo: veja a solução'
  return item.accept.map((spec, i) => {
    const text = formatSpec(spec)
    const note = spec.note ? ` (${spec.note})` : ''
    return i === 0 ? text + note : `ou também: ${text}${note}`
  }).join('; ')
}

// ── Validação do banco ────────────────────────────────────────────────────

export const ANSWER_ITEMS_ERROR = 'answerItems: de 1 a 6 itens, cada um com label (a–f; opcional só se for um item), proof ou accept de 1 a 4 formas válidas, e ao menos um item com resposta'

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const keysOnly = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).every((k) => keys.includes(k))
const shortText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max && v === v.trim()
const canonicalNumber = (v: unknown): v is string => typeof v === 'string' && parseCanonical(v) !== null

function validShape(raw: Record<string, unknown>): boolean {
  const base = ['type', 'show', 'note']
  switch (raw.type) {
    case 'number': {
      if (!keysOnly(raw, [...base, 'value', 'unit', 'percent']) || !canonicalNumber(raw.value)) return false
      if (raw.unit !== undefined && !(ANSWER_UNITS as readonly unknown[]).includes(raw.unit)) return false
      if (raw.percent === undefined) return true
      // percentual só em item de razão ou probabilidade: valor entre 0 e 1, sem unidade
      const value = parseCanonical(raw.value)!
      return raw.percent === true && raw.unit === undefined && value.n >= 0n && value.n <= value.d
    }
    case 'set':
    case 'multiset': {
      if (!keysOnly(raw, [...base, 'values', 'unit']) || !Array.isArray(raw.values) || raw.values.length < 2 || raw.values.length > 12) return false
      if (!raw.values.every(canonicalNumber) || (raw.unit !== undefined && raw.unit !== '°')) return false
      const distinct = new Set(raw.values.map((v) => ratKey(parseCanonical(v as string) as Rat))).size
      // conjunto: sem repetição; lista com repetição: precisa ter mesmo alguma repetição
      return raw.type === 'set' ? distinct === raw.values.length : distinct < raw.values.length
    }
    case 'tuples': {
      if (!keysOnly(raw, [...base, 'tuples']) || !Array.isArray(raw.tuples) || raw.tuples.length < 1 || raw.tuples.length > 8) return false
      const arity = Array.isArray(raw.tuples[0]) ? raw.tuples[0].length : 0
      if (arity < 2 || arity > 6) return false
      if (!raw.tuples.every((t) => Array.isArray(t) && t.length === arity && t.every(canonicalNumber))) return false
      return new Set(raw.tuples.map((t: string[]) => t.map((v) => ratKey(parseCanonical(v) as Rat)).join('|'))).size === raw.tuples.length
    }
    case 'expression':
      // o valor cadastrado tem de ser uma expressão bem formada pela mesma leitura que confere as respostas
      return keysOnly(raw, [...base, 'value']) && shortText(raw.value, 60) && isWellFormedExpression(raw.value, raw.value)
    case 'text':
      return keysOnly(raw, [...base, 'value']) && shortText(raw.value, 60)
    default:
      return false
  }
}

function validSpec(raw: unknown, name?: string): raw is AnswerSpec {
  if (!isRecord(raw) || (raw.show !== undefined && !shortText(raw.show, 60)) || (raw.note !== undefined && !shortText(raw.note, 60))) return false
  if (!validShape(raw)) return false
  // o que "Ver resposta" mostra precisa ser aceito pelo próprio item: nada de revelar uma resposta e recusá-la na entrada
  if (raw.show !== undefined) {
    const { show: shown, ...rest } = raw
    if (checkItem(shown as string, { ...(name && { var: name }), accept: [rest as unknown as AnswerSpec] }).status !== 'bateu') return false
  }
  return true
}

/** Valida `answerItems` do banco v2. Devolve os itens ou o motivo da recusa. */
export function validateAnswerItems(raw: unknown): AnswerItem[] | string {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 6) return ANSWER_ITEMS_ERROR
  const labels = new Set<string>()
  const items: AnswerItem[] = []
  for (const entry of raw) {
    if (!isRecord(entry) || !keysOnly(entry, ['label', 'ask', 'var', 'accept', 'proof', 'note', 'disputed'])) return ANSWER_ITEMS_ERROR
    if (entry.label === undefined ? raw.length > 1 : typeof entry.label !== 'string' || !/^[a-f]$/.test(entry.label) || labels.has(entry.label)) return ANSWER_ITEMS_ERROR
    if (typeof entry.label === 'string') labels.add(entry.label)
    if (entry.ask !== undefined && !shortText(entry.ask, 60)) return ANSWER_ITEMS_ERROR
    if (entry.var !== undefined && (typeof entry.var !== 'string' || !/^[a-zA-Z]{1,2}$/.test(entry.var) || entry.proof !== undefined)) return ANSWER_ITEMS_ERROR
    if (entry.disputed !== undefined && (entry.disputed !== true || entry.proof !== undefined)) return ANSWER_ITEMS_ERROR
    if (entry.note !== undefined && (!shortText(entry.note, 200) || entry.proof !== true)) return ANSWER_ITEMS_ERROR
    if (entry.proof !== undefined) {
      if (entry.proof !== true || entry.accept !== undefined) return ANSWER_ITEMS_ERROR
    } else if (!Array.isArray(entry.accept) || entry.accept.length < 1 || entry.accept.length > 4 || !entry.accept.every((spec) => validSpec(spec, entry.var as string | undefined))) return ANSWER_ITEMS_ERROR
    items.push({
      ...(entry.label !== undefined && { label: entry.label as string }),
      ...(entry.ask !== undefined && { ask: entry.ask as string }),
      ...(entry.var !== undefined && { var: entry.var as string }),
      ...(entry.proof === true && { proof: true as const }),
      ...(entry.note !== undefined && { note: entry.note as string }),
      ...(entry.disputed === true && { disputed: true as const }),
      ...(Array.isArray(entry.accept) && { accept: entry.accept as AnswerSpec[] }),
    })
  }
  // só demonstrações: não há o que conferir nem o que revelar. Isso é uma questão sem resposta (answer ausente).
  if (items.every((item) => item.proof)) return ANSWER_ITEMS_ERROR
  return items
}
