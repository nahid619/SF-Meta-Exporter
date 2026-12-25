/**
 * Remembers whether a job is running in this tab.
 *
 * A job runs in the page itself and stops when the page is left. So the browser asks first
 * when the tab is closed, and the menu asks before it opens another page.
 */
let message = null

function warnOnClose(event) {
  event.preventDefault()
  event.returnValue = ''
}

export function setBusy(text) {
  if (typeof window === 'undefined') return
  if (text && !message) window.addEventListener('beforeunload', warnOnClose)
  if (!text && message) window.removeEventListener('beforeunload', warnOnClose)
  message = text || null
}

/** True when it is fine to leave the page. */
export function okToLeave() {
  return !message || window.confirm(`${message}\n\nLeaving this page stops it. Leave anyway?`)
}
