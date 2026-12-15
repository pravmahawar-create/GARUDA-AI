import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import 'fake-indexeddb/auto'

import {
  upiUrl,
  upiQrDataUrl,
  validateCheckoutAmount,
  verifyQrDisplayConsistency
} from './upi.js'
import {
  getOrCreateDeviceIdentity,
  signChallenge,
  buildRegisterPayload,
  clearDeviceIdentityForTests
} from './deviceSecurity.js'
import { createMqrApiClient } from './api.js'
import { createManagerApiClient } from '../panels/manager/managerApi.js'
import { createAdminApiClient } from '../panels/admin/adminApi.js'
import { freezeConfig } from './runtimeGuard.js'
import { copyToClipboard, formatAgentThreadTranscript } from './clipboard.js'
import { handlePanelKeyboardScroll } from './keyboardScroll.js'
import {
  enqueueUtrSubmission,
  enqueueCancellation,
  getPendingCounts,
  flushOfflineQueue,
  clearOfflineQueueForTests
} from './offlineQueue.js'

test('upiUrl includes tr=<sessionId> and formats am to 2 decimals', () => {
  const uri = upiUrl({
    pa: 'merchant.pool@okaxis',
    pn: 'Collection Desk',
    am: 1500,
    tr: 'mqrsess_12345',
    tn: 'Order Payment'
  })
  assert.ok(uri.startsWith('upi://pay?'))
  const params = new URLSearchParams(uri.split('?')[1])
  assert.equal(params.get('pa'), 'merchant.pool@okaxis')
  assert.equal(params.get('am'), '1500.00')
  assert.equal(params.get('cu'), 'INR')
  assert.equal(params.get('tr'), 'mqrsess_12345')
  assert.equal(params.get('tn'), 'Order Payment')

  assert.equal(upiUrl({ pa: '', am: 100, tr: 's1' }), null)
  assert.equal(upiUrl({ pa: 'a@b', am: 0, tr: 's1' }), null)
  assert.equal(upiUrl({ pa: 'a@b', am: -50, tr: 's1' }), null)
})

test('validateCheckoutAmount and verifyQrDisplayConsistency guard mismatches', () => {
  assert.equal(validateCheckoutAmount('').valid, false)
  assert.equal(validateCheckoutAmount(0).valid, false)
  assert.equal(validateCheckoutAmount(-10).valid, false)
  assert.equal(validateCheckoutAmount('250.556').amount, 250.56)

  const uri = upiUrl({
    pa: 'pool@upi',
    pn: 'Desk',
    am: 750,
    tr: 'mqrsess_999'
  })
  const ok = verifyQrDisplayConsistency({
    qrAmount: 750,
    qrReference: 'mqrsess_999',
    displayedAmount: 750,
    displayedReference: 'mqrsess_999',
    qrPayloadUri: uri
  })
  assert.equal(ok.consistent, true)

  const badAmt = verifyQrDisplayConsistency({
    qrAmount: 750,
    qrReference: 'mqrsess_999',
    displayedAmount: 751,
    displayedReference: 'mqrsess_999',
    qrPayloadUri: uri
  })
  assert.equal(badAmt.consistent, false)
  assert.equal(badAmt.errorCode, 'QR_AMOUNT_MISMATCH')

  const badRef = verifyQrDisplayConsistency({
    qrAmount: 750,
    qrReference: 'mqrsess_999',
    displayedAmount: 750,
    displayedReference: 'mqrsess_other',
    qrPayloadUri: uri
  })
  assert.equal(badRef.consistent, false)
  assert.equal(badRef.errorCode, 'QR_REFERENCE_MISMATCH')
})

test('upiQrDataUrl generates PNG data URL', async () => {
  const dataUrl = await upiQrDataUrl({
    pa: 'pool@upi',
    pn: 'Desk',
    am: 500,
    tr: 'mqrsess_qr_1'
  })
  assert.ok(typeof dataUrl === 'string' && dataUrl.startsWith('data:image/png;base64,'))
})

