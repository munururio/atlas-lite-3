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
  /** Demonstração, construção ou texto livre: o app só mostra a solução e não julga. */
  proof?: true
  /**
   * Resposta antiga de uma questão de vários itens cujo item ainda não foi identificado na fonte. Só "bateu" é decidido:
   * qualquer outra resposta vai para conferência manual, porque o valor pode ser de outro item.
   */
  unconfirmed?: true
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

/** Separa o prefixo "x =": vale só se for a variável do item; outro prefixo nunca é descartado em silêncio. */
function takePrefix(raw: string, name: string | undefined): { body: string } | 'variavel' {
  const m = raw.trim().match(PREFIX)
  if (!m) return { body: raw }
  return name && m[1].toLowerCase() === name.toLowerCase() ? { body: m[2] } : 'variavel'
}

/** Um número com prefixo opcional da variável do item e grau no fim. */
function readToken(raw: string, name: string | undefined): Rat[] | 'variavel' | null {
  const taken = takePrefix(raw, name)
  return taken === 'variavel' ? taken : numberReadings(stripDegree(taken.body))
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
  percentual: 'Percentual só vale como alternativa em itens de razão ou probabilidade. Confira na solução.',
  variavel: 'A variável escrita não é a deste item. Confira na solução.',
  comparacao: 'Não consigo comparar este tipo de resposta automaticamente. Confira na solução.',
  escopo: 'Esta é a resposta guardada de um dos itens da questão, e o Atlas ainda não sabe de qual: só confirmo quando bate. Confira na solução.',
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
 * Parte uma lista em valores. Com separador explícito (`;`, "e", "ou" ou vírgula seguida de espaço), a vírgula dentro de
 * um valor é decimal e é preservada. Só com vírgulas coladas ("16,8"), a vírgula pode ser separador quando o banco
 * espera inteiros e há uma só (ou, nas tuplas, qualquer quantidade); fora disso a leitura é ambígua.
 */
function splitList(raw: string, wantInteger: boolean, bareMany = false): string[] | 'virgula' | null {
  const s = raw.replace(SPACES, ' ').replace(MINUS, '-').trim().replace(CONNECTOR, ';')
  const explicit = s.includes(';') || /,\s/.test(s)
  let parts: string[]
  if (explicit) parts = s.split(';').flatMap((p) => p.split(/,\s+/))
  else {
    const commas = (s.match(/,/g) ?? []).length
    if (commas === 0 || (commas === 1 && !wantInteger)) parts = [s]
    else if (wantInteger && (commas === 1 || bareMany)) parts = s.split(',')
    else return 'virgula'
  }
  parts = parts.map((p) => p.trim())
  while (parts.length && !parts[parts.length - 1]) parts.pop()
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

type Keys = { keys: string[] } | 'variavel' | 'formato'

function readKeys(parts: string[], wanted: Set<string>, name: string | undefined): Keys {
  const keys: string[] = []
  for (const part of parts) {
    const readings = readToken(part, name)
    if (readings === 'variavel') return 'variavel'
    if (!readings) return 'formato'
    keys.push(ratKey(readings.find((r) => wanted.has(ratKey(r))) ?? readings[0]))
  }
  return { keys }
}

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
  const taken = takePrefix(input, name)
  if (taken === 'variavel') return unreadable('variavel', true)
  const { number, unit } = splitUnit(taken.body)
  const readings = numberReadings(number)
  if (!readings) {
    // uma lista com vários valores nunca é um número só
    const parts = splitList(input, false)
    if (Array.isArray(parts) && parts.length > 1) {
      const read = readKeys(parts, new Set(), name)
      if (typeof read === 'object' && new Set(read.keys).size > 1) return DIFFERENT
    }
    return unreadable('formato')
  }
  const wanted = spec.unit
  const equal = sameValue(readings, expected)

  if (!wanted) {
    if (unit === undefined || unit === '°') return equal ? SAME : DIFFERENT // o grau é só um símbolo opcional
    if (unit === '%') {
      // 6,25% é a razão 1/16, mas só nos itens de razão ou probabilidade; numa contagem, 6600% não é 66
      if (!spec.percent) return unreadable('percentual', true)
      if (sameValue(readings.map((r) => ratDiv(r, HUNDRED)), expected)) return SAME
      // o mesmo número da razão com um % a mais pode ser só o % sobrando: não dá para julgar
      return equal ? unreadable('percentual', true) : DIFFERENT
    }
    return unreadable('conversao', true)
  }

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

function checkList(input: string, values: string[], bag: boolean, name: string | undefined): Outcome {
  const expected = values.map(parseCanonical)
  if (expected.some((r) => !r)) return unreadable('comparacao')
  const keys = (expected as Rat[]).map(ratKey)
  const parts = splitList(stripOuterBrackets(input), values.every(isInteger))
  if (parts === 'virgula') return unreadable('virgula')
  if (!parts) return unreadable('formato')
  const read = readKeys(parts, new Set(keys), name)
  if (read === 'variavel') return unreadable('variavel', true)
  if (read === 'formato') return unreadable('formato')
  return (bag ? sameBag(read.keys, keys) : sameSet(new Set(read.keys), new Set(keys))) ? SAME : DIFFERENT
}

function checkTuples(input: string, spec: TuplesSpec): Outcome {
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
  for (const [, body] of found) {
    const parts = splitList(body, commaSeparates, true)
    if (parts === 'virgula') return unreadable('virgula')
    if (!parts) return unreadable('formato')
    const tuple = readKeys(parts, tupleWanted, undefined)
    if (tuple === 'variavel') return unreadable('variavel', true)
    if (tuple === 'formato') return unreadable('formato')
    keys.push(tuple.keys.join('|'))
  }
  return sameSet(new Set(keys), wanted) ? SAME : DIFFERENT
}

/** Expressão escrita igual, depois de espaços, sinais e grafias triviais. Nada é avaliado. */
export function canonicalExpression(raw: string): string {
  return raw.toLowerCase().replace(SPACES, ' ').replace(MINUS, '-').replace(/\s+/g, '')
    .replace(/\*\*/g, '^').replace(/[×·]/g, '*')
    .replace(/(?:sqrt|raiz)\((\d+)\)/g, '√$1').replace(/<=/g, '≤').replace(/>=/g, '≥').replace(/\.$/, '')
}

export function canonicalText(raw: string): string {
  return raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '')
}

/** Uma expressão plausível tem um número ou raiz e não é uma frase. Só a plausível conta como item preenchido. */
const plausibleExpression = (s: string) => s.trim().length <= 60 && /[\d√]/.test(s) && !/[a-zA-ZÀ-ú]{6,}/.test(s.replace(/sqrt|raiz/gi, ''))
const plausibleText = (s: string) => s.trim().length <= 60 && /\p{L}{2,}/u.test(s)

function checkOne(input: string, spec: AnswerSpec, name: string | undefined): Outcome {
  switch (spec.type) {
    case 'number': return checkNumber(input, spec, name)
    case 'set': return checkList(input, spec.values, false, name)
    case 'multiset': return checkList(input, spec.values, true, name)
    case 'tuples': return checkTuples(input, spec)
    case 'expression': return canonicalExpression(input) === canonicalExpression(spec.value) ? SAME : unreadable('comparacao', plausibleExpression(input))
    case 'text': return canonicalText(input) === canonicalText(spec.value) ? SAME : unreadable('comparacao', plausibleText(input))
  }
}

/** Confere a resposta de um item contra todas as formas aceitas. Item aberto não é conferido. */
export function checkItem(input: string, item: AnswerItem): ItemCheck {
  if (!input.trim()) return { status: 'vazio' }
  if (item.proof || !item.accept?.length) return { status: 'manual', reason: MANUAL_REASONS.comparacao, valid: false }
  const outcomes = item.accept.map((spec) => checkOne(input, spec, item.var))
  if (outcomes.some((o) => o.kind === 'bateu')) return { status: 'bateu' }
  if (outcomes.some((o) => o.kind === 'diferente')) {
    // o valor guardado pode ser de outro item: diferente dele não prova que errou
    return item.unconfirmed ? { status: 'manual', reason: MANUAL_REASONS.escopo, valid: true } : { status: 'nao-bateu' }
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
      if (keys.length > 1) return [{ type: 'set', values: keys }]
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
    case 'text':
      return keysOnly(raw, [...base, 'value']) && shortText(raw.value, 60)
    default:
      return false
  }
}

function validSpec(raw: unknown): raw is AnswerSpec {
  if (!isRecord(raw) || (raw.show !== undefined && !shortText(raw.show, 60)) || (raw.note !== undefined && !shortText(raw.note, 60))) return false
  if (!validShape(raw)) return false
  // o que "Ver resposta" mostra precisa ser aceito pelo próprio item: nada de revelar uma resposta e recusá-la na entrada
  if (raw.show !== undefined) {
    const { show: shown, ...rest } = raw
    if (checkItem(shown as string, { accept: [rest as unknown as AnswerSpec] }).status !== 'bateu') return false
  }
  return true
}

/** Valida `answerItems` do banco v2. Devolve os itens ou o motivo da recusa. */
export function validateAnswerItems(raw: unknown): AnswerItem[] | string {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 6) return ANSWER_ITEMS_ERROR
  const labels = new Set<string>()
  const items: AnswerItem[] = []
  for (const entry of raw) {
    if (!isRecord(entry) || !keysOnly(entry, ['label', 'ask', 'var', 'accept', 'proof', 'unconfirmed'])) return ANSWER_ITEMS_ERROR
    if (entry.label === undefined ? raw.length > 1 : typeof entry.label !== 'string' || !/^[a-f]$/.test(entry.label) || labels.has(entry.label)) return ANSWER_ITEMS_ERROR
    if (typeof entry.label === 'string') labels.add(entry.label)
    if (entry.ask !== undefined && !shortText(entry.ask, 60)) return ANSWER_ITEMS_ERROR
    if (entry.var !== undefined && (typeof entry.var !== 'string' || !/^[a-zA-Z]{1,2}$/.test(entry.var) || entry.proof !== undefined)) return ANSWER_ITEMS_ERROR
    if (entry.unconfirmed !== undefined && (entry.unconfirmed !== true || entry.proof !== undefined || raw.length !== 1)) return ANSWER_ITEMS_ERROR
    if (entry.proof !== undefined) {
      if (entry.proof !== true || entry.accept !== undefined) return ANSWER_ITEMS_ERROR
    } else if (!Array.isArray(entry.accept) || entry.accept.length < 1 || entry.accept.length > 4 || !entry.accept.every(validSpec)) return ANSWER_ITEMS_ERROR
    items.push({
      ...(entry.label !== undefined && { label: entry.label as string }),
      ...(entry.ask !== undefined && { ask: entry.ask as string }),
      ...(entry.var !== undefined && { var: entry.var as string }),
      ...(entry.proof === true && { proof: true as const }),
      ...(entry.unconfirmed === true && { unconfirmed: true as const }),
      ...(Array.isArray(entry.accept) && { accept: entry.accept as AnswerSpec[] }),
    })
  }
  // só demonstrações: não há o que conferir nem o que revelar. Isso é uma questão sem resposta (answer ausente).
  if (items.every((item) => item.proof)) return ANSWER_ITEMS_ERROR
  return items
}
