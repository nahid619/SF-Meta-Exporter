import { NextResponse } from 'next/server'
import { getSession, getSlot, saveSession } from '@/lib/session'
import { isSalesforceUrl } from '@/lib/salesforce/domain'
import { detectApiVersion } from '@/lib/salesforce/org'

const ended = () => NextResponse.json(
  { error: 'Your Salesforce login has ended. Please log in again.', code: 'LOGIN_ENDED' }, { status: 401 })

/**
 * POST /api/auth/refresh — makes sure the login still works, and renews it when needed.
 *
 * Newer Salesforce apps give a new refresh token each time and cancel the old one. Using
 * an old one twice cancels the whole login. So: the browser calls this route one at a time
 * (see lib/sf/client.js), the current token is tested first, and a new refresh token is
 * always saved.
 */
export async function POST(request) {
  const session = await getSession(getSlot(request))
  if (!session.accessToken || !session.instanceUrl) return ended()

  try {
    const test = await fetch(`${session.instanceUrl}/services/data/v${session.apiVersion}/`, {
      headers: { Authorization: `Bearer ${session.accessToken}` }, redirect: 'manual', signal: AbortSignal.timeout(20_000),
    })
    if (test.status !== 401) return NextResponse.json({ ok: true, renewed: false })
    if (!session.refreshToken || !session.consumerKey || !isSalesforceUrl(session.sfBaseUrl)) return ended()

    const res = await fetch(`${session.sfBaseUrl}/services/oauth2/token`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: session.refreshToken, client_id: session.consumerKey }),
    })
    const data = await res.json().catch(() => ({}))

    if (!data.access_token) {
      if (!data.error) throw new Error(`HTTP ${res.status}`)
      session.refreshToken = undefined // it was refused, so it is of no use any more
      await session.save()
      return ended()
    }
    if (data.instance_url && new URL(data.instance_url).origin !== session.instanceUrl) return ended()

    session.accessToken = data.access_token
    if (data.refresh_token) session.refreshToken = data.refresh_token
    session.apiVersion = await detectApiVersion(session.instanceUrl, session.accessToken, session.apiVersion)
    await saveSession(session)
    return NextResponse.json({ ok: true, renewed: true })
  } catch (err) {
    return NextResponse.json({ error: `Could not reach Salesforce: ${err.message}`, code: 'NETWORK' }, { status: 502 })
  }
}
