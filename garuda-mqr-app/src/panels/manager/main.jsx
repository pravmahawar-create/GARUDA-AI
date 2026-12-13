import React from 'react'
import { createRoot } from 'react-dom/client'
import ManagerApp from './ManagerApp'
import { initRuntimeGuard } from '../../lib/runtimeGuard'
import '../../styles.css'
import '../panels.css'

initRuntimeGuard({ isProd: Boolean(import.meta.env?.PROD) })

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ManagerApp />
  </React.StrictMode>
)
