import Dexie from 'dexie'

const securityDb = new Dexie('mqr_device_security_db')
securityDb.version(1).stores({
  keystore: 'key'
})

function toBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(arr).toString('base64')
  }
  let binary = ''
  for (let i = 0; i < arr.length; i++) {
    binary += String.fromCharCode(arr[i])
  }
  return btoa(binary)
}

function toHex(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('')
}

function randomHex(byteLen = 12) {
  const buf = new Uint8Array(byteLen)
  if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(buf)
  } else {
    for (let i = 0; i < byteLen; i++) buf[i] = Math.floor(Math.random() * 256)
  }
  return toHex(buf)
}

function derEncodeInt(bytes) {
  let i = 0
  while (i < bytes.length - 1 && bytes[i] === 0) i++
  let sliced = bytes.slice(i)
  if (sliced[0] & 0x80) {
    const padded = new Uint8Array(sliced.length + 1)
    padded[0] = 0x00
    padded.set(sliced, 1)
    sliced = padded
  }
  return sliced
}

export function p1363ToDer(signatureBytes) {
  const raw = signatureBytes instanceof Uint8Array ? signatureBytes : new Uint8Array(signatureBytes)
  if (raw.length !== 64) {
    return raw
  }
  const r = derEncodeInt(raw.slice(0, 32))
  const s = derEncodeInt(raw.slice(32, 64))
  const totalLen = 2 + r.length + 2 + s.length
  const out = new Uint8Array(2 + totalLen)
  let offset = 0
  out[offset++] = 0x30
  out[offset++] = totalLen
  out[offset++] = 0x02
  out[offset++] = r.length
  out.set(r, offset)
  offset += r.length
  out[offset++] = 0x02
  out[offset++] = s.length
  out.set(s, offset)
  return out
}

export function spkiBufferToPem(spkiBuffer) {
  const b64 = toBase64(new Uint8Array(spkiBuffer))
  const lines = b64.match(/.{1,64}/g) || [b64]
  return `-----BEGIN PUBLIC KEY-----\n${lines.join('\n')}\n-----END PUBLIC KEY-----`
}

async function readStore(key) {
  try {
    const row = await securityDb.keystore.get(key)
    return row ? row.value : null
  } catch {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(`mqr_sec_${key}`)
      return raw ? JSON.parse(raw) : null
    }
    return null
  }
}

async function writeStore(key, value) {
  try {
    await securityDb.keystore.put({ key, value })
    return true
  } catch {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`mqr_sec_${key}`, JSON.stringify(value))
    }
    return false
  }
}

function isUsableIdentity(existing) {
  if (!existing || !existing.deviceId || !existing.hardwareFingerprint || !existing.publicCredential) {
    return false
  }
  if (existing.algorithm === 'ECDSA_P256') {
    return Boolean(
      existing.privateKey &&
      typeof existing.privateKey === 'object' &&
      existing.privateKey.type === 'private'
    )
  }
  if (existing.algorithm === 'HMAC_SHA256') {
    return typeof existing.hmacSecret === 'string' && existing.hmacSecret.length > 0
  }
  return false
}

function buildHardwareFingerprint() {
  if (typeof navigator === 'undefined') {
    return `hw_node_${randomHex(8)}`
  }
  const parts = [
    navigator.platform || 'android',
    navigator.language || 'en',
    String(navigator.hardwareConcurrency || 4),
    typeof screen !== 'undefined' ? `${screen.width}x${screen.height}` : '360x800'
  ]
  const raw = parts.join('|')
  let hash = 2166136261
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return `hw_${(hash >>> 0).toString(16)}_${randomHex(4)}`
}

export async function getOrCreateDeviceIdentity() {
  const existing = await readStore('device_identity')
  if (isUsableIdentity(existing)) {
    return existing
  }

  const deviceId = existing?.deviceId || `dev_${Date.now()}_${randomHex(4)}`
  const hardwareFingerprint = existing?.hardwareFingerprint || buildHardwareFingerprint()

  const subtle = globalThis.crypto?.subtle
  if (subtle) {
    try {
      const keyPair = await subtle.generateKey(
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['sign', 'verify']
      )
      const spki = await subtle.exportKey('spki', keyPair.publicKey)
      const publicPem = spkiBufferToPem(spki)
      const identity = {
        deviceId,
        hardwareFingerprint,
        algorithm: 'ECDSA_P256',
        publicCredential: publicPem,
        privateKey: keyPair.privateKey,
        publicKey: keyPair.publicKey
      }
      const storedInIdb = await writeStore('device_identity', identity)
      if (storedInIdb) {
        return identity
      }
    } catch {
      // Fall through to HMAC fallback if subtle/non-extractable or IDB storage fails
    }
  }

  const hmacSecret = randomHex(32)
  const identity = {
    deviceId,
    hardwareFingerprint,
    algorithm: 'HMAC_SHA256',
    publicCredential: hmacSecret,
    hmacSecret
  }
  await writeStore('device_identity', identity)
  return identity
}

export async function signChallenge(nonce, identityOverride = null) {
  if (!nonce || typeof nonce !== 'string') {
    throw new Error('Challenge nonce is required for signing')
  }
  const identity = identityOverride || (await getOrCreateDeviceIdentity())
  const msgBytes = new TextEncoder().encode(nonce)

  if (identity.algorithm === 'ECDSA_P256' && identity.privateKey && globalThis.crypto?.subtle) {
    const rawSig = await globalThis.crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      identity.privateKey,
      msgBytes
    )
    const derSig = p1363ToDer(new Uint8Array(rawSig))
    return toBase64(derSig)
  }

  if (identity.hmacSecret && globalThis.crypto?.subtle) {
    const keyBytes = new TextEncoder().encode(identity.hmacSecret)
    const cryptoKey = await globalThis.crypto.subtle.importKey(
      'raw',
      keyBytes,
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    )
    const sig = await globalThis.crypto.subtle.sign('HMAC', cryptoKey, msgBytes)
    return toHex(new Uint8Array(sig))
  }

  throw new Error('No cryptographic signing provider available')
}

export async function buildRegisterPayload({ merchantId, operatorId, appVersion = '1.0.0' }) {
  const identity = await getOrCreateDeviceIdentity()
  return {
    merchantId: String(merchantId || '').trim(),
    operatorId: String(operatorId || '').trim(),
    deviceId: identity.deviceId,
    hardwareFingerprint: identity.hardwareFingerprint,
    devicePublicKeyOrSecretHash: identity.publicCredential,
    appVersion
  }
}

export async function clearDeviceIdentityForTests() {
  await securityDb.keystore.clear()
}
