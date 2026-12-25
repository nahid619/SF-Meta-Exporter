'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { OrgClient } from '@/lib/sf/client'

const OrgContext = createContext(null)
export const useOrg = () => useContext(OrgContext)

/**
 * The connected org for all dashboard pages: a client to talk to it, its object list,
 * and whether the login is still good.
 */
export default function OrgProvider({ session: first, children }) {
  const [session, setSession] = useState(first)
  const [state,   setState]   = useState('ok') // 'ok' | 'ended' | 'other' (another org is connected now)
  const [objects, setObjects] = useState({ list: [], loading: true, error: '' })

  const client = useMemo(() => new OrgClient({ instanceUrl: first.instanceUrl }), [first.instanceUrl])

  const check = useCallback(async () => {
    try {
      const data = await (await fetch('/api/auth/session', { cache: 'no-store' })).json()
      if (!data.authenticated) setState('ended')
      else if (data.instanceUrl !== first.instanceUrl) setState('other')
      else { setSession(data); setState('ok') }
    } catch { /* no internet for a moment: the next step will tell */ }
  }, [first.instanceUrl])

  useEffect(() => {
    const ended = e => { if (e.detail.slot === 'a') setState('ended') }
    window.addEventListener('sfmeta:login-ended', ended)
    window.addEventListener('focus', check)
    check()
    return () => { window.removeEventListener('sfmeta:login-ended', ended); window.removeEventListener('focus', check) }
  }, [check])

  const loadObjects = useCallback(async () => {
    setObjects(o => ({ ...o, loading: true, error: '' }))
    try { setObjects({ list: await client.objects(), loading: false, error: '' }) }
    catch (err) { setObjects({ list: [], loading: false, error: err.message }) }
  }, [client])

  const value = useMemo(() => ({ session, state, client, objects, loadObjects }), [session, state, client, objects, loadObjects])
  return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>
}

/** The object list is loaded once, by the first page that needs it. */
export function useObjects() {
  const { objects, loadObjects } = useOrg()
  const { loading, error, list } = objects
  useEffect(() => { if (!list.length && !error) loadObjects() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return { list, loading, error, reload: loadObjects }
}
