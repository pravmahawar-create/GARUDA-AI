import React from 'react'
import { createRoot } from 'react-dom/client'
import AdminApp from './AdminApp'
import { initRuntimeGuard } from '../../lib/runtimeGuard'
import '../../styles.css'
import '../panels.css'

initRuntimeGuard({ isProd: Boolean(import.meta.env?.PROD) })

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AdminApp />
  </React.StrictMode>
)
