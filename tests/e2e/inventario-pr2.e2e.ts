import { expect, test, type Locator, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import type { KnowledgeState } from '../../src/curriculum/knowledge'
import type { AtlasState } from '../../src/state/store'
import type { ExamState } from '../../src/state/agenda'

const WEDNESDAY = new Date('2026-10-21T10:00:00')
const BEFORE = '2026-10-19T12:00:00.000Z'
const PFC = 'Princípio fundamental da contagem'
const FIRST_PROBLEM = 'Olimpíada Exemplo 2005 · Nível 2 · 2ª fase · Questão 2'
const PRACTICE = 'mod-4.lista-1'
const knowledge: KnowledgeState = {
  declared: { 'cnt.pfc': { level: 'uso', at: BEFORE } },
  flags: {}, watchedModules: {}, keepUnPractice: true,
}
const exams: ExamState = {
  version: 1,
  imported: {},
  created: [{ id: 'local-inventario', subject: 'Geografia', date: '2026-10-26', type: 'trimestral', difficulty: 'normal', done: false }],
}

const main = (page: Page) => page.getByRole('main')
const link = (scope: Page | Locator, name: string | RegExp) => scope.getByRole('link', { name, exact: typeof name === 'string' })
const button = (scope: Page | Locator, name: string | RegExp) => scope.getByRole('button', { name, exact: typeof name === 'string' })
const region = (page: Page, name: string | RegExp) => main(page).getByRole('region', { name, exact: typeof name === 'string' })
const mainTab = (page: Page, name: string) => link(page.getByRole('navigation', { name: 'Principal' }), name)
const secondaryLink = (page: Page, name: string) => link(page.getByRole('navigation', { name: 'Acesso secundário' }), name)
const title = (page: Page, name: string | RegExp) => main(page).getByRole('heading', { level: 1, name })

async function seed(page: Page, progress: Partial<AtlasState> = {}, agenda?: ExamState) {
  await page.addInitScript(({ progress, agenda }) => {
    if (sessionStorage.getItem('inventory-seeded')) return
    sessionStorage.setItem('inventory-seeded', 'true')
    localStorage.setItem('atlas.state.v1', JSON.stringify({
      version: 1, records: {}, reviews: [], moduleOrigins: {}, customModules: [], customItems: [], settings: {}, ...progress,
    }))
    if (agenda) localStorage.setItem('atlas.exams.v1', JSON.stringify(agenda))
  }, { progress, agenda })
}

// O orçamento é para chegar à função. Interações dentro da tela são exercitadas
// quando necessárias para mostrar a próxima função do inventário, como o 2º toque.
async function fromToday(page: Page, url = '/') {
  await page.goto(`${url}#/`)
  let touches = 0
  return async (control: Locator) => {
    touches += 1
    expect(touches, 'toques a partir de Hoje').toBeLessThanOrEqual(3)
    await expect(control).toHaveAccessibleName(/\S/)
    await control.click()
  }
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(WEDNESDAY)
})

test('inventário de Hoje: plano, escola, avisos, frase, provas, foco e ponto de partida', async ({ page }) => {
  await seed(page, {}, exams)
  const touch = await fromToday(page)

  await test.step('Sessão do dia, tarefas, tempo olímpico, Começar', async () => {
    await expect(main(page).getByText('Sessão de hoje · obrigatória', { exact: true })).toBeVisible()
    await expect(link(main(page), /^Começar: PFC/)).toBeVisible()
  })
  await test.step('Concluir e adiar tarefa do curso', async () => {
    // PR3: o roteiro começa recolhido; abrir é 1 toque
    await touch(button(main(page), /^Ver o roteiro/))
    const plan = region(page, PFC)
    await expect(button(plan, /: marcar como concluída$/).first()).toBeVisible()
    await expect(button(plan, /^Adiar .* para a próxima sessão$/).first()).toBeVisible()
  })
  await test.step('Preparação escolar e resumo das provas', async () => {
    await expect(button(region(page, 'Escola hoje'), 'Estudar Geografia: marcar como feita')).toBeVisible()
    await expect(link(region(page, 'Provas'), /Geografia/)).toBeVisible()
  })
  await test.step('Frase do dia, habilidade em foco com anel e chamada para o ponto de partida', async () => {
    await expect(title(page, /\S/)).toBeVisible()
    const focus = link(region(page, 'Habilidade em foco'), /atividades do curso concluídas/)
    await expect(focus).toBeVisible()
    await expect(focus.locator('svg[role="img"]')).toBeVisible()
    // PR3b, ponto 4: o acesso diz o que faz ("Definir o ponto de partida"), logo abaixo do roteiro
    await expect(link(region(page, 'Ponto de partida'), 'Definir o ponto de partida')).toBeVisible()
  })
  await test.step('Só problemas hoje e aviso do planejador', async () => {
    const onlyProblems = button(main(page), 'Só problemas hoje')
    await expect(onlyProblems).toHaveAttribute('aria-pressed', 'false')
    await touch(onlyProblems)
    // PR3: os avisos do planejador ficam sob demanda, a 1 toque
    await touch(button(main(page), /^Avisos do plano/))
    await expect(main(page).getByText(/^Só problemas hoje: \d+ atividades do curso ficam para a próxima sessão\.$/)).toBeVisible()
  })
})

