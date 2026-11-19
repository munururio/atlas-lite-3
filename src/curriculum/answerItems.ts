/*
 * Conferência de resposta por item (a, b, c…), sem IA, sem rede e sem executar a entrada.
 *
 * Cada item do banco diz, em dados, que forma a resposta tem: um número, um conjunto sem ordem, uma lista de
 * tuplas com ordem, uma expressão ou um texto. O comparador só afirma o que consegue saber:
 *  • "bateu": a resposta lida é equivalente a uma das aceitas;
 *  • "nao-bateu": a resposta foi lida com segurança e é diferente (falta valor, sobra valor, outro valor);
 *  • "manual": não deu para comparar com segurança (formato não reconhecido, expressão, texto livre, unidade
 *    faltando). Nunca vira "Não bateu".
 *
 * O arquivo evita sintaxe só de TypeScript (enum, parameter properties): `scripts/bank/read.mjs` o lê direto no Node.
 */

export const ANSWER_UNITS = ['°', '%', 'cm', 'm', 'km', 'mm', 'dm', 'cm²', 'm²', 'km²', 'mm²', 'dm²', 'cm³', 'm³', 'dm³', 'mm³', 'km³'] as const
export type AnswerUnit = (typeof ANSWER_UNITS)[number]

/** Número em forma canônica: inteiro, decimal com ponto ou fração `a/b`, sem agrupamento. */
export type AnswerNumber = string

interface SpecBase {
  /** Como a resposta aparece em "Ver resposta" (padrão: derivado do valor). */
  show?: string
  /** Condição curta que se aplica só a esta forma (ex.: "contando o térreo"). */
  note?: string
}
export interface NumberSpec extends SpecBase { type: 'number'; value: AnswerNumber; unit?: AnswerUnit }
/** Conjunto sem ordem: "8 ou 16", "16, 8" e "8 e 16" são a mesma resposta. Faltar ou sobrar valor não vale. */
export interface SetSpec extends SpecBase { type: 'set'; values: AnswerNumber[]; unit?: '°' }
/** Lista de tuplas: a ordem dentro de cada tupla importa; a ordem entre as tuplas, não. Exige parênteses. */
export interface TuplesSpec extends SpecBase { type: 'tuples'; tuples: AnswerNumber[][] }
/** Expressão: só "bate" se for escrita igual (depois de ajustar espaços e sinais); senão, conferência manual. */
export interface ExpressionSpec extends SpecBase { type: 'expression'; value: string }
/** Texto curto: "bate" se igual sem maiúsculas/acentos; senão, conferência manual. */
export interface TextSpec extends SpecBase { type: 'text'; value: string }
export type AnswerSpec = NumberSpec | SetSpec | TuplesSpec | ExpressionSpec | TextSpec

export interface AnswerItem {
  /** "a", "b"…; pode faltar só quando o problema tem um item. */
  label?: string
  /** O que se pede, em poucas palavras nossas (ex.: "valor de x"). Nunca o enunciado copiado. */
  ask?: string
  /** Formas aceitas (qualquer uma). Ausente em item aberto. */
  accept?: AnswerSpec[]
  /** Demonstração ou texto livre: o app só mostra a solução e não julga. */
  proof?: true
}

export type ItemCheck =
  | { status: 'vazio' }
  | { status: 'bateu' }
  | { status: 'nao-bateu' }
  | { status: 'manual'; reason: string }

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
const CANONICAL = /^-?(?:\d+|\d+\.\d+|\d+\/\d+)$/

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

const SPACES = /[    ]/g
const MINUS = /[−–—]/g
const VARIABLE_PREFIX = /^[a-zA-Z]{1,2}\s*=\s*/

