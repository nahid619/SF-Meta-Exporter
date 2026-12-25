'use client'

import { useEffect, useState } from 'react'

/**
 * Salesforce sends the login window back to this page. It finishes the login, tells
 * the page that opened it, and closes itself, also after an error: an old window that
 * stays open would be used again by the next try.
 */
const ERROR_CLOSE_DELAY_MS   = 2500
const SUCCESS_CLOSE_DELAY_MS = 1400

export default function CallbackPage() {
  const [status,  setStatus]  = useState('processing') // 'processing' | 'success' | 'error'
  const [message, setMessage] = useState('Finishing your login…')

  useEffect(() => {
    const params     = new URLSearchParams(window.location.search)
    const code       = params.get('code')
    const state      = params.get('state')
    const sfError    = params.get('error')
    const sfErrorDesc = params.get('error_description')

    // Salesforce returned an error on the redirect
    if (sfError) {
      const msg = sfErrorDesc || sfError
      failWith(msg)
      return
    }

    if (!code) {
      failWith('Salesforce did not send a login code. Please try again.')
      return
    }

    // Exchange the code for an access token
    fetch('/api/auth/exchange', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, state }),
    })
      .then(r => r.json())
      .then(data => {
        if (data.error) {
          failWith(data.error)
        } else {
          setStatus('success')
          setMessage(`Connected to ${data.instanceUrl || 'Salesforce'}`)
          // Some phones open the login in a separate tab without a link to the
          // first one. Then this tab continues to the dashboard by itself.
          if (!window.opener || window.opener.closed) {
            window.location.replace(state?.startsWith('b.') ? '/dashboard/compare' : '/dashboard')
            return
          }
          notifyParent('LOGIN_SUCCESS')
          // Close popup after a short delay so user sees the success screen
          setTimeout(() => window.close(), SUCCESS_CLOSE_DELAY_MS)
        }
      })
      .catch(err => {
        const msg = err.message || 'Unknown error during token exchange.'
        failWith(msg)
      })

    function failWith(msg) {
      setStatus('error')
      setMessage(msg)
      notifyParent(`LOGIN_ERROR:${msg}`)
      // Auto-close on error too — prevents the next login attempt from
      // re-using a stale popup. The user already sees the error on the
      // parent page, so they don't need this window lingering.
      setTimeout(() => { try { window.close() } catch {} }, ERROR_CLOSE_DELAY_MS)
    }
  }, [])

  function notifyParent(msg) {
    try {
      if (window.opener && !window.opener.closed) {
        window.opener.postMessage(msg, window.location.origin)
      }
    } catch {}
  }

  const icons = { processing: '⏳', success: '✅', error: '❌' }
  const titles = {
    processing: 'Connecting…',
    success:    'You are connected',
    error:      'Login did not work',
  }
  const subtexts = {
    processing: 'This takes a few seconds.',
    success:    'This window will close automatically.',
    error:      'This window will close automatically. You can retry from the main page.',
  }

  return (
    <div className="callback-wrap bg-dots">
      <div className="callback-card">
        <div className="callback-icon">{icons[status]}</div>
        <h2 className="callback-title">{titles[status]}</h2>
        <p className="callback-msg">{message}</p>
        <p className="callback-msg" style={{ margin: '8px 0 20px' }}>
          {subtexts[status]}
        </p>
        {status === 'error' && (
          <button
            onClick={() => window.close()}
            className="btn-plain"
          >
            Close
          </button>
        )}
      </div>
    </div>
  )
}
