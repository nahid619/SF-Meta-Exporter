'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { toLoginUrl, DOMAIN_HELP } from '@/lib/salesforce/domain'
import { startLogin } from '@/lib/login'
import { GROUPS, TOOLS } from '@/lib/menu'
import Icon from '@/components/ui/Icon'
import ThemeButton from '@/components/ThemeButton'

// SetupGuide uses window APIs — load client-side only
const SetupGuide = dynamic(() => import('@/components/SetupGuide'), { ssr: false })

const SF_CLOUD = (
  <svg width="20" height="14" viewBox="0 0 20 14" fill="none" aria-hidden>
    <path d="M8.3 2.4a3.7 3.7 0 0 1 6.6 1.5A3 3 0 0 1 17 9.5H5.5a3 3 0 0 1-.4-6 3.7 3.7 0 0 1 3.2-1.1Z" fill="currentColor"/>
  </svg>
)

export default function LoginPage() {
  const router = useRouter()

  const [consumerKey,   setConsumerKey]   = useState('')
  const [orgType,       setOrgType]       = useState('production')
  const [customDomain,  setCustomDomain]  = useState('')
  const [isLoading,     setIsLoading]     = useState(false)
  const [error,         setError]         = useState(null)
  const [statusMsg,     setStatusMsg]     = useState(null)
  const [showGuide,     setShowGuide]     = useState(false)
  const [isResetting,   setIsResetting]   = useState(false)
  const [setupError,    setSetupError]    = useState(null) // the server is missing its secret key

  const loginRef = useRef(null)

  useEffect(() => {
    const saved = localStorage.getItem('sfmeta_consumer_key')
    if (saved) setConsumerKey(saved)

    fetch('/api/auth/session', { cache: 'no-store' })
      .then(r => r.json())
      .then(data => { if (data.setupError) setSetupError(data.setupError) })
      .catch(() => {})
  }, [])

  useEffect(() => () => loginRef.current?.close(), [])

  /**
   * Builds the Salesforce session-logout URL for the currently selected org.
   * Hitting this in a hidden popup clears the SF SSO cookie so the next
   * authorize attempt can't be silently auto-approved against the wrong org.
   */
  function buildSfLogoutUrl() {
    if (orgType === 'sandbox')    return 'https://test.salesforce.com/secur/logout.jsp'
    if (orgType === 'custom' && customDomain.trim()) {
      const base = toLoginUrl(customDomain)
      if (base) return `${base}/secur/logout.jsp`
    }
    return 'https://login.salesforce.com/secur/logout.jsp'
  }

  async function handleLogin() {
    if (!consumerKey.trim()) {
      setError('Enter your Consumer Key first. The setup guide shows where to find it.')
      return
    }
    if (orgType === 'custom' && !toLoginUrl(customDomain)) {
      setError(customDomain.trim() ? DOMAIN_HELP : 'Enter your My Domain address first.')
      return
    }

    setIsLoading(true)
    setError(null)
    setStatusMsg(null)

    try {
      loginRef.current?.close()
      loginRef.current = startLogin({ consumerKey, orgType, domain: customDomain })
      setStatusMsg('Log in to Salesforce in the window that opens…')
      await loginRef.current.done
      // Saved only now, because a wrong key should not come back after a reload
      localStorage.setItem('sfmeta_consumer_key', consumerKey.trim())
      setStatusMsg('Connected. Opening the dashboard…')
      setTimeout(() => router.push('/dashboard'), 700)
    } catch (err) {
      setError(err.message)
      setStatusMsg(null)
      setIsLoading(false)
    }
  }

  /**
   * "Start fresh" — gives the user an explicit recovery path when something
   * has gone sideways. Clears:
   *   1. Our own iron-session cookie (server-side)
   *   2. The saved consumer key in localStorage
   *   3. The Salesforce SSO cookie (best-effort, via hidden popup to /secur/logout.jsp)
   *   4. Any in-memory error / status state on this page
   */
  async function handleReset() {
    if (isResetting) return
    setIsResetting(true)
    setError(null)
    setStatusMsg('Clearing the saved login…')

    try {
      // 1. Nuke our own session
      await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {})

      // 2. Clear locally-cached consumer key
      try { localStorage.removeItem('sfmeta_consumer_key') } catch {}
      setConsumerKey('')

      // 3. Best-effort: log the browser out of Salesforce. Different orgs
      //    require different logout URLs, so we use the currently selected
      //    one. Opens in a tiny offscreen popup and closes itself.
      const logoutUrl = buildSfLogoutUrl()
      const lw = window.open(
        logoutUrl, `sf_logout_${Date.now()}`,
        'width=420,height=300,left=-2000,top=-2000'
      )
      setTimeout(() => { try { lw?.close() } catch {} }, 1800)

      // 4. Reset any popup state we were holding
      loginRef.current?.close()

      setStatusMsg('Cleared. You can connect again.')
      setTimeout(() => setStatusMsg(null), 2500)
    } catch (err) {
      setError(`Reset failed: ${err.message}`)
    } finally {
      setIsLoading(false)
      setIsResetting(false)
    }
  }

  return (
    <>
      <div className="login-wrap bg-dots">
        <div className="login-card" style={{ position: 'relative' }}>

          <ThemeButton className="login-help login-theme" />
          <button type="button" className="login-help" onClick={() => setShowGuide(true)} aria-label="Open the setup guide">?</button>

          {/* ── Left branding panel ──────────────────────────────────────── */}
          <aside className="login-brand">
            <div className="brand-logo">
              <div className="brand-icon">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="white" aria-hidden>
                  <path d="M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2Zm-7 14-5-5 1.4-1.4L12 14.2l7.6-7.6L21 8l-9 9Z"/>
                </svg>
              </div>
              <div>
                <div className="brand-name">SF Meta Exporter</div>
              </div>
            </div>

            <p className="brand-desc">
              Export, back up and manage your Salesforce org from the browser.
            </p>

            <div className="brand-divider" />

            <h2 className="login-tools-title">{TOOLS.length} tools</h2>

            <div className="module-list">
              {GROUPS.map(group => (
                <div key={group.title} className="module-group" style={{ '--hue': group.hue }}>
                  <h3>{group.title}</h3>
                  {group.tools.map(tool => (
                    <div key={tool.id} className="module-item"><Icon name={tool.icon} size={17} /><span>{tool.name}</span></div>
                  ))}
                </div>
              ))}
            </div>

            <button type="button" className="login-guide-btn" onClick={() => setShowGuide(true)}>
              <strong>First time here?</strong> Follow the setup guide. It takes about 10 minutes.
            </button>
          </aside>

          {/* ── Right form panel ─────────────────────────────────────────── */}
          <main className="login-form-panel">
            <h1 className="form-heading">Connect to Salesforce</h1>
            <p className="form-subheading">
              You log in on Salesforce&apos;s own page. This app never sees your password.
            </p>

            {/* Consumer Key */}
            <div className="field-group">
              <label className="field-label" htmlFor="consumer-key">
                Consumer Key
              </label>
              <input
                id="consumer-key"
                type="text"
                className="field-input"
                placeholder="3MVG9…"
                value={consumerKey}
                onChange={e => setConsumerKey(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && !isLoading && handleLogin()}
                autoComplete="off"
                spellCheck={false}
              />
              <p className="field-hint">
                Don&apos;t have one yet?{' '}
                <button type="button" className="link-btn" onClick={() => setShowGuide(true)}>Open the setup guide</button>
              </p>
            </div>

            {/* Org type */}
            <div className="field-group">
              <div className="field-label" id="org-type-label">Org type</div>
              <div className="seg-control" role="group" aria-labelledby="org-type-label">
                {[
                  { value: 'production', label: 'Production'    },
                  { value: 'sandbox',    label: 'Sandbox'       },
                  { value: 'custom',     label: 'My Domain'     },
                ].map(opt => (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={orgType === opt.value}
                    className={`seg-btn ${orgType === opt.value ? 'active' : ''}`}
                    onClick={() => { setOrgType(opt.value); setError(null) }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Custom domain */}
            {orgType === 'custom' && (
              <div className="field-group">
                <label className="field-label" htmlFor="custom-domain">My Domain address</label>
                <input
                  id="custom-domain"
                  type="text"
                  className="field-input"
                  placeholder="mycompany.my.salesforce.com"
                  value={customDomain}
                  onChange={e => setCustomDomain(e.target.value)}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                />
                <p className="field-hint">In Salesforce: Setup → My Domain → Current My Domain URL.</p>
              </div>
            )}

            {/* Connect button */}
            <button
              type="button"
              className="btn-primary"
              onClick={handleLogin}
              disabled={isLoading || isResetting || !!setupError}
            >
              {isLoading
                ? <><div className="spinner" /> Waiting for Salesforce…</>
                : <>{SF_CLOUD} Connect with Salesforce</>
              }
            </button>

            <button
              type="button"
              className="btn-plain"
              onClick={handleReset}
              disabled={isResetting}
              style={{ marginTop: '12px', width: '100%' }}
            >
              {isResetting ? 'Clearing…' : 'Clear saved login and start over'}
            </button>

            {setupError && <div className="form-error" role="alert"><strong>The app is not set up yet.</strong><br />{setupError}</div>}
            {error && <div className="form-error" role="alert">{error}</div>}
            {statusMsg && !error && (
              <div className="form-status">
                <div className="spinner" aria-hidden />
                {statusMsg}
              </div>
            )}
          </main>
        </div>
      </div>

      {/* Setup Guide modal */}
      {showGuide && <SetupGuide onClose={() => setShowGuide(false)} />}
    </>
  )
}
