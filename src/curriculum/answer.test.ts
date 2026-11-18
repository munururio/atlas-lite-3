import { describe, expect, it } from 'vitest'
import { matchesAnswer, normalizeAnswer } from './answer'

describe('normalização da resposta', () => {
  it.each([
    ['  Triângulo\t  Isósceles  ', 'triângulo isósceles'],
    [' 50 ° ', '50'],
    ['1 234 567', '1234567'],
    ['1.234.567', '1234567'],
    ['0000', '0'],
    ['−9\u202f540,25', '−9540,25'],
    ['50 ° OU 40° ou 12°', '12 ou 40 ou 50'],
    ['0.123 e 1.234.56', '0.123 e 1.234.56'],
  ])('normaliza %j para %j', (value, expected) => {
    expect(normalizeAnswer(value)).toBe(expected)
  })
})

describe('comparação da resposta', () => {
  it.each([
    ['1 234 567', '1.234.567'],
    ['1234567', '1.234.567'],
    ['40° OU 50 °', '50 ou 40'],
    ['  TRIÂNGULO  ', 'triângulo'],
    ['5', '0005'],
    ['125', '0125'],
    ['80', '0080'],
  ])('considera %j equivalente a %j', (value, answer) => {
    expect(matchesAnswer(value, answer)).toBe(true)
  })

  it.each([
    ['123456', '1.234.567'],
    ['50', '50 ou 40'],
    ['40 ou 50 ou 60', '50 ou 40'],
    ['0.123', '123'],
    ['0.005', '5'],
    ['1/05', '1/5'],
    ['A0125', 'A125'],
    ['1,234', '1234'],
    ['1.234.56', '1234.56'],
    ['(40, 50)', '(50, 40)'],
    [' ° ', ''],
  ])('considera %j diferente de %j', (value, answer) => {
    expect(matchesAnswer(value, answer)).toBe(false)
  })
})