/** Um número isolado; devolve as leituras possíveis (só "1.234" tem duas: milhar ou decimal). */
function numberReadings(raw: string): Rat[] | null {
  let s = raw.replace(SPACES, ' ').replace(MINUS, '-').trim().replace(/\.$/, '').trim()
  s = s.replace(VARIABLE_PREFIX, '').replace(/^\+/, '').trim()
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

type Outcome = { kind: 'bateu' } | { kind: 'diferente' } | { kind: 'indeterminado'; reason: string }
const SAME: Outcome = { kind: 'bateu' }
const DIFFERENT: Outcome = { kind: 'diferente' }
const unreadable = (reason = 'formato'): Outcome => ({ kind: 'indeterminado', reason })

export const MANUAL_REASONS: Record<string, string> = {
  formato: 'Não consegui ler sua resposta neste formato. Confira na solução.',
  virgula: 'Uma vírgula entre números pode ser decimal ou separador. Separe os valores com “;” ou “e” e confira de novo.',
  unidade: 'O número bate, mas falta a unidade. Confira na solução.',
  comparacao: 'Não consigo comparar este tipo de resposta automaticamente. Confira na solução.',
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
 * Parte uma lista em itens. Com `commaSeparates`, a vírgula separa (o banco só espera inteiros);
 * sem ele, uma vírgula entre dígitos pode ser decimal e a leitura fica ambígua.
 */
function splitList(raw: string, commaSeparates: boolean): string[] | 'virgula' | null {
  let s = raw.replace(SPACES, ' ').replace(MINUS, '-').trim()
  s = s.replace(CONNECTOR, ';')
  if (commaSeparates) s = s.replace(/\s*,\s*/g, ';')
  else s = s.replace(/,\s+/g, ';')
  const parts = s.split(';').map((p) => p.trim())
  while (parts.length && parts[parts.length - 1] === '') parts.pop()
  // sem outro separador, "0,5" é um decimal; "0,5,1,5" não dá para saber onde cada valor termina
  if (!commaSeparates && parts.some((p) => /\d,\d/.test(p) && !/^-?[a-zA-Z]{0,2}\s*=?\s*-?\d+,\d+$/.test(p))) return 'virgula'
  return parts.length && parts.every(Boolean) ? parts : null
}

function readNumbers(parts: string[], wanted: Set<string>): string[] | null {
  const keys: string[] = []
  for (const part of parts) {
    const readings = numberReadings(part.replace(/[°º]/g, ''))
    if (!readings) return null
    keys.push(ratKey(readings.find((r) => wanted.has(ratKey(r))) ?? readings[0]))
  }
  return keys
}

const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((k) => b.has(k))

// ── Unidades: só conversões que se fazem com segurança ──────────────────────
//  • comprimento, área e volume métricos (mm, cm, dm, m, km, com ² e ³), na mesma dimensão;
//  • percentual ↔ razão sem unidade (6,25% = 1/16).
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

function checkNumber(input: string, spec: NumberSpec): Outcome {
  const expected = parseCanonical(spec.value)
  if (!expected) return unreadable('comparacao')
  const { number, unit } = splitUnit(input)
  const readings = numberReadings(number.replace(/[°º]/g, ''))
  if (!readings) {
    // uma lista com vários valores nunca é um número só
    const parts = splitList(input, true)
    if (Array.isArray(parts) && parts.length > 1) {
      const keys = readNumbers(parts, new Set())
      if (keys && new Set(keys).size > 1) return DIFFERENT
    }
    return unreadable()
  }
  const wanted = spec.unit
  const equal = sameValue(readings, expected)

  if (!wanted) {
    if (unit === undefined || unit === '°') return equal ? SAME : DIFFERENT // o grau é só um símbolo opcional
    // 6,25% é a razão 1/16; um percentual com o mesmo número da razão, ou outra unidade, não dá para julgar
    if (unit === '%') return sameValue(readings.map((r) => ratDiv(r, HUNDRED)), expected) ? SAME : equal ? unreadable() : DIFFERENT
    return unreadable()
  }

  if (wanted === '°') return unit === undefined || unit === '°' ? (equal ? SAME : DIFFERENT) : unreadable()

  // sem unidade onde o banco pede uma: se o número bate em qualquer unidade possível, falta a unidade (manual); senão, é outro valor
  if (unit === undefined) {
    const target = metric(wanted)
    const suffix = wanted.replace(/^[a-z]+/, '')
    const possible = wanted === '%'
      ? [expected, ratDiv(expected, HUNDRED)]
      : target ? Object.keys(METERS).map((u) => ratMul(expected, ratDiv(target.factor, metric(u + suffix)!.factor))) : [expected]
    return possible.some((candidate) => sameValue(readings, candidate)) ? unreadable('unidade') : DIFFERENT
  }

  if (wanted === '%') return unit === '%' ? (equal ? SAME : DIFFERENT) : unreadable()
  const target = metric(wanted)
  const given = metric(unit)
  // percentual ou grau onde o banco pede uma medida (ou o contrário): sem conversão suportada
  if (!target || !given) return unreadable()
  // comprimento contra área ou volume nunca são a mesma grandeza
  if (given.power !== target.power) return DIFFERENT
  const converted = readings.map((r) => ratMul(r, ratDiv(given.factor, target.factor)))
  return sameValue(converted, expected) ? SAME : DIFFERENT
}

function checkSet(input: string, spec: SetSpec): Outcome {
  const expected = spec.values.map(parseCanonical)
  if (expected.some((r) => !r)) return unreadable('comparacao')
  const wanted = new Set((expected as Rat[]).map(ratKey))
  const parts = splitList(stripOuterBrackets(input), spec.values.every(isInteger))
  if (parts === 'virgula') return unreadable('virgula')
  if (!parts) return unreadable()
  const keys = readNumbers(parts, wanted)
  if (!keys) return unreadable()
  return sameSet(new Set(keys), wanted) ? SAME : DIFFERENT
}

function checkTuples(input: string, spec: TuplesSpec): Outcome {
  const commaSeparates = spec.tuples.every((t) => t.every(isInteger))
  const parsed: Array<Rat[] | null> = spec.tuples.map((t) => (t.every((v) => parseCanonical(v)) ? t.map((v) => parseCanonical(v) as Rat) : null))
  if (parsed.some((t) => !t)) return unreadable('comparacao')
  const wanted = new Set((parsed as Rat[][]).map((t) => t.map(ratKey).join('|')))
  const tupleWanted = new Set([...wanted].flatMap((t) => t.split('|')))
  const found = [...input.matchAll(/\(([^()]*)\)/g)]
  if (!found.length) return unreadable()
  // fora dos parênteses só cabem conectores entre as tuplas
  const rest = input.replace(/\([^()]*\)/g, '§').replace(SPACES, ' ').trim()
  if (!/^§(?:\s*(?:;|,|ou|e)?\s*§)*$/i.test(rest)) return unreadable()
  const keys: string[] = []
  for (const [, body] of found) {
    const parts = splitList(body, commaSeparates)
    if (parts === 'virgula') return unreadable('virgula')
    if (!parts) return unreadable()
    const tuple = readNumbers(parts, tupleWanted)
    if (!tuple) return unreadable()
    keys.push(tuple.join('|'))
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
  return raw.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '')
}

function checkOne(input: string, spec: AnswerSpec): Outcome {
  switch (spec.type) {
    case 'number': return checkNumber(input, spec)
    case 'set': return checkSet(input, spec)
    case 'tuples': return checkTuples(input, spec)
    case 'expression': return canonicalExpression(input) === canonicalExpression(spec.value) ? SAME : unreadable('comparacao')
    case 'text': return canonicalText(input) === canonicalText(spec.value) ? SAME : unreadable('comparacao')
  }
}

/** Confere a resposta de um item contra todas as formas aceitas. Item aberto não é conferido. */
export function checkItem(input: string, item: AnswerItem): ItemCheck {
  if (!input.trim()) return { status: 'vazio' }
  if (item.proof || !item.accept?.length) return { status: 'manual', reason: MANUAL_REASONS.comparacao }
  const outcomes = item.accept.map((spec) => checkOne(input, spec))
  if (outcomes.some((o) => o.kind === 'bateu')) return { status: 'bateu' }
  if (outcomes.some((o) => o.kind === 'diferente')) return { status: 'nao-bateu' }
  const first = outcomes.find((o): o is Extract<Outcome, { kind: 'indeterminado' }> => o.kind === 'indeterminado')
  return { status: 'manual', reason: MANUAL_REASONS[first?.reason ?? 'formato'] ?? MANUAL_REASONS.formato }
}

// ── Resposta de texto livre do banco antigo ───────────────────────────────

/**
 * Forma aceita de uma resposta antiga, escrita como um texto só. Só reconhece o que é claro: um número (com unidade),
 * números ligados por "ou" (conjunto, como já era comparado) e texto só com letras. O resto (raízes, potências,
 * listas com vírgula, desigualdades) vira expressão: bate se for escrito igual e, senão, fica para conferência manual.
 */
export function legacyAccept(answer: string): AnswerSpec[] {
  const text = answer.trim()
  const { number, unit } = splitUnit(text)
  const single = numberReadings(number.replace(/[°º]/g, ''))
  if (single && (unit === undefined || (ANSWER_UNITS as readonly string[]).includes(unit))) {
    return [{ type: 'number', value: canonicalOf(single[0]), ...(unit && { unit: unit as AnswerUnit }) }]
  }
  const parts = text.split(/\s+ou\s+/i)
  if (parts.length > 1) {
    const values = parts.map((p) => numberReadings(p.replace(/[°º]/g, ''))?.[0])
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
    case 'set': return list(spec.values.map((v) => show(v, spec.unit)), 'e')
    case 'tuples': return list(spec.tuples.map((t) => `(${t.map((v) => show(v)).join(', ')})`), 'e')
    case 'expression':
    case 'text': return spec.value
  }
}

export function formatItemAnswer(item: AnswerItem): string {
  if (item.proof || !item.accept?.length) return 'demonstração: veja a solução'
  return item.accept.map((spec, i) => {
    const text = formatSpec(spec)
    const note = spec.note ? ` (${spec.note})` : ''
    return i === 0 ? text + note : `ou também: ${text}${note}`
  }).join('; ')
}

// ── Validação do banco ────────────────────────────────────────────────────

export const ANSWER_ITEMS_ERROR = 'answerItems: de 1 a 6 itens, cada um com label (a–f; opcional só se for um item), proof ou accept de 1 a 4 formas válidas'

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const keysOnly = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).every((k) => keys.includes(k))
const shortText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max && v === v.trim()
const canonicalNumber = (v: unknown): v is string => typeof v === 'string' && parseCanonical(v) !== null && !(v.includes('/') && v.endsWith('/0'))

function validSpec(raw: unknown): raw is AnswerSpec {
  if (!isRecord(raw) || (raw.show !== undefined && !shortText(raw.show, 60)) || (raw.note !== undefined && !shortText(raw.note, 60))) return false
  const base = ['type', 'show', 'note']
  switch (raw.type) {
    case 'number':
      return keysOnly(raw, [...base, 'value', 'unit']) && canonicalNumber(raw.value) && (raw.unit === undefined || (ANSWER_UNITS as readonly unknown[]).includes(raw.unit))
    case 'set': {
      if (!keysOnly(raw, [...base, 'values', 'unit']) || !Array.isArray(raw.values) || raw.values.length < 2 || raw.values.length > 12) return false
      if (!raw.values.every(canonicalNumber) || (raw.unit !== undefined && raw.unit !== '°')) return false
      return new Set(raw.values.map((v) => ratKey(parseCanonical(v as string) as Rat))).size === raw.values.length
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

/** Valida `answerItems` do banco v2. Devolve os itens ou o motivo da recusa. */
export function validateAnswerItems(raw: unknown): AnswerItem[] | string {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 6) return ANSWER_ITEMS_ERROR
  const labels = new Set<string>()
  const items: AnswerItem[] = []
  for (const entry of raw) {
    if (!isRecord(entry) || !keysOnly(entry, ['label', 'ask', 'accept', 'proof'])) return ANSWER_ITEMS_ERROR
    if (entry.label === undefined ? raw.length > 1 : typeof entry.label !== 'string' || !/^[a-f]$/.test(entry.label) || labels.has(entry.label)) return ANSWER_ITEMS_ERROR
    if (typeof entry.label === 'string') labels.add(entry.label)
    if (entry.ask !== undefined && !shortText(entry.ask, 60)) return ANSWER_ITEMS_ERROR
    if (entry.proof !== undefined) {
      if (entry.proof !== true || entry.accept !== undefined) return ANSWER_ITEMS_ERROR
    } else if (!Array.isArray(entry.accept) || entry.accept.length < 1 || entry.accept.length > 4 || !entry.accept.every(validSpec)) return ANSWER_ITEMS_ERROR
    items.push({
      ...(entry.label !== undefined && { label: entry.label as string }),
      ...(entry.ask !== undefined && { ask: entry.ask as string }),
      ...(entry.proof === true && { proof: true as const }),
      ...(Array.isArray(entry.accept) && { accept: entry.accept as AnswerSpec[] }),
    })
  }
  return items
}
