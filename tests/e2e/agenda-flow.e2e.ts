import { expect, test } from '@playwright/test'

// o roteiro antigo usava a data real; aqui o relógio fica fixo numa quarta-feira
const TODAY = new Date('2026-10-21T10:00:00')
const key = (offset: number) => { const d = new Date(TODAY); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

test('agenda: estado vazio, criar e editar prova, duas no mesmo dia, dias que faltam, progresso de matemática intocado', async ({ context, page }) => {
  await page.clock.setFixedTime(TODAY)
  const errors: string[] = []
  // erros de todas as abas. Com o relógio falso, um erro lançado dentro de um timer sai como
  // console.error, não como pageerror; por isso os dois
  context.on('weberror', (e) => errors.push(e.error().message))
  context.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })

  // progresso de matemática já existente (v0.1)
  await page.goto('/#/')
  const math = JSON.stringify({ version: 1, catalogVersion: 2, records: { 'mod-1.aula-3': { itemId: 'mod-1.aula-3', status: 'done', updatedAt: TODAY.toISOString() } }, reviews: [], moduleOrigins: {}, customModules: [], customItems: [], settings: {} })
  await page.evaluate((m) => { localStorage.clear(); localStorage.setItem('atlas.state.v1', m) }, math)
  await page.reload()
  // ao abrir, o app só acrescenta a versão de cada item (PR-S1); o conteúdo fica igual
  const mathOpened = await page.evaluate(() => localStorage.getItem('atlas.state.v1') ?? '')
  const { sync, ...mathContent } = JSON.parse(mathOpened)
  expect(mathContent, 'migração das versões preserva o progresso').toEqual(JSON.parse(math))
  expect(Object.keys(sync.items), 'migração das versões: um item por atividade').toEqual(['record:mod-1.aula-3'])
  await expect(page.getByText('Habilidade em foco').first(), 'Hoje: habilidade em foco do caminho (progresso guardado; conferido no fim)').toBeVisible()
  // PR3 (02-arquitetura-proposta.md, seção 7): sem provas, Hoje não mostra seção nenhuma, nem o "Nenhuma prova marcada."
  await expect(page.getByRole('region', { name: 'Provas', exact: true }), 'Hoje: sem provas, nenhuma seção de provas').toHaveCount(0)
  await expect(page.getByText('Nenhuma prova marcada.'), 'Hoje: sem o estado vazio repetido').toHaveCount(0)

  // a Agenda fica a 1 toque, no acesso secundário (antes, pelo atalho da seção de provas de Hoje)
  await page.getByRole('navigation', { name: 'Acesso secundário' }).getByRole('link', { name: 'Agenda', exact: true }).click()
  await expect(page.getByText('Nenhuma prova cadastrada').first(), 'Agenda vazia: estado vazio').toBeVisible()
  const nav = page.getByRole('navigation', { name: 'Principal' }).last()
  const secondaryNav = page.getByRole('navigation', { name: 'Acesso secundário' })
  await expect(secondaryNav.getByRole('link', { name: 'Agenda', exact: true }), 'Agenda marcada como ativa no acesso secundário').toHaveAttribute('data-active', 'true')
  await expect(nav.getByRole('link'), 'navegação com 4 destinos').toHaveCount(4)

  const add = async ({ subject, date, type, difficulty, notes }: { subject: string, date: string, type: string, difficulty: string, notes?: string }) => {
    await page.getByRole('button', { name: 'Nova prova' }).first().click()
    await page.getByPlaceholder('Ex.: Física').fill(subject)
    await page.locator('input[type=date]').fill(date)
    await page.getByRole('button', { name: type, exact: true }).click()
    await page.getByRole('button', { name: difficulty, exact: true }).click()
    if (notes) await page.getByPlaceholder(/Conteúdo/).fill(notes)
    await page.getByRole('button', { name: 'Adicionar prova', exact: true }).click()
    await page.waitForTimeout(150)
  }
  await add({ subject: 'Física', date: key(3), type: 'Trimestral', difficulty: 'Difícil', notes: 'Óptica, cap. 4' })
  await add({ subject: 'Química', date: key(3), type: 'Simulado', difficulty: 'Normal' })
  await add({ subject: 'História', date: key(12), type: 'Formativa', difficulty: 'Leve' })
  await expect(page.getByText('Prova adicionada').first(), 'criação com toast').toBeVisible()

  // mesma data: duas avaliações distintas
  await page.getByRole('button', { name: /2 provas$/ }).click()
  await expect(page.locator('section[aria-labelledby=day-heading] li'), 'duas provas distintas no mesmo dia').toHaveCount(2)

  // edição
  await page.locator('section[aria-labelledby=day-heading]').getByRole('button', { name: /Química/ }).last().click()
  await page.getByRole('button', { name: 'Difícil', exact: true }).click()
  await page.getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByText('Simulado · Difícil').first(), 'edição salva').toBeVisible()

  // realizada (atalho) + desfazer
  await page.getByRole('button', { name: /Física: marcar como realizada/ }).click()
  await expect(page.getByRole('button', { name: /Física: realizada/ }).first(), 'marcar como realizada').toBeVisible()

  // exclusão + desfazer
  await page.getByRole('button', { name: /História/ }).first().click()
  await page.getByRole('button', { name: 'Excluir', exact: true }).click()
  await page.getByRole('button', { name: 'Excluir prova' }).click()
  await expect(page.getByRole('button', { name: /História/ }), 'exclusão').toHaveCount(0)
  await page.getByRole('button', { name: 'Desfazer' }).click()
  await expect(page.getByRole('button', { name: /História/ }).first(), 'desfazer exclusão').toBeVisible()

  // persistência
  await page.reload()
  await expect(page.getByText('Simulado · Difícil').first(), 'edição persiste após recarregar').toBeVisible()
  const stored = await page.evaluate(() => ({ exams: JSON.parse(localStorage.getItem('atlas.exams.v1') ?? 'null'), math: localStorage.getItem('atlas.state.v1') }))
  expect(stored.exams.created, 'agenda salva em atlas.exams.v1').toHaveLength(3)
  expect(stored.exams.created.find((e: { subject: string }) => e.subject === 'Física').done, 'agenda salva em atlas.exams.v1').toBeTruthy()
  expect(stored.math, 'progresso de matemática intocado').toBe(mathOpened)

  // Hoje mostra as próximas
  await page.goto('/#/')
  await expect(page.getByText('em 3 dias').first(), 'Hoje: quantos dias faltam').toBeVisible()
  await expect(page.getByText(/^Física/), 'Hoje: prova realizada não aparece').toHaveCount(0)
  await page.getByRole('link', { name: /Química/ }).click()
  await expect(page.locator('section[aria-labelledby=day-heading] li').first(), 'Hoje → Agenda abre no dia da prova').toBeVisible()

  // apagar progresso de matemática preserva as provas
  await page.goto('/#/')
  await secondaryNav.getByRole('link', { name: 'Configurações', exact: true }).click()
  await page.getByRole('button', { name: 'Apagar progresso de matemática' }).click()
  await page.getByRole('button', { name: 'Apagar progresso', exact: true }).click()
  expect(await page.evaluate(() => !!localStorage.getItem('atlas.exams.v1')), 'Apagar progresso preserva a agenda').toBe(true)

  // layouts
  for (const [w, h] of [[360, 780], [390, 844], [768, 1024], [1280, 860]]) {
    await page.setViewportSize({ width: w, height: h })
    for (const [name, path] of [['hoje', '/#/'], ['agenda', `/#/agenda?dia=${key(3)}`]]) {
      await page.goto(path)
      await page.waitForTimeout(500)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      if (overflow > 0) errors.push(`${w} ${name}: overflow ${overflow}px`)
    }
  }
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('/#/agenda')
  await page.getByRole('button', { name: 'Nova prova' }).first().click()
  await page.waitForTimeout(400)

  expect(errors, 'sem erros de runtime/overflow').toEqual([])
})
