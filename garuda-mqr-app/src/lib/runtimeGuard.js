export function freezeConfig(obj) {
  if (!obj || typeof obj !== 'object') return obj
  Object.freeze(obj)
  for (const key of Object.keys(obj)) {
    const val = obj[key]
    if (val && typeof val === 'object' && !Object.isFrozen(val)) {
      freezeConfig(val)
    }
  }
  return obj
}

export function initRuntimeGuard({ isProd = false } = {}) {
  if (!isProd || typeof window === 'undefined' || typeof document === 'undefined') {
    return
  }

  try {
    const noop = () => {}
    if (typeof console !== 'undefined') {
      console.log = noop
      console.debug = noop
      console.info = noop
      console.warn = noop
    }
  } catch {
    // Ignore locked console
  }

  const blockContextMenu = (e) => {
    e.preventDefault()
  }

  const blockInspectKeys = (e) => {
    const key = String(e.key || '').toUpperCase()
    const ctrlOrMeta = e.ctrlKey || e.metaKey
    if (
      key === 'F12' ||
      (ctrlOrMeta && e.shiftKey && (key === 'I' || key === 'J' || key === 'C')) ||
      (ctrlOrMeta && key === 'U')
    ) {
      e.preventDefault()
    }
  }

  document.addEventListener('contextmenu', blockContextMenu)
  document.addEventListener('keydown', blockInspectKeys)
}
