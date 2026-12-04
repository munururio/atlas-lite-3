// A fonte (Sora, subconjunto latino) é declarada com @font-face em index.css.
import './index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { toast } from './components/Toast'
import { registerServiceWorker } from './lib/serviceWorker'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// offline (README-apk.md): só no build de produção, fora do APK. Versão nova: aviso discreto; ignorado, ela entra
// na próxima abertura do app
registerServiceWorker({
  onUpdateReady: (apply) => toast('Versão nova do Atlas pronta.', { label: 'Atualizar', onAction: apply }, 12_000),
})
