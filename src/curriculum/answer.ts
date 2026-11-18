export const ANSWER_CHOICES = ['A', 'B', 'C', 'D', 'E'] as const
export const PROBLEM_ANSWER_ERROR = 'answer deve ser um texto de 1 a 60 caracteres sem espaços nas extremidades. Em múltipla escolha, use uma letra de A a E'

export function isProblemAnswer(value: unknown, format: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 60 && value === value.trim()
    && (format !== 'multipla-escolha' || ANSWER_CHOICES.some(choice => choice === value.toUpperCase()))
}

export function normalizeAnswer(value: string): string {
  return value.toLowerCase().replace(/°/g, '').trim().replace(/\s+/g, ' ')
    // Remove separadores apenas de números com grupos completos de milhares.
    .replace(/\d+(?:[. ]\d+)*/g, (number) =>
      /^[1-9]\d{0,2}(?:[. ]\d{3})+$/.test(number) ? number.replace(/[. ]/g, '') : number,
    )
    // O preenchimento com zeros de um grid de 4 dígitos vale só para respostas inteiras isoladas.
    .replace(/^0+([1-9]\d*|0)$/, '$1')
    .split(' ou ').sort().join(' ou ')
}

export function matchesAnswer(value: string, answer: string): boolean {
  const normalized = normalizeAnswer(value)
  return normalized !== '' && normalized === normalizeAnswer(answer)
}
