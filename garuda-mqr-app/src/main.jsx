import React from 'react'
import { createRoot } from 'react-dom/client'
import UnifiedApp from './UnifiedApp'
import { initRuntimeGuard } from './lib/runtimeGuard'
import './styles.css'
import './panels/panels.css'

initRuntimeGuard({ isProd: Boolean(import.meta.env?.PROD) })

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <UnifiedApp />
  </React.StrictMode>
)
