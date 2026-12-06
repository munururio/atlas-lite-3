import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

// DADOS DE TESTE — fictícios. Um aparelho com algumas semanas de uso nas três áreas.
const TODAY = new Date('2026-10-21T10:00:00')
const at = '2026-10-15T10:00:00.000Z'
const seed = {
  'atlas.state.v1': {
    version: 1,
    catalogVersion: 2,
    records: {
      'modulo-a.aula-1': { itemId: 'modulo-a.aula-1', status: 'done', updatedAt: at, completedAt: at, notes: 'revisar' },
      'modulo-b.aula-2': { itemId: 'modulo-b.aula-2', status: 'in_progress', updatedAt: at },
    },
    reviews: [{ id: 'rv-1', itemId: 'modulo-a.aula-1', dueAt: '2026-10-21T03:00:00.000Z' }],
    moduleOrigins: {},
    customModules: [],
    customItems: [],
    settings: {},
    knowledge: {
      declared: { 'cnt.pfc': { level: 'teoria', at }, 'fun.fracoes': { level: 'domino', at }, 'fun.algebra-basica': { level: 'uso', at } },
      flags: { 'cnt.pfc': { difficulty: true } },
      watchedModules: {},
      keepUnPractice: true,
    },
  },
  'atlas.exams.v1': {
    version: 1,
    created: [{ id: 'local-1', subject: 'Física', date: '2026-10-24', type: 'trimestral', difficulty: 'dificil', done: false }],
    imported: {},
    prep: [{ date: '2026-10-20', examId: 'local-1' }],
  },
  'atlas.settings.v1': { version: 1, planner: { dailyMinutes: 120, schoolDailyMinutes: 30 } },
}
const KEYS = Object.keys(seed)

/** O conteúdo das três chaves, sem as versões dos itens (são de cada aparelho, e não vão no backup). */
const stored = (page: Page) =>
  page.evaluate((keys) => Object.fromEntries(keys.map((k) => {
    const value = JSON.parse(localStorage.getItem(k) ?? 'null')
    if (value) delete value.sync
    return [k, value]
  })), KEYS)

/** O texto das telas que o backup precisa reproduzir. */
async function screens(page: Page) {
  await page.goto('/#/')
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible()
  const today = await page.locator('main').innerText()
  await page.goto('/#/aprender')
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible()
  const trail = await page.locator('main').innerText()
  return { today, trail }
}

async function pickFile(page: Page, button: string, file: string | { name: string; mimeType: string; buffer: Buffer }) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: button, exact: true }).click()
  await (await chooser).setFiles(file)
}