test('offlineQueue enqueues idempotently and flushes cleanly', async () => {
  await clearOfflineQueueForTests()

  const first = await enqueueUtrSubmission({
    sessionId: 'mqrsess_1',
    utr: '123456789012',
    idempotencyKey: 'utr_key_1'
  })
  assert.equal(first.queued, true)
  assert.equal(first.duplicate, false)

  // Duplicate key or duplicate (sessionId, utr) must not add a second row
  const dup = await enqueueUtrSubmission({
    sessionId: 'mqrsess_1',
    utr: '123456789012'
  })
  assert.equal(dup.duplicate, true)

  await enqueueCancellation({ sessionId: 'mqrsess_2', reason: 'OPERATOR_CANCELLED' })
  const countsBefore = await getPendingCounts()
  assert.equal(countsBefore.utrCount, 1)
  assert.equal(countsBefore.cancelCount, 1)
  assert.equal(countsBefore.total, 2)

  const submittedCalls = []
  const cancelledCalls = []
  const mockApi = {
    async submitUtr(sessionId, payload) {
      submittedCalls.push({ sessionId, payload })
      return { success: true }
    },
    async cancelSession(sessionId, payload) {
      cancelledCalls.push({ sessionId, payload })
      return { success: true }
    }
  }

  const flushRes = await flushOfflineQueue({ apiClient: mockApi })
  assert.equal(flushRes.flushedUtrs, 1)
  assert.equal(flushRes.flushedCancels, 1)
  assert.equal(flushRes.remaining, 0)
  assert.equal(submittedCalls[0].payload.idempotencyKey, 'utr_key_1')
  assert.equal(cancelledCalls[0].sessionId, 'mqrsess_2')
})

test('offlineQueue retains transient errors and drops permanent 409 conflicts', async () => {
  await clearOfflineQueueForTests()
  await enqueueUtrSubmission({ sessionId: 'mqrsess_net', utr: '111122223333' })
  await enqueueUtrSubmission({ sessionId: 'mqrsess_dup', utr: '444455556666' })

  const mockApi = {
    async submitUtr(sessionId) {
      if (sessionId === 'mqrsess_net') {
        const err = new Error('Network down')
        err.status = 0
        throw err
      }
      const err = new Error('Duplicate UTR')
      err.status = 409
      err.errorCode = 'DUPLICATE_UTR'
      throw err
    },
    async cancelSession() {
      return { success: true }
    }
  }

  const res = await flushOfflineQueue({ apiClient: mockApi })
  assert.equal(res.remaining, 1)
  assert.equal(res.dropped.length, 1)
  assert.equal(res.dropped[0].errorCode, 'DUPLICATE_UTR')
  assert.equal(res.errors.length, 1)
})

test('deviceSecurity generates keypair and signs challenge verifiable by Node crypto', async () => {
  await clearDeviceIdentityForTests()
  const identity = await getOrCreateDeviceIdentity()
  assert.ok(identity.deviceId.startsWith('dev_'))
  assert.ok(identity.hardwareFingerprint.startsWith('hw_'))

  const regPayload = await buildRegisterPayload({
    merchantId: 'mqrm_test',
    operatorId: 'op_1'
  })
  assert.equal(regPayload.deviceId, identity.deviceId)
  assert.ok(regPayload.devicePublicKeyOrSecretHash.length > 20)

  const nonce = 'nonce_abcdef1234567890'
  const sig = await signChallenge(nonce, identity)
  assert.ok(typeof sig === 'string' && sig.length > 20)

  if (identity.algorithm === 'ECDSA_P256') {
    assert.ok(identity.publicCredential.startsWith('-----BEGIN PUBLIC KEY-----'))
    const verified = crypto.verify(
      'sha256',
      Buffer.from(nonce, 'utf8'),
      identity.publicCredential,
      Buffer.from(sig, 'base64')
    )
    assert.equal(verified, true)
  }
})

test('UI components contain zero GARUDA branding and zero commission leakage', () => {
  const uiFiles = [
    path.resolve('src/App.jsx'),
    path.resolve('src/screens/HomeScreen.jsx'),
    path.resolve('src/screens/GeneratePaymentScreen.jsx'),
    path.resolve('src/screens/PaymentSessionScreen.jsx'),
    path.resolve('src/screens/TransactionsScreen.jsx')
  ]
  for (const filePath of uiFiles) {
    const content = fs.readFileSync(filePath, 'utf8')
    assert.equal(/garuda/i.test(content), false, `Found GARUDA branding in ${filePath}`)
    assert.equal(
      /commission|garudaShareBps|partnerShareBps|totalRateBps/i.test(content),
      false,
      `Found commission reference in ${filePath}`
    )
  }

  const sessionScreen = fs.readFileSync(path.resolve('src/screens/PaymentSessionScreen.jsx'), 'utf8')
  assert.equal(/countdown|expiresIn|setInterval/i.test(sessionScreen), false, 'No countdown timer allowed on Screen 3')
})

