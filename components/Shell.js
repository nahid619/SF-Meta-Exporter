'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import Icon from '@/components/ui/Icon'
import OrgLabel, { needsCare } from '@/components/OrgLabel'
import ToolBoundary from '@/components/ToolBoundary'
import ThemeButton from '@/components/ThemeButton'
import { useOrg } from '@/components/OrgProvider'
import { GROUPS } from '@/lib/menu'
import { okToLeave, setBusy } from '@/lib/busy'

const LOGO = <path d="M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2Zm-7 14-5-5 1.4-1.4L12 14.2l7.6-7.6L21 8l-9 9Z" />

/** Menu, top bar and messages about the login. The page is in the middle. */
export default function Shell({ children }) {
  const { session, state } = useOrg()
  const pathname = usePathname()
  const router   = useRouter()
  const [open, setOpen] = useState(false)
  const address = session.instanceUrl.replace('https://', '')
  const person  = session.userInfo?.displayName || session.userInfo?.username

  useEffect(() => { setOpen(false) }, [pathname])
  useEffect(() => {
    if (!open) return
    const onKey = e => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  async function logOut() {
    if (!okToLeave()) return
    setBusy(null)
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {})
    router.push('/login')
  }

  const item = (href, icon, name) => (
    <Link key={href} href={href} prefetch={false} aria-current={pathname === href ? 'page' : undefined}
      onClick={e => { if (pathname === href) { setOpen(false); return } if (!okToLeave()) e.preventDefault() }}>
      <Icon name={icon} /><span>{name}</span>
    </Link>
  )

  return (
    <div className="shell">
      <a className="skip" href="#content">Go to the content</a>

      <div className={`menu-back ${open ? 'open' : ''}`} onClick={() => setOpen(false)} />
      <aside className={`menu ${open ? 'open' : ''}`} id="menu">
        <div className="menu-top">
          <Link href="/dashboard" className="menu-logo" onClick={e => { if (pathname !== '/dashboard' && !okToLeave()) e.preventDefault() }}>
            <span><svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden>{LOGO}</svg></span>SF Meta Exporter
          </Link>
          <button type="button" className="icon-btn menu-close" aria-label="Close the menu" onClick={() => setOpen(false)}><Icon name="close" /></button>
        </div>
        <nav aria-label="Tools">
          {item('/dashboard', 'home', 'Dashboard')}
          {GROUPS.map(group => (
            <div key={group.title} className="menu-group" style={{ '--hue': group.hue }}>
              <h2>{group.title}</h2>
              {group.tools.map(tool => item(`/dashboard/${tool.id}`, tool.icon, tool.name))}
            </div>
          ))}
        </nav>
        <div className="menu-foot">
          {person && <div className="menu-person"><strong>{person}</strong><small>{session.userInfo.username}</small></div>}
          <button type="button" className="btn" onClick={logOut}><Icon name="exit" size={18} />Log out</button>
        </div>
      </aside>

      <div className="shell-main">
        <header className={`topbar ${needsCare(session.org) ? 'danger' : 'safe'}`}>
          <button type="button" className="icon-btn menu-open" aria-label="Open the menu" aria-expanded={open} aria-controls="menu" onClick={() => setOpen(true)}><Icon name="menu" size={22} /></button>
          <OrgLabel org={session.org} />
          <div className="topbar-org">
            <strong>{session.org?.name || address}</strong>
            <small>{address}</small>
          </div>
          <div className={`topbar-state ${state}`} role="status">
            <span aria-hidden />{state === 'ok' ? `Connected · API ${session.apiVersion}` : state === 'ended' ? 'Login ended' : 'Other org'}
          </div>
          <ThemeButton />
        </header>

        {state !== 'ok' && (
          <div className="topbar-alert" role="alert">
            {state === 'ended'
              ? <>Your Salesforce login has ended. <Link href="/login">Log in again</Link></>
              : <>This browser is now connected to a different org. <button type="button" className="link-btn" onClick={() => window.location.reload()}>Reload the page</button> before you go on.</>}
          </div>
        )}

        <main id="content" tabIndex={-1}><ToolBoundary key={pathname}>{children}</ToolBoundary></main>
      </div>
    </div>
  )
}
