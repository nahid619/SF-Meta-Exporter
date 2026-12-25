/**
 * Log in to Salesforce in a small window.
 * Used by the login page (slot 'a') and by Compare Orgs (slot 'b').
 */
export function startLogin({ consumerKey, orgType, domain, slot = 'a' }) {
  let popup = null, poll = null, onMessage = null
  const close = () => {
    clearInterval(poll)
    if (onMessage) window.removeEventListener('message', onMessage)
    try { popup?.close() } catch {}
    popup = null
  }

  const done = (async () => {
    const res  = await fetch('/api/auth/initiate', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', 'x-org': slot },
      body:    JSON.stringify({ consumerKey, orgType, domain }),
    })
    const data = await res.json()
    if (data.error) throw new Error(data.error)

    const w = 620, h = 720
    const left = Math.round((window.screen.width - w) / 2), top = Math.round((window.screen.height - h) / 2)
    // A new name each time: a browser would otherwise reuse an old window
    popup = window.open(data.authUrl, `sfmeta_auth_${Date.now()}`, `width=${w},height=${h},left=${left},top=${top},toolbar=no,menubar=no,location=no`)
    if (!popup) throw new Error('Your browser blocked the login window. Allow pop-ups for this site and try again.')
    try { popup.focus() } catch {}

    await new Promise((resolve, reject) => {
      onMessage = event => {
        if (event.origin !== window.location.origin) return
        if (event.data === 'LOGIN_SUCCESS') resolve()
        else if (typeof event.data === 'string' && event.data.startsWith('LOGIN_ERROR:')) reject(new Error(event.data.replace('LOGIN_ERROR:', '')))
      }
      window.addEventListener('message', onMessage)
      poll = setInterval(() => {
        if (popup?.closed) reject(new Error('The login window was closed before the login was finished. Please try again.'))
      }, 800)
    })
  })().finally(() => { clearInterval(poll); if (onMessage) window.removeEventListener('message', onMessage) })

  return { done, close }
}
