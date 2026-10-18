import { describe, expect, it } from 'vitest'
import { httpsUrl } from '../config'
import { catalogModules } from '../data/demo'
import { courseLinkFor } from './courseLink'

describe('courseLinkFor', () => {
  const general = 'https://exemplo.invalid/curso'

  it('usa o link mais específico disponível', () => {
    expect(courseLinkFor({ url: 'https://a.invalid/aula' }, { url: 'https://a.invalid/mod' }, general)?.scope).toBe('item')
    expect(courseLinkFor({}, { url: 'https://a.invalid/mod' }, general)).toMatchObject({
      scope: 'module',
      url: 'https://a.invalid/mod',
      label: 'Materiais do módulo no curso',
    })
    expect(courseLinkFor({}, {}, general)).toMatchObject({ scope: 'general', url: general })
  })

  it('sem link cadastrado nem configurado, não inventa nenhum', () => {
    expect(courseLinkFor({}, {}, undefined)).toBeUndefined()
    expect(courseLinkFor(undefined, undefined, undefined)).toBeUndefined()
  })
})

describe('httpsUrl (link geral configurável)', () => {
  it('aceita só endereços https válidos', () => {
    expect(httpsUrl('https://exemplo.invalid/x')).toBe('https://exemplo.invalid/x')
    expect(httpsUrl('  https://exemplo.invalid  ')).toBe('https://exemplo.invalid/')
    for (const bad of [undefined, '', '   ', 'http://exemplo.invalid', 'javascript:alert(1)', 'não é url', 42]) {
      expect(httpsUrl(bad)).toBeUndefined()
    }
  })
})
