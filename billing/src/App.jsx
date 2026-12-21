import React, { useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { App as CapApp } from '@capacitor/app'
import { seedDefaults, getSetting, getActiveCompany, setCompanyTemplate } from './db'
import { watchSync } from './lib/sync'
import HomeScreen from './screens/HomeScreen'
import NewBillScreen from './screens/NewBillScreen'
import InvoicePreviewScreen from './screens/InvoicePreviewScreen'
import CustomersScreen from './screens/CustomersScreen'
import SettingsScreen from './screens/SettingsScreen'
import InvoicesScreen from './screens/InvoicesScreen'
import PaymentsScreen from './screens/PaymentsScreen'
import StockScreen from './screens/StockScreen'
import TransportScreen from './screens/TransportScreen'
import VehicleScreen from './screens/VehicleScreen'
import InventoryScreen from './screens/InventoryScreen'
import OrdersScreen from './screens/OrdersScreen'
import ReportsScreen from './screens/ReportsScreen'
import ImportScreen from './screens/ImportScreen'
import CompaniesScreen from './screens/CompaniesScreen'
import TemplateGallery from './components/TemplateGallery'
import PasscodeGate from './screens/PasscodeGate'
import TabBar from './components/TabBar'
import GarudaSigil from './components/GarudaSigil'
import { Icon } from './components/Icon'
import BusinessCardScreen from './screens/BusinessCardScreen'
import RecoveryKeyModal from './components/RecoveryKeyModal'

function useHashRoute() {
  const [route, setRoute] = useState(window.location.hash || '#/')
  useEffect(() => {
    const onChange = () => setRoute(window.location.hash || '#/')
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return route
}

const routeStack = []

export function navigate(to) {
  routeStack.push(window.location.hash || '#/')
  window.location.hash = to
}

class Boundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { err: null }
  }
  static getDerivedStateFromError(err) {
    return { err }
  }
  componentDidCatch(err, info) {
    console.error('[GARUDA] render error:', err, info)
  }
  render() {
    if (this.state.err) {
      return (
        <div className="screen center" style={{ paddingTop: 60 }}>
          <Icon name="ban" size={24} />
          <div className="card-title" style={{ justifyContent: 'center' }}>Kuch error hua</div>
          <div className="ip-muted" style={{ wordBreak: 'break-word', margin: '10px 0' }}>{String(this.state.err.message || this.state.err)}</div>
          <button className="primary big" onClick={() => location.reload()}>Reload karo</button>
          <button className="ghost" onClick={() => navigate('#/')}>Home</button>
        </div>
      )
    }
    return this.props.children
  }
}

export default function App() {
  const route = useHashRoute()
  const [ready, setReady] = useState(false)
  const [locked, setLocked] = useState(true)
  const [passcode, setPasscode] = useState(null)
  const [backToast, setBackToast] = useState(false)

  useEffect(() => {
    ;(async () => {
      await seedDefaults()
      const pc = await getSetting('passcode', null)
      setPasscode(pc)
      setLocked(Boolean(pc))
      setReady(true)
      watchSync()
    })()
  }, [])

  // Android 3-Tier Back Cascade:
  // 1) Active modal/sheet (handled via cancelable 'garuda:back' event)
  // 2) Sub-tab / route history -> return to Home
  // 3) Home root -> double-back toast within 2.5s before exiting
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    let unsub
    let lastBack = 0
    let toastTimer = null
    ;(async () => {
      unsub = await CapApp.addListener('backButton', async () => {
        const evt = new CustomEvent('garuda:back', { cancelable: true })
        window.dispatchEvent(evt)
        if (evt.defaultPrevented) return

        const cur = (window.location.hash || '#/').split('?')[0]
        if (routeStack.length > 0) {
          const prev = routeStack.pop()
          window.location.hash = prev
          return
        }
        if (cur !== '#/' && cur !== '#') {
          window.location.hash = '#/'
          return
        }
        const now = Date.now()
        if (now - lastBack < 2500) {
          if (toastTimer) clearTimeout(toastTimer)
          setBackToast(false)
          try { await CapApp.exitApp() } catch (e) { /* ignore */ }
        } else {
          lastBack = now
          setBackToast(true)
          if (toastTimer) clearTimeout(toastTimer)
          toastTimer = setTimeout(() => setBackToast(false), 2500)
        }
      })
    })()
    return () => {
      if (toastTimer) clearTimeout(toastTimer)
      if (unsub) { try { unsub.remove() } catch (e) {} }
    }
  }, [])

  if (!ready) {
    return (
      <div className="boot gate">
        <div className="gate-sigil"><GarudaSigil size={86} /></div>
        <div className="gate-title">GARUDA</div>
        <div className="gate-sub" style={{ marginTop: 8, fontSize: 12, letterSpacing: 1 }}>Loading…</div>
      </div>
    )
  }

  const screen = route.split('?')[0]

  const showTabBar = !['#/bill', '#/invoice', '#/import', '#/templates'].includes(screen)

  return (
    <div className="app">
      <Boundary>
        {locked ? (
          <PasscodeGate hasPasscode={Boolean(passcode)} passcode={passcode} onUnlock={() => setLocked(false)} onSet={(pc) => { setPasscode(pc); setLocked(true) }} />
        ) : (
          <div className="screen-wrap">
            {screen === '#/' && <HomeScreen />}
            {screen === '#/bill' && <NewBillScreen />}
            {screen === '#/invoice' && <InvoicePreviewScreen />}
            {screen === '#/customers' && <CustomersScreen />}
            {screen === '#/invoices' && <InvoicesScreen />}
            {screen === '#/payments' && <PaymentsScreen />}
            {screen === '#/stock' && <StockScreen />}
            {screen === '#/transport' && <TransportScreen />}
            {screen === '#/vehicles' && <VehicleScreen />}
            {screen === '#/inventory' && <InventoryScreen />}
            {screen === '#/orders' && <OrdersScreen />}
            {screen === '#/reports' && <ReportsScreen />}
            {screen === '#/import' && <ImportScreen />}
            {screen === '#/companies' && <CompaniesScreen />}
            {screen === '#/templates' && <TemplateGallery onPick={applyTemplate} />}
            {screen === '#/settings' && <SettingsScreen />}
            {screen === '#/business-card' && <BusinessCardScreen />}
          </div>
        )}
      </Boundary>
      {!locked && ready && showTabBar && <TabBar route={route} />}
      {!locked && ready && <RecoveryKeyModal />}
      {backToast && <div className="back-toast">App se bahar nikalne ke liye dubara Back dabayein</div>}
    </div>
  )
}

async function applyTemplate(templateId) {
  const m = window.location.hash.match(/company=([^&]+)/)
  const companyId = m ? decodeURIComponent(m[1]) : null
  const target = companyId ? { id: companyId } : await getActiveCompany()
  if (target) await setCompanyTemplate(target.id, templateId)
  navigate('#/companies')
}