test('createMqrApiClient handles login accessToken, 401 unauthorized, and 423 kill-switch', async () => {
  let unauthorizedCalled = 0
  let killSwitchCalled = 0
  const client = createMqrApiClient({
    getBaseUrl: () => 'https://example.test',
    getToken: () => 'jwt_123',
    onUnauthorized: () => {
      unauthorizedCalled++
    },
    onKillSwitch: () => {
      killSwitchCalled++
    },
    fetchImpl: async (url) => {
      if (url.endsWith('/operator/login')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({ success: true, accessToken: 'tok_abc', tokenType: 'Bearer' })
        }
      }
      if (url.endsWith('/operator/bootstrap')) {
        return {
          ok: false,
          status: 401,
          headers: { get: () => 'application/json' },
          json: async () => ({ success: false, error: 'TOKEN_EXPIRED', message: 'Expired' })
        }
      }
      return {
        ok: false,
        status: 423,
        headers: { get: () => 'application/json' },
        json: async () => ({ success: false, error: 'GLOBAL_KILL_SWITCH_ACTIVE', message: 'Paused' })
      }
    }
  })

  const loginRes = await client.login({ merchantId: 'm1', operatorId: 'o1', pin: '1234' })
  assert.equal(loginRes.accessToken, 'tok_abc')

  await assert.rejects(() => client.getBootstrap(), { status: 401 })
  assert.equal(unauthorizedCalled, 1)

  await assert.rejects(() => client.generateQr({ flowId: 'f1', amountMinor: 10000 }), { status: 423 })
  assert.equal(killSwitchCalled, 1)

  // 503 ALL_ACCOUNTS_EXHAUSTED must NOT trigger onKillSwitch
  let killSwitchOn503 = 0
  const poolExhaustedClient = createMqrApiClient({
    getBaseUrl: () => 'https://example.test',
    getToken: () => 'jwt_123',
    onKillSwitch: () => {
      killSwitchOn503++
    },
    fetchImpl: async () => ({
      ok: false,
      status: 503,
      headers: { get: () => 'application/json' },
      json: async () => ({
        success: false,
        error: 'ALL_ACCOUNTS_EXHAUSTED',
        message: 'All accounts exhausted'
      })
    })
  })
  await assert.rejects(() => poolExhaustedClient.generateQr({ flowId: 'f1', amountMinor: 10000 }), {
    status: 503,
    errorCode: 'ALL_ACCOUNTS_EXHAUSTED'
  })
  assert.equal(killSwitchOn503, 0)
})

test('Sacche Badshah whitelabel, neutral labels, and zero GARUDA/commission leakage in Operator & Manager UI', () => {
  const wl = JSON.parse(fs.readFileSync(path.resolve('src/config/whitelabel.json'), 'utf8'))
  assert.equal(wl.appName, 'Sacche Badshah')
  assert.equal(/garuda/i.test(`${wl.appName} ${wl.shortName}`), false)

  const genScreen = fs.readFileSync(path.resolve('src/screens/GeneratePaymentScreen.jsx'), 'utf8')
  assert.equal(/player|gaming/i.test(genScreen), false, 'Operator UI must use neutral labels (no Player/Gaming)')

  const mgrFiles = [
    path.resolve('src/panels/manager/ManagerApp.jsx'),
    path.resolve('src/panels/manager/managerApi.js')
  ]
  for (const filePath of mgrFiles) {
    const content = fs.readFileSync(filePath, 'utf8')
    assert.equal(/garuda/i.test(content), false, `Found GARUDA branding in ${filePath}`)
    assert.equal(
      /commission|garudaShareBps|partnerShareBps|totalRateBps/i.test(content),
      false,
      `Found commission reference in ${filePath}`
    )
  }

  const mgrApp = fs.readFileSync(path.resolve('src/panels/manager/ManagerApp.jsx'), 'utf8')
  const admApp = fs.readFileSync(path.resolve('src/panels/admin/AdminApp.jsx'), 'utf8')
  assert.match(mgrApp, /bindStatus === 'REVOKED'[\s\S]*handleDeviceAction\(dev\.deviceId, 'APPROVE'\)[\s\S]*Re-Approve/)
  assert.match(admApp, /bindStatus === 'REVOKED'[\s\S]*handleDeviceAction\(d\.deviceId, 'APPROVE'\)[\s\S]*Re-Approve/)
})