test('inventário de Hoje: adiantar a sessão quando o dia está indisponível', async ({ page }) => {
  await seed(page, { planner: { unavailable: ['2026-10-21'], postponed: {} } })
  await fromToday(page)
  await expect(link(main(page), /^Adiantar: /)).toBeVisible()
})

test('inventário de Hoje: troca, conferência, registro, pausa, ajuda e segundo toque', async ({ page }) => {
  await seed(page, { knowledge })
  const touch = await fromToday(page)
  // PR3b: o tempo olímpico fica dentro do roteiro. PR4a (D2): o botão principal abre o problema em tela própria e não
  // abre mais o roteiro; o roteiro é aberto antes, com 1 toque
  await touch(button(main(page), /^Ver o roteiro/))
  await expect(main(page).getByText(/^Tempo olímpico:/)).toBeVisible()
  await touch(button(main(page), `Começar: ${FIRST_PROBLEM}`))

  const problem = region(page, FIRST_PROBLEM)
  const swap = problem.getByRole('group', { name: `Trocar o problema: ${FIRST_PROBLEM}` })
  for (const action of ['Mais fácil', 'Mais difícil', 'Outro']) await expect(button(swap, action)).toBeVisible()
  await expect(problem.getByRole('group', { name: 'Conferir resposta' })).toBeVisible()
  await expect(button(problem, 'Pedir dica')).toBeVisible()
  const attempt = problem.getByRole('group', { name: `Registrar tentativa: ${FIRST_PROBLEM}` })
  await expect(button(attempt, 'Pausar')).toBeVisible()
  await touch(button(attempt, 'Não soube começar'))
  await expect(button(main(page).getByRole('group', { name: 'O que faltou' }), 'Teoria')).toBeVisible()
})

test('inventário de Hoje: continuar e ver a próxima ajuda após três sessões em andamento', async ({ page }) => {
  await seed(page, {
    knowledge,
    olympic: {
      problems: [], attempts: [],
      inProgress: { 'p-3': { pauses: ['2026-10-14T15:00:00.000Z', '2026-10-17T15:00:00.000Z', '2026-10-20T15:00:00.000Z'] } },
    },
  })
  const touch = await fromToday(page)
  await touch(button(main(page), `Continuar: ${FIRST_PROBLEM}`))
  await expect(region(page, FIRST_PROBLEM).getByText(/^Em andamento há 3 sessões ou mais:.*próxima ajuda/)).toBeVisible()
  await expect(button(region(page, FIRST_PROBLEM), 'Pedir dica')).toBeVisible()
})

test('inventário de Semana: dias, Esta, Próxima, prévia e disponibilidade', async ({ page }) => {
  const touch = await fromToday(page)
  await touch(link(main(page), 'Semana'))
  await expect(title(page, 'Semana')).toBeVisible()
  await expect(button(main(page), 'Esta')).toHaveAttribute('aria-pressed', 'true')
  await touch(button(main(page), 'Próxima'))
  await expect(main(page).getByText(/^Prévia: supõe feito/)).toBeVisible()
  await expect(main(page).getByRole('switch', { name: /: disponível$/ })).toHaveCount(7)
  await touch(main(page).getByRole('switch', { name: 'Segunda 26: disponível' }))
  await expect(main(page).getByRole('switch', { name: 'Segunda 26: indisponível' })).toHaveAttribute('aria-checked', 'false')
})

