import { expect, it } from 'vitest'
import { matchesBankFilters, sourceKey } from './bankFilters'
import type { OlympicProblem } from '../curriculum/olympic'

it('normaliza fonte sem modificar dados e mantém pessoais ao filtrar faixa/tipo', () => {
  const personal: OlympicProblem = { id: 'p', origin: 'pessoal', source: { competition: ' olimpíada exemplo ', year: 2020, number: '1' }, url: 'https://example.org', skills: [], requires: [], difficulty: 1, techniques: ['casos'] }
  const filters = { source: sourceKey('Olimpíada Exemplo'), band: 'forte', type: 'logica', technique: 'casos' }
  expect(sourceKey(personal.source.competition)).toBe(sourceKey('Olimpíada Exemplo'))
  expect(matchesBankFilters(personal, undefined, filters)).toBe(true)
  expect(matchesBankFilters(personal, undefined, { ...filters, source: 'olimpíada modelo' })).toBe(false)
  expect(matchesBankFilters(personal, undefined, { ...filters, technique: 'simetria' })).toBe(false)
  expect(matchesBankFilters({ ...personal, origin: 'atlas' }, undefined, filters)).toBe(false)
  expect(personal.source.competition).toBe(' olimpíada exemplo ')
})
