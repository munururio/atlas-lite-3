import { expect, test, type Page } from '@playwright/test'

const weekChunk = /\/assets\/WeekPage-[^/]+\.js$/

const savedData = (page: Page) => page.evaluate(() => Object.fromEntries(Object.entries(localStorage)))

async function openBrokenWeek(page: Page) {
  await page.goto('/#/estudar/mod-1.resumo')
  const note = page.getByRole('textbox', { name: 'Nota (opcional)' })
  await note.fill('Rever os exemplos')
  await note.blur()
  const before = await savedData(page)
  expect(before['atlas.state.v1'], 'a nota está gravada antes da falha').toContain('Rever os exemplos')

  await page.route(weekChunk, (route) => route.abort())
  await page.goto('/#/semana')
  await expect(page.getByRole('heading', { name: 'Falha ao carregar a tela' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Tentar de novo', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Voltar a Hoje', exact: true })).toBeVisible()
  expect(await savedData(page), 'a falha preserva o localStorage').toEqual(before)
  return before
}

test('erro de rota lazy: Tentar de novo abre a tela e preserva os dados', async ({ page }) => {
  const before = await openBrokenWeek(page)
  await page.unroute(weekChunk)
  await page.getByRole('button', { name: 'Tentar de novo', exact: true }).click()
  await expect(page).toHaveURL(/#\/semana$/)
  await expect(page.getByRole('heading', { name: 'Semana', exact: true })).toBeVisible()
  expect(await savedData(page), 'recarregar a rota preserva o localStorage').toEqual(before)
})

test('erro de rota lazy: Voltar a Hoje funciona enquanto a falha persiste', async ({ page }) => {
  const before = await openBrokenWeek(page)
  await page.getByRole('link', { name: 'Voltar a Hoje', exact: true }).click()
  await expect(page).toHaveURL(/#\/$/)
  // PR3: sem prova na janela, Hoje não mostra a região "Provas"; o marcador de Hoje carregado passa a ser o cartão do
  // topo (o nome dele depende do dia: este teste usa a data real)
  await expect(page.getByRole('region', { name: /^(Agora|Em andamento|Próxima sessão|Sessão concluída|Plano da semana|Matemática)$/ }), 'conteúdo de Hoje carregado').toBeVisible()
  expect(await savedData(page), 'voltar a Hoje preserva o localStorage').toEqual(before)
})
