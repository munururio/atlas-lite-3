import { expect, test } from '@playwright/test'

// provas FICTÍCIAS de teste
const examsState = (list: [string, string, string][]) => JSON.stringify({ version: 1, imported: {}, created: list.map(([id, subject, date]) => ({ id, subject, date, type: 'trimestral', difficulty: 'normal', done: false })) })

test('e11: frases de contexto (sessão, véspera de Português, várias provas)', async ({ context, page }) => {
  await context.clock.setFixedTime(new Date('2026-10-21T10:00:00'))
  const errs: string[] = []
  // erros de todas as abas. Com o relógio falso, um erro lançado dentro de um timer sai como
  // console.error, não como pageerror; por isso os dois
  context.on('weberror', (e) => errs.push(e.error().message))
  context.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })
  // enquanto o banco carrega, Hoje mostra um título provisório; a frase de contexto só aparece depois
  const h1 = async () => {
    await expect(page.locator('main h1').first()).not.toHaveText('Seu treino de hoje')
    return (await page.locator('main h1').first().innerText()).trim()
  }
  const nav = () => page.getByRole('navigation', { name: 'Principal' }).last()

  await page.goto('/#/'); await page.evaluate(() => localStorage.clear()); await page.reload()
  const study = await h1()
  expect(study, `dia de sessão: frase de estudo ("${study}")`).toMatch(/estudar|ideias|cardápio|possibilidades|problema|combinatória|sessão/i)
  await nav().getByRole('link', { name: 'Aprender' }).click(); await page.waitForURL(/#\/aprender$/)
  await nav().getByRole('link', { name: 'Hoje' }).click(); await page.waitForURL(/#\/$/)
  await page.waitForFunction(() => !/^Aprender/.test(document.querySelector('main h1')?.textContent ?? 'Aprender'))
  const back = await h1()
  expect(back, `a frase não troca ao navegar pelo app ("${back}")`).toBe(study)

  await page.evaluate((v) => localStorage.setItem('atlas.exams.v1', v), examsState([['local-pt', 'Português', '2026-10-22']]))
  await page.reload()
  const eve = await h1()
  expect(eve, `véspera de Português: reclama de Português ("${eve}")`).toMatch(/Português/)

  await page.evaluate((v) => localStorage.setItem('atlas.exams.v1', v), examsState([
    ['local-bio', 'Biologia', '2026-10-22'], ['local-his', 'História', '2026-10-22'], ['local-fis', 'Física', '2026-10-22'],
  ]))
  await page.reload()
  const many = await h1()
  expect(many, `Cenário A: três provas amanhã ("${many}")`).toMatch(/Três provas|Biologia, Física e História/)

  // outra visita (nova aba): a frase pode mudar, mas continua da mesma situação
  const seen = new Set<string>()
  for (let i = 0; i < 6; i++) {
    const tab = await context.newPage()
    await tab.goto('/#/')
    await expect(tab.locator('main h1').first()).not.toHaveText('Seu treino de hoje')
    seen.add((await tab.locator('main h1').first().innerText()).trim())
    await tab.close()
  }
  expect([...seen].filter((l) => !/Três provas|Biologia, Física e História/.test(l)), 'novas visitas: frases da mesma situação').toEqual([])
  test.info().annotations.push({ type: 'frases vistas', description: [...seen].join(' | ') })

  for (const [w, h] of [[360, 780], [768, 1024], [1280, 860]]) {
    await page.setViewportSize({ width: w, height: h })
    await page.goto('/#/'); await page.waitForTimeout(300)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    if (overflow > 0) errs.push(`${w}: overflow ${overflow}px`)
  }
  expect(errs, 'sem erros de runtime/overflow').toEqual([])
})