test('backup: exportar, limpar, importar e ver o mesmo Hoje e a mesma Trilha', async ({ context, page }, testInfo) => {
  await page.clock.setFixedTime(TODAY)
  const errors: string[] = []
  // erros de todas as abas. Com o relógio falso, um erro lançado dentro de um timer sai como
  // console.error, não como pageerror; por isso os dois
  context.on('weberror', (e) => errors.push(e.error().message))
  context.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })

  await page.goto('/#/')
  await page.evaluate((data) => {
    localStorage.clear()
    for (const [key, value] of Object.entries(data)) localStorage.setItem(key, JSON.stringify(value))
  }, seed)
  await page.reload()
  const before = await screens(page)
  const saved = await stored(page)

  // exportar: o download sai do clique
  await page.getByRole('navigation', { name: 'Acesso secundário' }).getByRole('link', { name: 'Configurações', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Seus dados', exact: true }), 'Configurações tem a seção Seus dados').toBeVisible()
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Baixar backup' }).click()
  const download = await downloading
  const file = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(file)
  expect(file, 'nome do arquivo com a data').toMatch(/atlas-backup-2026-10-21-\d{4}\.json$/)
  const backup = JSON.parse(readFileSync(file, 'utf8'))
  expect(Object.keys(backup), 'formato { app, schemaVersion, exportedAt, data }').toEqual(['app', 'schemaVersion', 'exportedAt', 'data'])
  expect(backup.app, 'app atlas').toBe('atlas')
  expect(backup.schemaVersion, 'schemaVersion 1').toBe(1)
  expect(Object.keys(backup.data), 'as três chaves').toEqual(KEYS)
  await expect(page.getByText('Backup baixado').first(), 'aviso do download').toBeVisible()

  // conferir: o arquivo baixado é lido, validado e comparado
  await pickFile(page, 'Conferir', file)
  await expect(page.getByText('Arquivo válido e igual ao que está neste aparelho.'), 'conferir: igual ao aparelho').toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Fechar', exact: true }).last().click()

  // limpar
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  const cleared = await screens(page)
  expect(cleared.today, 'sem dados, Hoje muda (o teste compara algo de verdade)').not.toBe(before.today)
  expect(cleared.trail, 'sem dados, a Trilha muda').not.toBe(before.trail)

  // conferir agora mostra a diferença, sem mudar nada
  await page.goto('/#/configuracoes')
  await pickFile(page, 'Conferir', file)
  await expect(page.getByText(/Arquivo válido, mas diferente deste aparelho em: progresso de matemática, agenda, preferências/), 'conferir: diferenças por área').toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Fechar', exact: true }).last().click()
  expect(await page.evaluate(() => localStorage.getItem('atlas.state.v1')), 'conferir não grava nada').toBeNull()

  // importar: resumo, confirmação e cópia para desfazer
  await pickFile(page, 'Restaurar', file)
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Restaurar backup' }), 'restaurar abre o resumo').toBeVisible()
  await expect(dialog.getByText(/^Backup de 21 de outubro de 2026/), 'resumo com a data').toBeVisible()
  await expect(dialog.getByRole('row', { name: 'Atividades concluídas 1 0' }), 'resumo: contagens do arquivo e do aparelho').toBeVisible()
  await expect(dialog.getByRole('row', { name: 'Provas criadas no app 1 0' }), 'resumo: agenda').toBeVisible()
  await expect(dialog.getByRole('row', { name: 'Ajustes 2 0' }), 'resumo: preferências').toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('atlas.state.v1')), 'nada muda antes de confirmar').toBeNull()
  await dialog.getByRole('button', { name: 'Restaurar', exact: true }).click()
  await expect(page.getByText('Backup restaurado').first(), 'restaurado, com desfazer').toBeVisible()
  await expect(page.getByText('Cópia para desfazer'), 'cópia para desfazer guardada').toBeVisible()

  // o mesmo estado nas três áreas, e as mesmas telas, antes e depois de reabrir o app
  expect(await stored(page), 'as três chaves voltam iguais').toEqual(saved)
  expect(await screens(page), 'mesmo Hoje e mesma Trilha').toEqual(before)
  await page.reload()
  expect(await screens(page), 'mesmo Hoje e mesma Trilha depois de recarregar').toEqual(before)

  // arquivo inválido ou de versão futura: recusado com o motivo
  const rawBefore = await page.evaluate((keys) => keys.map((k) => localStorage.getItem(k)), KEYS)
  await page.goto('/#/configuracoes')
  await pickFile(page, 'Restaurar', { name: 'outro.json', mimeType: 'application/json', buffer: Buffer.from('{"app":"outro"}') })
  await expect(page.getByRole('heading', { name: 'Arquivo recusado' }), 'arquivo de outro app recusado').toBeVisible()
  await expect(page.getByText('Este arquivo não é um backup do Atlas.'), 'com o motivo').toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Fechar', exact: true }).last().click()
  const future = Buffer.from(JSON.stringify({ ...backup, schemaVersion: 2 }))
  await pickFile(page, 'Restaurar', { name: 'futuro.json', mimeType: 'application/json', buffer: future })
  await expect(page.getByText(/versão mais nova do Atlas/), 'versão futura recusada').toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Fechar', exact: true }).last().click()
  expect(await page.evaluate((keys) => keys.map((k) => localStorage.getItem(k)), KEYS), 'arquivo recusado não muda nada').toEqual(rawBefore)

  // desfazer volta ao aparelho limpo; e dá para refazer
  await page.getByRole('button', { name: 'Voltar a esta cópia' }).click()
  await page.getByRole('button', { name: 'Voltar à cópia' }).click()
  // antes não havia progresso: ele volta vazio, com uma lápide para cada item que o backup trouxe (PR-S1)
  expect(await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('atlas.state.v1') ?? 'null')
    return !!s && !Object.keys(s.records).length && Object.keys(s.sync.items).length > 0 && Object.values(s.sync.items).every((v) => (v as { deleted?: boolean }).deleted)
  }), 'desfazer: volta ao que havia antes').toBe(true)
  expect(await screens(page), 'desfazer: Hoje e Trilha de antes da restauração').toEqual(cleared)
  await page.goto('/#/configuracoes')
  await page.getByRole('button', { name: 'Voltar a esta cópia' }).click()
  await page.getByRole('button', { name: 'Voltar à cópia' }).click()
  expect(await stored(page), 'refazer: o backup volta').toEqual(saved)

  // layouts, com o resumo aberto
  for (const [w, h] of [[360, 780], [390, 844], [768, 1024], [1280, 860]]) {
    await page.setViewportSize({ width: w, height: h })
    await page.goto('/#/configuracoes')
    await pickFile(page, 'Restaurar', file)
    await expect(page.getByRole('heading', { name: 'Restaurar backup' })).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    if (overflow > 0) errors.push(`${w} configurações: overflow ${overflow}px`)
    await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click()
  }

  expect(errors, 'sem erros de runtime/overflow').toEqual([])
})
