import { lazy } from 'react'
import { createHashRouter, Navigate, useLocation } from 'react-router'
// o RouterProvider de `react-router/dom` (mesmo pacote) aceita `flushSync`: a busca do Treinar, que mora na URL, atualiza
// o campo na hora, letra a letra, sem passar por uma transição
import { RouterProvider } from 'react-router/dom'
import { AppShell } from './components/AppShell'
import { beginPageExit } from './lib/motion'
import { historyIndex, settleAppBack, TAB_PATHS, tabOf } from './lib/nav'
import { noteNavigation } from './lib/viewMemory'
import NotFoundPage from './pages/NotFoundPage'
import RouteErrorPage from './pages/RouteErrorPage'
import TodayPage from './pages/TodayPage'

// Hoje carrega junto; as demais telas chegam sob demanda
const TrailPage = lazy(() => import('./pages/TrailPage'))
const LibraryPage = lazy(() => import('./pages/LibraryPage'))
const ModulePage = lazy(() => import('./pages/ModulePage'))
const SessionPage = lazy(() => import('./pages/SessionPage'))
const ReviewPage = lazy(() => import('./pages/ReviewPage'))
const AgendaPage = lazy(() => import('./pages/AgendaPage'))
const WeekPage = lazy(() => import('./pages/WeekPage'))
const SkillPage = lazy(() => import('./pages/SkillPage'))
const OnboardingPage = lazy(() => import('./pages/OnboardingPage'))
const BankPage = lazy(() => import('./pages/BankPage'))
const ProblemPage = lazy(() => import('./pages/ProblemPage'))
const ProgressPage = lazy(() => import('./pages/ProgressPage'))
const SettingsPage = lazy(() => import('./pages/SettingsPage'))

function LegacyRedirect({ to }: { to: '/aprender' | '/treinar' | '/evolucao' }) {
  const { search, hash } = useLocation()
  const params = new URLSearchParams(search)
  if (to === '/aprender' && params.get('ver') === 'materiais') {
    params.delete('ver')
    return <Navigate to={{ pathname: '/aprender/biblioteca', search: params.toString(), hash }} replace />
  }
  return <Navigate to={{ pathname: to, search, hash }} replace />
}

// Hash router: funciona em hospedagem estática sem configuração de servidor
const router = createHashRouter([
  {
    element: <AppShell />,
    errorElement: <RouteErrorPage />,
    children: [
      { index: true, element: <TodayPage /> },
      { path: 'aprender', element: <TrailPage /> },
      { path: 'aprender/biblioteca', element: <LibraryPage /> },
      { path: 'trilha', element: <LegacyRedirect to="/aprender" /> },
      { path: 'trilha/:moduleId', element: <ModulePage /> },
      { path: 'estudar/:itemId', element: <SessionPage /> },
      { path: 'revisao', element: <ReviewPage /> },
      { path: 'agenda', element: <AgendaPage /> },
      { path: 'configuracoes', element: <SettingsPage /> },
      { path: 'semana', element: <WeekPage /> },
      { path: 'habilidade/:skillId', element: <SkillPage /> },
      { path: 'ponto-de-partida', element: <OnboardingPage /> },
      { path: 'treinar', element: <BankPage /> },
      { path: 'treinar/:problemId', element: <ProblemPage /> },
      { path: 'desafios', element: <LegacyRedirect to="/treinar" /> },
      { path: 'evolucao', element: <ProgressPage /> },
      { path: 'progresso', element: <LegacyRedirect to="/evolucao" /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])

// a memória de interface de cada aba (lib/viewMemory) sabe de cada navegação antes de a tela nova renderizar: o roteador
// avisa os inscritos na ordem de inscrição, e esta inscrição vem antes da do RouterProvider
noteNavigation(router.state.location, router.state.historyAction)
// a tela atual começa a sair no instante da navegação, sem esperar a nova renderizar (lib/motion, `beginPageExit`): o
// caminho do "Começar" para todos os botões e links, o Voltar e o Avançar
const TAB_ROOTS = TAB_PATHS.map((tab) => tab.to)
let shown = { key: router.state.location.key, pathname: router.state.location.pathname, index: historyIndex() }
router.subscribe((state) => {
  noteNavigation(state.location, state.historyAction)
  if (state.location.key !== shown.key) {
    const index = historyIndex()
    beginPageExit(shown.pathname, state.location.pathname, state.historyAction, { tabRoots: TAB_ROOTS, tabOf, forward: index > shown.index })
    shown = { key: state.location.key, pathname: state.location.pathname, index }
  }
  // a marca de "Voltar pedido pelo app" (lib/nav) não sobrevive a uma navegação que nenhum painel consumiu
  settleAppBack(state.location.key)
})

export default function App() {
  return <RouterProvider router={router} />
}
