export function formatAgentThreadTranscript(messages, assistantLabel = 'Portal Assistant') {
  if (!Array.isArray(messages)) return ''
  return messages
    .map((m) => {
      const text = String(m?.content ?? '').trim()
      if (!text) return ''
      const speaker = m?.role === 'user' ? 'You' : assistantLabel
      return `${speaker}: ${text}`
    })
    .filter(Boolean)
    .join('\n\n')
}

export async function copyToClipboard(text, deps = {}) {
  const value = String(text ?? '')
  if (!value.trim()) {
    return { ok: false, reason: 'empty' }
  }

  const nav =
    deps.navigator !== undefined
      ? deps.navigator
      : typeof navigator !== 'undefined'
        ? navigator
        : undefined
  const doc =
    deps.document !== undefined
      ? deps.document
      : typeof document !== 'undefined'
        ? document
        : undefined

  try {
    if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
      await nav.clipboard.writeText(value)
      return { ok: true, method: 'clipboard' }
    }
  } catch {
    // Fall through to execCommand fallback
  }

  try {
    if (doc && typeof doc.createElement === 'function' && doc.body && typeof doc.body.appendChild === 'function') {
      const ta = doc.createElement('textarea')
      ta.value = value
      if (typeof ta.setAttribute === 'function') {
        ta.setAttribute('readonly', '')
      }
      if (ta.style) {
        ta.style.position = 'fixed'
        ta.style.top = '0'
        ta.style.left = '-9999px'
        ta.style.opacity = '0'
        ta.style.fontSize = '16px'
      }
      doc.body.appendChild(ta)
      try {
        if (typeof ta.focus === 'function') {
          ta.focus({ preventScroll: true })
        }
        if (typeof ta.select === 'function') {
          ta.select()
        }
        if (typeof ta.setSelectionRange === 'function') {
          ta.setSelectionRange(0, value.length)
        }
        const ok = typeof doc.execCommand === 'function' ? Boolean(doc.execCommand('copy')) : false
        if (ok) {
          return { ok: true, method: 'execCommand' }
        }
      } finally {
        try {
          if (typeof doc.body.removeChild === 'function') {
            doc.body.removeChild(ta)
          }
        } catch {
          // Ignore cleanup errors
        }
      }
    }
  } catch {
    // Ignore fallback errors
  }

  return { ok: false, reason: 'unavailable' }
}
