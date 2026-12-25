'use client'

import { useEffect, useRef, useState } from 'react'

const LOCAL_URL = 'http://localhost:3000/auth/callback'

/** A value the person has to paste into Salesforce, with a Copy button. */
function CopyRow({ label, value }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      // Older browsers and pages without https
      const el = document.createElement('textarea')
      el.value = value
      document.body.appendChild(el)
      el.select()
      document.execCommand('copy')
      el.remove()
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="guide-copy">
      {label && <div className="guide-copy-label">{label}</div>}
      <div className="guide-copy-row">
        <code>{value}</code>
        <button type="button" className={copied ? 'done' : ''} onClick={copy} aria-label={`Copy ${label || value}`}>
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  )
}

function Step({ number, title, children }) {
  return (
    <li className="guide-step">
      <div className="guide-num" aria-hidden>{number}</div>
      <div>
        <h3>{title}</h3>
        {children}
      </div>
    </li>
  )
}

/** rows: [[name in Salesforce, what to enter or choose], …] */
function Settings({ rows }) {
  return (
    <table className="guide-table">
      <tbody>
        {rows.map(([name, value]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td>{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const On  = () => <span className="guide-on">Turn on</span>
const Off = () => <span className="guide-off">Turn off</span>

export default function SetupGuide({ onClose }) {
  const boxRef = useRef(null)

  // This component only loads in the browser, so window is always there.
  const { origin, hostname } = window.location
  const isLocal  = ['localhost', '127.0.0.1'].includes(hostname)
  const isLanIp  = !isLocal && /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)
  const callback = isLocal || isLanIp ? LOCAL_URL : `${origin}/auth/callback`

  useEffect(() => {
    const before = document.activeElement
    boxRef.current?.focus()
    const onKey = e => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      before?.focus?.()
    }
  }, [onClose])

  return (
    <div className="dialog-backdrop guide-backdrop" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="guide" role="dialog" aria-modal="true" aria-labelledby="guide-title" tabIndex={-1} ref={boxRef}>

        <header className="guide-head">
          <div>
            <h2 id="guide-title">Setup guide</h2>
            <p>You do this once for each Salesforce org. It takes about 10 minutes.</p>
          </div>
          <button type="button" className="guide-close" onClick={onClose} aria-label="Close the setup guide">×</button>
        </header>

        <div className="guide-body">
          {isLanIp && (
            <div className="guide-note warn" style={{ margin: '0 0 24px' }}>
              <strong>Open the app at http://localhost:3000 instead.</strong> You are using {hostname}, and
              Salesforce does not accept that kind of address.
            </div>
          )}

          <ol className="guide-steps">
            <Step number={1} title="Open Setup in Salesforce">
              <p>Log in to your Salesforce org. Click the <strong>gear icon</strong> at the top right, then <strong>Setup</strong>.</p>
            </Step>

            <Step number={2} title="Create a new External Client App">
              <p>Type this in the <strong>Quick Find</strong> box on the left, and open the result:</p>
              <CopyRow value="External Client App Manager" />
              <p style={{ marginTop: '12px' }}>Click <strong>New External Client App</strong> at the top right.</p>
              <div className="guide-note">
                <strong>Can&apos;t see it?</strong> Ask your Salesforce admin for access. Don&apos;t make a Connected App
                instead: Salesforce now blocks new ones by default.
              </div>
            </Step>

            <Step number={3} title="Fill in the basic information">
              <Settings rows={[
                ['External Client App Name', 'SFMetaExporter'],
                ['API Name',                 'Salesforce fills this in for you'],
                ['Contact Email',            'Your email address'],
                ['Distribution State',       'Local'],
              ]} />
            </Step>

            <Step number={4} title="Turn on OAuth and paste the callback URL">
              <p>Open the <strong>OAuth Settings</strong> section and tick <strong>Enable OAuth</strong>.</p>
              <CopyRow label="Paste this into Callback URL" value={callback} />
              {callback !== LOCAL_URL && (
                <div className="guide-note">
                  Do you also run this app on your own computer? Then add <code>{LOCAL_URL}</code> on a second line.
                </div>
              )}
            </Step>

            <Step number={5} title="Choose the OAuth scopes">
              <p>Scopes say what the app may do. Move these two to the <strong>Selected</strong> side:</p>
              <Settings rows={[
                ['Full access (full)', 'Lets the app read and change what you can'],
                ['Perform requests at any time (refresh_token, offline_access)', 'Lets the login last longer'],
              ]} />
              <div className="guide-note">
                The app can never do more than your own Salesforce user is allowed to do.
              </div>
            </Step>

            <Step number={6} title="Set the login and security options">
              <p>These are in the same section, a little lower:</p>
              <Settings rows={[
                ['Enable Authorization Code and Credentials Flow', <On key="a" />],
                ['Require user credentials in the POST body',      <Off key="b" />],
                ['Require Proof Key for Code Exchange (PKCE)',     <On key="c" />],
                ['Require secret for Web Server Flow',             <Off key="d" />],
                ['Require secret for Refresh Token Flow',          <Off key="e" />],
                ['Enforce Refresh Token IP Allowlist (if you see it)', <Off key="f" />],
              ]} />
              <p style={{ marginTop: '12px' }}>Leave all other options as they are.</p>
            </Step>

            <Step number={7} title="Save, then set the policies">
              <p>Click <strong>Create</strong>. Then open the <strong>Policies</strong> tab, click <strong>Edit</strong>, and set:</p>
              <Settings rows={[
                ['Permitted Users', 'All users can self-authorize'],
                ['IP Relaxation',   'Relax IP restrictions'],
                ['Refresh Token Policy', 'Leave as it is'],
              ]} />
              <p style={{ marginTop: '12px' }}>Click <strong>Save</strong>.</p>
              <div className="guide-note warn">
                <strong>Wait 2 to 10 minutes.</strong> A new app does not work right away. If the login fails at
                first, try again a little later.
              </div>
            </Step>

            <Step number={8} title="Copy your Consumer Key">
              <p>
                Open the <strong>Settings</strong> tab, then <strong>OAuth Settings</strong>, and click{' '}
                <strong>Consumer Key and Secret</strong>. Salesforce sends a code to your email. Enter it, then copy
                the <strong>Consumer Key</strong>. It is a long text that usually starts with <code>3MVG</code>.
              </p>
              <p>You don&apos;t need the Consumer Secret. Never share it, and don&apos;t paste it here.</p>
            </Step>

            <Step number={9} title="Connect">
              <p>
                Close this guide, paste the Consumer Key, choose your org type and click{' '}
                <strong>Connect with Salesforce</strong>. A Salesforce window opens. Log in there and click <strong>Allow</strong>.
              </p>
            </Step>
          </ol>

          <div className="guide-note" style={{ marginTop: '8px' }}>
            <strong>Where is my data kept?</strong> Your login and Consumer Key are stored in an encrypted cookie in
            your own browser. The app has no database. Each person uses their own Consumer Key and their own login.
          </div>
        </div>

        <footer className="guide-foot">
          <a href="https://help.salesforce.com/s/articleView?id=xcloud.configure_external_client_app_oauth_settings.htm&type=5" target="_blank" rel="noopener noreferrer">
            Salesforce help page
          </a>
          <button type="button" className="btn-primary" onClick={onClose}>Close the guide</button>
        </footer>
      </div>
    </div>
  )
}
