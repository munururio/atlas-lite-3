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
] as const

for (const [path, parent] of parents) {
  test(`Voltar de um favorito: ${path} tem ${parent} como pai`, async ({ page }) => {
    await page.goto(`/#${path}`)
    // O rodapé da sessão imersiva também tem Voltar. Aqui exercitamos o cabeçalho.
    await page.getByRole('main').getByRole('button', { name: 'Voltar', exact: true }).first().click()
    await expect(page).toHaveURL(url => url.hash === `#${parent}`)
  })
}