test('freezeConfig deeply freezes whitelabel config and Manager/Admin API clients attach auth headers', async () => {
  const cfg = freezeConfig({ appName: 'Sacche Badshah', nested: { a: 1 } })
  assert.equal(Object.isFrozen(cfg), true)
  assert.equal(Object.isFrozen(cfg.nested), true)

  const seen = []
  const fakeFetch = async (url, init) => {
    seen.push({ url, headers: init.headers })
    return {
      ok: true,
      status: 200,
      json: async () => ({ success: true })
    }
  }

  const mgr = createManagerApiClient({
    getBaseUrl: () => 'https://example.test',
    getToken: () => 'mgr_tok',
    fetchImpl: fakeFetch
  })
  await mgr.getOverview()
  assert.equal(seen[0].url, 'https://example.test/api/mqr/manager/overview')
  assert.equal(seen[0].headers.Authorization, 'Bearer mgr_tok')

  const adm = createAdminApiClient({
    getBaseUrl: () => 'https://example.test',
    getFounderKey: () => 'f_secret',
    fetchImpl: fakeFetch
  })
  await adm.getMerchants()
  assert.equal(seen[1].url, 'https://example.test/api/mqr/admin/merchants')
  assert.equal(seen[1].headers['x-founder-key'], 'f_secret')

  // Verify new Team Lead, Client Directory, Share Log, and Blacklist client methods
  await mgr.getTeamLeads()
  await mgr.createTeamLead({ name: 'Sharma Ji', whatsappNumber: '919800001111' })
  await mgr.updateOperatorAssignment('OP-1', { teamLeadId: 'TL-1', boundWhatsappNumber: '919811112222' })
  await adm.getBlacklist('ACTIVE')
  await adm.blockIdentifier({ identifier: 'fraud@okaxis', identifierType: 'PAYER_VPA', reason: 'test' })
  await adm.unblockIdentifier('mqrbl_1', 'cleared')
  assert.equal(seen.some((s) => s.url.endsWith('/api/mqr/manager/team-leads')), true)
  assert.equal(seen.some((s) => s.url.endsWith('/api/mqr/manager/operators/OP-1')), true)
  assert.equal(seen.some((s) => s.url.endsWith('/api/mqr/admin/blacklist?status=ACTIVE')), true)
  assert.equal(seen.some((s) => s.url.endsWith('/api/mqr/admin/blacklist/mqrbl_1/unblock')), true)

  const opCli = createMqrApiClient({
    getBaseUrl: () => 'https://example.test',
    getToken: () => 'op_tok',
    fetchImpl: fakeFetch
  })
  await opCli.getClients()
  await opCli.createClient({ clientName: 'Test Client', whatsappNumber: '919822223333' })
  await opCli.logQrShare('sess_1', { channel: 'WHATSAPP', recipientWhatsapp: '919822223333' })
  assert.equal(seen.some((s) => s.url.endsWith('/api/mqr/operator/clients')), true)
  assert.equal(seen.some((s) => s.url.endsWith('/api/mqr/qr/sess_1/share-log')), true)
})

test('ManagerApp renders Platform Fees (4%) and UPI Rotation Alerts once each with bucketed sweep polling', () => {
  const mgrPath = new URL('../panels/manager/ManagerApp.jsx', import.meta.url)
  const content = fs.readFileSync(mgrPath, 'utf8')
  const platformMatches = content.match(/Verified collection volume & payable platform fee summary/g) || []
  const rotMatches = content.match(/UPI Limit Hit & Auto-Rotation Alerts/g) || []
  assert.equal(platformMatches.length, 1, 'Platform Fees (4%) card must not be duplicated')
  assert.equal(rotMatches.length, 1, 'UPI Rotation Alerts card must not be duplicated')
  assert.ok(content.includes('sweepThresholdMinor'), 'Sweep polling should track 20k+ increment buckets')
})

test('ManagerApp Ask Your Agent chat drawer keeps Copy Chat header button, removes per-message Copy button, and enables text selection', () => {
  const mgrPath = new URL('../panels/manager/ManagerApp.jsx', import.meta.url)
  const content = fs.readFileSync(mgrPath, 'utf8')
  assert.ok(content.includes('handleCopyAgentThread'), 'handleCopyAgentThread helper must exist')
  assert.ok(content.includes('formatAgentThreadTranscript'), 'ManagerApp must use formatAgentThreadTranscript')
  assert.ok(content.includes('Copy Chat'), 'Copy Chat button must exist in chat header')
  assert.equal(content.includes("copyText(msg.content || '', 'Message')"), false, 'Per-message Copy button must be removed')
  assert.equal(content.includes('copiedMsgIdx'), false, 'Unused copiedMsgIdx state must be removed')
  assert.ok(content.includes("userSelect: 'text'"), 'Chat bubbles must explicitly enable userSelect: text')
  assert.ok(content.includes("WebkitUserSelect: 'text'"), 'Chat bubbles must explicitly enable WebkitUserSelect: text')
  assert.ok(content.includes("WebkitTouchCallout: 'default'"), 'Chat bubbles must explicitly enable WebkitTouchCallout: default')
  assert.ok(content.includes("cursor: 'text'"), 'Chat bubbles must explicitly set cursor: text')
})

