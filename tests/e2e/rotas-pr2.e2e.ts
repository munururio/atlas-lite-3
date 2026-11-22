import { expect, test, type Page } from '@playwright/test'

const primary = (page: Page) => page.getByRole('navigation', { name: 'Principal' })
const secondary = (page: Page) => page.getByRole('navigation', { name: 'Acesso secundário' })
const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name, level: 1 })

// Cada caso de redirecionamento tem uma entrada anterior. Voltar deve pular a URL
// antiga, e Avançar deve abrir a URL canônica com os mesmos parâmetros.
const redirects = [
  { old: '/trilha', canonical: '/aprender', title: 'Aprender' },
  { old: '/trilha?ver=habilidades', canonical: '/aprender?ver=habilidades', title: 'Aprender', tab: 'Habilidades' },
  { old: '/trilha?ver=materiais', canonical: '/aprender/biblioteca', title: 'Biblioteca' },
  { old: '/desafios?nova=1&habilidade=cnt.pfc', canonical: '/treinar?nova=1&habilidade=cnt.pfc', title: 'Banco olímpico' },
  { old: '/progresso', canonical: '/evolucao', title: 'Progresso' },
]

for (const { old, canonical, title, tab } of redirects) {
  test(`compatibilidade de rota: ${old} vai para ${canonical} com replace`, async ({ page }) => {
    const path = (route: string) => `${route}${route.includes('?') ? '&' : '?'}origem=atalho&origem=favorito#marca`
    await page.goto('/#/')
    await heading(page, /.+/).waitFor()
    await page.goto(`/#${path(old)}`)
    await expect(page).toHaveURL(url => url.hash === `#${path(canonical)}`)
    await heading(page, title).waitFor()

    if (old.startsWith('/desafios')) {
      const form = page.getByRole('dialog', { name: 'Cadastrar desafio' })
      await expect(form).toBeVisible()
      await expect(form.getByRole('checkbox', { name: 'Princípio fundamental da contagem', exact: true })).toBeChecked()
    }
    if (tab) await expect(page.getByRole('button', { name: tab })).toHaveAttribute('aria-pressed', 'true')

    await page.goBack()
    await expect(page).toHaveURL(url => url.hash === '#/')
    await page.goForward()
    await expect(page).toHaveURL(url => url.hash === `#${path(canonical)}`)
  })
}

test('compatibilidade de rota: /trilha/:moduleId continua abrindo o módulo', async ({ page }) => {
  await page.goto('/#/trilha/mod-2?origem=favorito')
  await expect(page).toHaveURL(url => url.hash === '#/trilha/mod-2?origem=favorito')
  await expect(page.getByRole('link', { name: /Materiais do módulo/ })).toHaveAttribute('href', /mod=MOD-2&type=materiais$/)
})

test('compatibilidade das rotas mantidas: Revisão, Agenda, Semana, Habilidade, Estudar, Ponto de partida', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-21T10:00:00'))
  await page.addInitScript(() => {
    localStorage.setItem('atlas.state.v1', JSON.stringify({
      version: 1,
      records: {},
      reviews: [{ id: 'antecipada', itemId: 'mod-2.exemplo-01', dueAt: '2026-10-25T12:00:00.000Z' }],
      moduleOrigins: {},
      customModules: [],
      customItems: [],
      settings: {},
    }))
  })

  const unchangedRoutes = [
    ['/revisao?item=mod-2.exemplo-01', 'Revisão'],
    ['/agenda?dia=2026-10-26', 'Agenda'],
    ['/semana?dia=2026-10-26', 'Semana'],
    ['/habilidade/cnt.pfc', 'Princípio fundamental da contagem'],
    ['/estudar/mod-2.exemplo-01', 'Exemplo 01'],
    ['/ponto-de-partida', 'Ponto de partida'],
  ] as const

  for (const [path, title] of unchangedRoutes) {
    await test.step(path, async () => {
      await page.goto(`/#${path}`)
      await expect(heading(page, title)).toBeVisible()
      await expect(page).toHaveURL(url => url.hash === `#${path}`)
      if (path.startsWith('/revisao')) {
        await expect(page.getByRole('link', { name: /Exemplo 01/ })).toBeVisible()
        await expect(page.getByText(/adiantada · vence/)).toBeVisible()
      }
      if (path.startsWith('/agenda')) {
        await expect(page.getByRole('button', { name: /26 de outubro\b/ })).toHaveAttribute('aria-pressed', 'true')
      }
    })
  }
})

for (const [width, height] of [[360, 640], [390, 844], [1280, 900]]) {
  test(`Agenda e Configurações a um toque das telas principais (${width} × ${height})`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    const screens = [
      ['Hoje', '/', /.+/],
      ['Treinar', '/treinar', 'Banco olímpico'],
      ['Aprender', '/aprender', 'Aprender'],
      ['Evolução', '/evolucao', 'Progresso'],
      ['Hoje', '/semana', 'Semana'],
    ] as const
    const destinations = [['Agenda', '/agenda'], ['Configurações', '/configuracoes']] as const

    for (const [tab, path, title] of screens) {
      for (const [name, destination] of destinations) {
        await test.step(`${path} → ${name}`, async () => {
          await page.goto(`/#${path}`)
          await heading(page, title).waitFor()
          await expect(primary(page).getByRole('link', { name: tab, exact: true })).toHaveAttribute('data-active', 'true')
          const link = secondary(page).getByRole('link', { name, exact: true })
          await expect(link).toBeInViewport()
          await link.click()
          await expect(page).toHaveURL(url => url.hash === `#${destination}`)
          await expect(heading(page, name)).toBeVisible()
        })
      }
    }
  })
}

const parents = [
  ['/treinar', '/'],
  ['/evolucao', '/'],
  ['/agenda', '/'],
  ['/configuracoes', '/'],
  ['/revisao', '/aprender'],
  ['/aprender/biblioteca', '/aprender'],
  ['/ponto-de-partida', '/aprender'],
  ['/habilidade/cnt.pfc', '/aprender'],
  ['/trilha/mod-2', '/aprender/biblioteca'],
  ['/estudar/mod-2.exemplo-01', '/trilha/mod-2'],
] as const

for (const [path, parent] of parents) {
  test(`Voltar de um favorito: ${path} tem ${parent} como pai`, async ({ page }) => {
    await page.goto(`/#${path}`)
    // O rodapé da sessão imersiva também tem Voltar. Aqui exercitamos o cabeçalho.
    await page.getByRole('main').getByRole('button', { name: 'Voltar', exact: true }).first().click()
    await expect(page).toHaveURL(url => url.hash === `#${parent}`)
  })
}
