import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/figtree/latin-400.css'
import '@fontsource/figtree/latin-600.css'
import '@fontsource/figtree/latin-700.css'
import '@fontsource/figtree/latin-800.css'
import { registerSW } from 'virtual:pwa-register'
import { App } from './app/App'
import { startAutoUpdate } from './app/pwaUpdate'
import { applyTheme, readTheme, watchSystemTheme } from './theme/themeChoice'
import './theme/theme.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

applyTheme(readTheme())
watchSystemTheme()
startAutoUpdate(registerSW)
