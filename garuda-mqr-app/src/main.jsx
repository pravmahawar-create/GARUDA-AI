import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { initRuntimeGuard } from './lib/runtimeGuard'
import './styles.css'

initRuntimeGuard({ isProd: Boolean(import.meta.env?.PROD) })

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