test('formatAgentThreadTranscript formats multi-turn threads and skips empty messages', () => {
  assert.equal(formatAgentThreadTranscript(null), '')
  assert.equal(formatAgentThreadTranscript([]), '')
  assert.equal(
    formatAgentThreadTranscript([
      { role: 'assistant', content: '  Namaste!  ' },
      { role: 'user', content: '   ' },
      { role: 'user', content: 'Auto-rotater kaise kaam karta hai?' },
      { role: 'assistant', content: 'Har slab aur limit ke hisaab se.' }
    ]),
    'Portal Assistant: Namaste!\n\nYou: Auto-rotater kaise kaam karta hai?\n\nPortal Assistant: Har slab aur limit ke hisaab se.'
  )
})

test('copyToClipboard handles empty input, navigator.clipboard, execCommand fallback, and cleanup on error', async () => {
  assert.deepEqual(await copyToClipboard(''), { ok: false, reason: 'empty' })
  assert.deepEqual(await copyToClipboard('   \n\t '), { ok: false, reason: 'empty' })

  let written = ''
  const clipRes = await copyToClipboard('Hello agent', {
    navigator: {
      clipboard: {
        writeText: async (v) => {
          written = v
        }
      }
    },
    document: null
  })
  assert.deepEqual(clipRes, { ok: true, method: 'clipboard' })
  assert.equal(written, 'Hello agent')

  let appended = null
  let removed = null
  let selectionRange = null
  const makeFakeDoc = (execImpl) => ({
    body: {
      appendChild: (el) => {
        appended = el
      },
      removeChild: (el) => {
        removed = el
      }
    },
    createElement: () => ({
      value: '',
      style: {},
      setAttribute: () => {},
      focus: () => {},
      select: () => {},
      setSelectionRange: (start, end) => {
        selectionRange = [start, end]
      }
    }),
    execCommand: execImpl
  })

  const fallbackRes = await copyToClipboard('Fallback text', {
    navigator: {
      clipboard: {
        writeText: async () => {
          throw new Error('Permission denied')
        }
      }
    },
    document: makeFakeDoc(() => true)
  })
  assert.deepEqual(fallbackRes, { ok: true, method: 'execCommand' })
  assert.deepEqual(selectionRange, [0, 'Fallback text'.length])
  assert.equal(removed, appended)

  appended = null
  removed = null
  const throwRes = await copyToClipboard('Throw text', {
    navigator: null,
    document: makeFakeDoc(() => {
      throw new Error('execCommand failed')
    })
  })
  assert.deepEqual(throwRes, { ok: false, reason: 'unavailable' })
  assert.equal(removed, appended, 'textarea must be removed even if execCommand throws')
})

