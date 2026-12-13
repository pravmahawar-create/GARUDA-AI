import { useEffect } from 'react'

const INTERACTIVE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'OPTION'])
const ACTIVATABLE_TAGS = new Set(['BUTTON', 'A', 'SUMMARY'])

export function handlePanelKeyboardScroll(event, container, options = {}) {
  if (!event || !container || options.disabled) return false
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return false

  const target = event.target
  const tagName = target && target.tagName ? String(target.tagName).toUpperCase() : ''
  if (INTERACTIVE_TAGS.has(tagName) || target?.isContentEditable) {
    return false
  }

  const key = event.key
  const isSpace = key === ' ' || event.code === 'Space'
  if (isSpace && ACTIVATABLE_TAGS.has(tagName)) {
    return false
  }

  // If the scroll container itself is focused, let the browser handle native scrolling
  if (options.activeElement && options.activeElement === container) {
    return false
  }

  const lineStep = Number(options.lineStep) > 0 ? Number(options.lineStep) : 64
  const pageStep = Math.max(120, Math.round((container.clientHeight || 500) * 0.85))

  if (key === 'Home') {
    event.preventDefault?.()
    if (typeof container.scrollTo === 'function') {
      container.scrollTo({ top: 0, behavior: 'auto' })
    } else {
      container.scrollTop = 0
    }
    return true
  }

  if (key === 'End') {
    event.preventDefault?.()
    const targetTop = Math.max(0, Number(container.scrollHeight || 0))
    if (typeof container.scrollTo === 'function') {
      container.scrollTo({ top: targetTop, behavior: 'auto' })
    } else {
      container.scrollTop = targetTop
    }
    return true
  }

  let delta = 0
  if (key === 'ArrowDown') delta = lineStep
  else if (key === 'ArrowUp') delta = -lineStep
  else if (key === 'PageDown') delta = pageStep
  else if (key === 'PageUp') delta = -pageStep
  else if (isSpace) delta = event.shiftKey ? -pageStep : pageStep
  else return false

  event.preventDefault?.()
  if (typeof container.scrollBy === 'function') {
    container.scrollBy({ top: delta, behavior: 'auto' })
  } else {
    container.scrollTop = Math.max(0, Number(container.scrollTop || 0) + delta)
  }
  return true
}

export function usePanelKeyboardScroll(scrollRef, { disabled = false } = {}) {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return undefined
    const onKeyDown = (e) => {
      handlePanelKeyboardScroll(e, scrollRef.current, {
        disabled,
        activeElement: document.activeElement
      })
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [scrollRef, disabled])
}
