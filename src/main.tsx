import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import '@fontsource-variable/inter'
import '@fontsource-variable/source-serif-4'
import '@fontsource-variable/jetbrains-mono'
import 'katex/dist/katex.min.css'
import 'mathlive/fonts.css'
import './doc.css'
import './app.css'
import { App } from './App'

const update = registerSW({
  onNeedRefresh() {
    if (confirm('A new version of notalab. is available. Reload now?')) void update(true)
  },
})

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