test('handlePanelKeyboardScroll scrolls panel body for keyboard navigation and ignores inputs', () => {
  const makeContainer = () => {
    const calls = []
    return {
      calls,
      clientHeight: 600,
      scrollHeight: 2400,
      scrollTop: 100,
      scrollBy(opts) {
        calls.push({ type: 'scrollBy', ...opts })
        this.scrollTop = Math.max(0, this.scrollTop + opts.top)
      },
      scrollTo(opts) {
        calls.push({ type: 'scrollTo', ...opts })
        this.scrollTop = opts.top
      }
    }
  }

  const container = makeContainer()
  let prevented = 0
  const makeEvent = (key, extra = {}) => ({
    key,
    target: { tagName: 'DIV' },
    preventDefault: () => {
      prevented += 1
    },
    ...extra
  })

  assert.equal(handlePanelKeyboardScroll(makeEvent('ArrowDown'), container), true)
  assert.equal(container.scrollTop, 164)
  assert.equal(handlePanelKeyboardScroll(makeEvent('ArrowUp'), container), true)
  assert.equal(container.scrollTop, 100)
  assert.equal(handlePanelKeyboardScroll(makeEvent('PageDown'), container), true)
  assert.equal(container.scrollTop, 610)
  assert.equal(handlePanelKeyboardScroll(makeEvent('PageUp'), container), true)
  assert.equal(container.scrollTop, 100)
  assert.equal(handlePanelKeyboardScroll(makeEvent(' '), container), true)
  assert.equal(container.scrollTop, 610)
  assert.equal(handlePanelKeyboardScroll(makeEvent(' ', { shiftKey: true }), container), true)
  assert.equal(container.scrollTop, 100)
  assert.equal(handlePanelKeyboardScroll(makeEvent('End'), container), true)
  assert.equal(container.scrollTop, 2400)
  assert.equal(handlePanelKeyboardScroll(makeEvent('Home'), container), true)
  assert.equal(container.scrollTop, 0)
  assert.equal(prevented, 8)

  // Ignores editable elements and buttons on Space
  for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT', 'OPTION']) {
    assert.equal(handlePanelKeyboardScroll(makeEvent('ArrowDown', { target: { tagName } }), container), false)
  }
  assert.equal(handlePanelKeyboardScroll(makeEvent(' ', { target: { tagName: 'BUTTON' } }), container), false)
  assert.equal(handlePanelKeyboardScroll(makeEvent('ArrowDown'), container, { disabled: true }), false)
  assert.equal(handlePanelKeyboardScroll(makeEvent('ArrowDown'), container, { activeElement: container }), false)
})

test('AdminApp and ManagerApp wire keyboard scroll and ManagerApp auto-scrolls Ask Your Agent drawer', () => {
  const admPath = new URL('../panels/admin/AdminApp.jsx', import.meta.url)
  const mgrPath = new URL('../panels/manager/ManagerApp.jsx', import.meta.url)
  const admContent = fs.readFileSync(admPath, 'utf8')
  const mgrContent = fs.readFileSync(mgrPath, 'utf8')

  assert.ok(admContent.includes('usePanelKeyboardScroll'), 'AdminApp must use usePanelKeyboardScroll')
  assert.ok(admContent.includes('ref={panelBodyRef} tabIndex={0} className="panel-body"'), 'AdminApp panel-body must have ref and tabIndex=0')

  assert.ok(mgrContent.includes('usePanelKeyboardScroll'), 'ManagerApp must use usePanelKeyboardScroll')
  assert.ok(mgrContent.includes('ref={panelBodyRef} tabIndex={0} className="panel-body"'), 'ManagerApp panel-body must have ref and tabIndex=0')
  assert.ok(mgrContent.includes('ref={agentMessagesRef}'), 'ManagerApp Ask Your Agent messages container must have agentMessagesRef')
  assert.ok(mgrContent.includes('ref={agentMessagesEndRef}'), 'ManagerApp Ask Your Agent must have bottom anchor ref')
  assert.ok(
    mgrContent.includes('[agentOpen, currentThread?.id, agentMessages.length, agentBusy]'),
    'ManagerApp Ask Your Agent auto-scroll useEffect must watch open, thread, messages length, and loading state'
  )
})

test('Capacitor Live Server Mode is configured with Render /operator URL and branded offline.html', () => {
  const capConfigPath = path.resolve('capacitor.config.json')
  const offlinePath = path.resolve('public/offline.html')
  assert.equal(fs.existsSync(capConfigPath), true, 'capacitor.config.json must exist')
  assert.equal(fs.existsSync(offlinePath), true, 'public/offline.html must exist')

  const capConfig = JSON.parse(fs.readFileSync(capConfigPath, 'utf8'))
  assert.equal(capConfig.server?.url, 'https://garuda-ai-xfif.onrender.com/operator')
  assert.equal(capConfig.server?.cleartext, false)
  assert.deepEqual(capConfig.server?.allowNavigation, ['garuda-ai-xfif.onrender.com'])
  assert.equal(capConfig.server?.errorPath, 'offline.html')

  const offlineHtml = fs.readFileSync(offlinePath, 'utf8')
  assert.equal(/garuda/i.test(offlineHtml.replace('https://garuda-ai-xfif.onrender.com/operator', '')), false, 'offline.html must have zero GARUDA branding')
  assert.ok(offlineHtml.includes('Sacche Badshah'), 'offline.html must include Sacche Badshah branding')
  assert.ok(offlineHtml.includes('https://garuda-ai-xfif.onrender.com/operator'), 'offline.html retry must target Render /operator')
})