test('inventário de Aprender: etapas do Caminho, áreas e detalhe da Habilidade', async ({ page }) => {
  await seed(page, { knowledge, records: { [PRACTICE]: { itemId: PRACTICE, status: 'done', updatedAt: BEFORE, completedAt: BEFORE } } })
  const touch = await fromToday(page)
  await touch(mainTab(page, 'Aprender'))
  await expect(button(main(page), 'Caminho')).toHaveAttribute('aria-pressed', 'true')
  for (const step of ['Agora · etapa 1', 'No próximo mês', 'Depois', 'Prontas para desafios']) {
    await expect(region(page, step)).toBeVisible()
  }
  await touch(button(main(page), 'Habilidades'))
  const area = region(page, /^Contagem e probabilidade/)
  await touch(link(area, /^Princípio fundamental da contagem/))

  await expect(title(page, PFC)).toBeVisible()
  await expect(main(page).getByText('Agora', { exact: true })).toBeVisible()
  await expect(region(page, /^(Praticar no curso|Prática opcional no curso)$/).getByRole('link').first()).toHaveAccessibleName(/\S/)
  const challenges = region(page, /^Desafios olímpicos/)
  // PR4a (D2): o desafio da Habilidade abre o espaço de resolução (com o registro), em tela própria e com volta à habilidade
  const resolve = challenges.getByRole('link', { name: /^Resolver: / })
  await expect(resolve).toBeVisible()
  await expect(resolve).toHaveAttribute('href', /^#\/treinar\/[^?]+\?de=habilidade&habilidade=cnt\.pfc$/)
  await expect(region(page, 'Evidência por faixa').getByRole('list', { name: 'Faixas, da mais fácil à mais difícil' })).toBeVisible()
  await expect(region(page, 'Como o Atlas sabe').getByRole('radiogroup', { name: 'Como você se avalia hoje' })).toBeVisible()
  await expect(region(page, 'Objetivos')).toBeVisible()
  await expect(region(page, 'Pré-requisitos e desbloqueios').getByRole('link').first()).toHaveAccessibleName(/\S/)
  await expect(region(page, 'Material do curso').getByRole('link', { name: /Princípio Fundamental da Contagem/i })).toBeVisible()
})

test('inventário da Biblioteca: busca, criação, módulo, origem, filtro, marcar, adicionar e excluir', async ({ page }) => {
  await seed(page, {
    customModules: [{ id: 'm-inventario', code: 'UNX', title: 'Complemento de inventário', areaId: 'mb', origin: 'complement', prerequisites: [], custom: true }],
  })
  let touch = await fromToday(page)
  await touch(mainTab(page, 'Aprender'))
  await touch(link(main(page), 'Biblioteca'))
  await expect(title(page, 'Biblioteca')).toBeVisible()
  await expect(main(page).getByRole('searchbox', { name: 'Buscar módulo ou aula' })).toBeVisible()
  await expect(button(main(page), 'Novo módulo')).toBeVisible()
  await touch(link(main(page), /MOD-4.*Princípio Fundamental da Contagem/i))
  await expect(button(main(page), /^Origem: .*Alterar$/)).toBeVisible()
  await expect(main(page).getByRole('group', { name: 'Filtrar' }).getByRole('button', { name: /^Tudo / })).toBeVisible()
  await expect(button(main(page), /PFC.*Marcar como concluída/).first()).toBeVisible()
  await expect(button(main(page), 'Adicionar atividade')).toBeVisible()

  touch = await fromToday(page)
  await touch(mainTab(page, 'Aprender'))
  await touch(link(main(page), 'Biblioteca'))
  await touch(link(main(page), /Complemento de inventário/))
  await expect(button(main(page), 'Excluir módulo')).toBeVisible()
})

test('inventário de Revisões: resumo, indicador, cartão, fila, próximas e sessão de estudo do curso', async ({ page }) => {
  await seed(page, {
    records: { [PRACTICE]: { itemId: PRACTICE, status: 'done', updatedAt: BEFORE, completedAt: BEFORE } },
    reviews: [
      { id: 'due-first', itemId: PRACTICE, dueAt: BEFORE },
      { id: 'due-next', itemId: 'mod-2.exemplo-01', dueAt: '2026-10-20T12:00:00.000Z' },
      { id: 'later', itemId: 'mod-2.exemplo-02', dueAt: '2026-10-24T12:00:00.000Z' },
    ],
  })
  const touch = await fromToday(page)
  await expect(link(region(page, 'Revisões'), '2 para revisar hoje')).toBeVisible()
  await touch(mainTab(page, 'Aprender'))
  const review = link(main(page), /^Revisões\s*, 2 pendentes$/)
  await expect(review.locator('span[aria-hidden="true"]')).toBeVisible()
  await expect(link(page.getByRole('navigation', { name: 'Principal' }), /Revisão|Revisões/)).toHaveCount(0)
  await touch(review)
  await expect(title(page, 'Revisão')).toBeVisible()
  await expect(button(main(page), 'Refiz sozinho')).toBeVisible()
  await expect(button(region(page, 'Na fila'), /Exemplo 01/)).toBeVisible()
  await expect(button(region(page, 'Próximas'), /^Revisar antes: Exemplo 02/)).toBeVisible()

  await touch(link(main(page), /Lista 1/))
  await expect(title(page, 'Lista 1')).toBeVisible()
  await expect(main(page).getByRole('radiogroup', { name: /^Como foi\?/ })).toBeVisible()
  await expect(main(page).getByRole('switch', { name: /^Comparei minha solução/ })).toBeVisible()
  await expect(main(page).getByRole('switch', { name: /^Revisar daqui a alguns dias/ })).toBeVisible()
})

test('inventário de Revisões sem dados: a demonstração continua alcançável', async ({ page }) => {
  const touch = await fromToday(page)
  await touch(mainTab(page, 'Aprender'))
  await touch(link(main(page), 'Revisões'))
  await touch(button(main(page), 'Carregar exemplos'))
  await expect(button(main(page), 'Refiz sozinho')).toBeVisible()
})

test('inventário de Treinar: filtros, grupos, cartões, cadastro, remoção e registros antigos', async ({ page }) => {
  await seed(page, {
    knowledge,
    olympic: {
      problems: [{ id: 'p-inventario', origin: 'pessoal', source: { competition: 'Olimpíada Exemplo', year: 2001, number: '12' }, url: 'https://example.org/prova', skills: ['cnt.pfc'], requires: [], difficulty: 1 }],
      attempts: [
        { id: 'anulada', problemId: 'p-6', at: BEFORE, result: 'sozinho' },
        { id: 'normal', problemId: 'p-4', at: BEFORE, result: 'sozinho' },
      ],
    },
  })
  const touch = await fromToday(page)
  await touch(mainTab(page, 'Treinar'))
  await expect(title(page, 'Banco olímpico')).toBeVisible()
  for (const filter of ['Fonte', 'Faixa', 'Técnica', 'Tipo']) {
    await expect(main(page).getByRole('combobox', { name: filter, exact: true })).toBeVisible()
  }
  await expect(button(region(page, /^Os seus/), 'Remover')).toBeVisible()
  await expect(button(main(page), 'Cadastrar desafio')).toBeVisible()

  const atlas = region(page, /^Seleção do Atlas/)
  const pfc = atlas.getByText(/^Vestibular Exemplo 2010 .* Questão 17$/).locator('xpath=ancestor::li[1]')
  await expect(pfc.getByText(/· Resolvi sozinho$/)).toBeVisible()
  // PR4a (D2): a conferência e os registros antigos ficam no espaço de resolução, aberto pelo cartão ("Resolver")
  await touch(link(pfc, /^Resolver: /))
  await expect(region(page, /Questão 155$/).getByRole('group', { name: 'Conferir resposta' }).getByRole('button', { name: 'B', exact: true })).toBeVisible()

  const again = await fromToday(page)
  await again(mainTab(page, 'Treinar'))
  await again(region(page, /^Seleção do Atlas/).locator('summary').filter({ hasText: /^Equação do 2º grau/ }))
  const annulled = region(page, /^Seleção do Atlas/).getByText(/^Vestibular Exemplo 2010 .* Questão 14$/).locator('xpath=ancestor::li[1]')
  await expect(annulled.getByRole('note', { name: 'Aviso sobre a questão' })).toBeVisible()
  await again(link(annulled, /^Resolver: /))
  await expect(region(page, /Questão 174$/).getByText(/^1 registro antigo desta questão continua guardado/)).toBeVisible()
})

test('inventário de Evolução: painel do progresso', async ({ page }) => {
  await seed(page, { olympic: { problems: [], attempts: [{ id: 'normal', problemId: 'p-4', at: BEFORE, result: 'sozinho' }] } })
  const touch = await fromToday(page)
  await touch(mainTab(page, 'Evolução'))
  await expect(title(page, 'Progresso')).toBeVisible()
  await expect(main(page).getByText('Resolvidos sozinho', { exact: true })).toBeVisible()
  await expect(main(page).getByText('Tempo estimado', { exact: true })).toBeVisible()
  await expect(link(main(page), /Princípio fundamental da contagem/)).toBeVisible()
})

test('inventário de Agenda: calendário, provas e folha', async ({ page }) => {
  await seed(page, {}, exams)
  const touch = await fromToday(page)
  await touch(secondaryLink(page, 'Agenda'))
  await expect(button(main(page), 'Mês anterior')).toBeVisible()
  await expect(button(main(page), 'Próximo mês')).toBeVisible()
  await expect(button(region(page, 'Próximas'), /^Geografia/)).toBeVisible()
  await touch(button(main(page), 'Nova prova'))
  await expect(page.getByRole('dialog', { name: 'Nova prova' })).toBeVisible()
})

test('inventário de Agenda: itens ignorados do calendário importado', async ({ page }) => {
  // O calendário real vem vazio. Sirva o mesmo app com o módulo de dados do Vite
  // acessível por URL para simular uma importação inválida só neste navegador.
  const { createServer } = await import('vite')
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const server = await createServer({ root, server: { host: '127.0.0.1', port: 0, hmr: false } })
  try {
    await server.listen()
    const url = server.resolvedUrls?.local[0]
    if (!url) throw new Error('Endereço do servidor de teste indisponível')
    await page.route('**/src/data/schoolCalendar2026.json*', route => route.fulfill({
      contentType: 'text/javascript',
      body: 'export default { version: 1, exams: [{}] }',
    }))

    const touch = await fromToday(page, url)
    await touch(secondaryLink(page, 'Agenda'))
    await touch(main(page).locator('summary').filter({ hasText: '1 item do calendário importado foi ignorado' }))
    await expect(main(page).getByText('Item 1: falta o "id".', { exact: true })).toBeVisible()
  } finally {
    await server.close()
  }
})

test('inventário de Configurações: preferências, backup e origem dos dados', async ({ page }) => {
  await page.addInitScript((savedAt) => localStorage.setItem('atlas.backup.undo.v1', JSON.stringify({
    version: 1, savedAt, saved: { 'atlas.state.v1': null, 'atlas.exams.v1': null, 'atlas.settings.v1': null },
  })), BEFORE)
  const touch = await fromToday(page)
  await touch(secondaryLink(page, 'Configurações'))
  await expect(title(page, 'Configurações')).toBeVisible()
  for (const preference of ['Preparação por dia', 'Começa', 'Tempo de estudo por dia']) {
    await expect(main(page).getByRole('radiogroup', { name: preference, exact: true }).getByRole('radio', { checked: true })).toHaveAccessibleName(/\S/)
  }
  const backup = region(page, 'Backup')
  for (const action of ['Baixar backup', 'Conferir', 'Restaurar', 'Voltar a esta cópia']) {
    await expect(button(backup, action)).toBeVisible()
  }
  const data = region(page, 'Seus dados')
  await touch(button(data, 'Sobre os dados'))
  const about = page.getByRole('dialog', { name: 'Sobre os dados' })
  await expect(about.getByText(/módulos e \d+ atividades/)).toBeVisible()
})

test('inventário de Configurações: confirmação e escopo de apagar progresso', async ({ page }) => {
  const touch = await fromToday(page)
  await touch(secondaryLink(page, 'Configurações'))
  await touch(button(region(page, 'Seus dados'), 'Apagar progresso de matemática'))
  const reset = page.getByRole('dialog', { name: 'Apagar progresso' })
  await expect(reset).toContainText(/tentativas/i)
  await expect(reset).toContainText(/autoavaliação/i)
  await expect(reset).toContainText(/revisões/i)
  await expect(reset).toContainText(/agenda de provas e as preferências .* serão preservadas/i)
  await expect(reset).toContainText(/não pode ser desfeita/i)
})

test('inventário do Ponto de partida: abre de Configurações e volta depois de concluir', async ({ page }) => {
  const touch = await fromToday(page)
  await touch(secondaryLink(page, 'Configurações'))
  await touch(link(main(page), 'Ponto de partida'))
  await expect(title(page, 'Ponto de partida')).toBeVisible()
  await expect(main(page).getByRole('switch', { name: /^Exercícios do curso mesmo sabendo a teoria/ })).toBeVisible()
  for (const group of await main(page).getByRole('radiogroup').all()) {
    await group.getByRole('radio', { name: 'Não estudei', exact: true }).click()
  }
  await button(main(page), 'Concluir').click()
  await expect(title(page, 'Configurações')).toBeVisible()
})

test('inventário de Página não encontrada: endereço desconhecido com retorno acessível a Hoje', async ({ page }) => {
  const touch = await fromToday(page)
  // O endereço inexistente é digitado na barra do navegador.
  await page.goto('/#/rota-inexistente')
  await expect(main(page).getByText('Página não encontrada', { exact: true })).toBeVisible()
  await touch(link(main(page), 'Voltar para Hoje'))
  await expect(page).toHaveURL(url => url.hash === '#/')
})
