import { NextResponse } from 'next/server'
import { getSession, getSlot } from '@/lib/session'
import { isSalesforceUrl } from '@/lib/salesforce/domain'

/**
 * POST /api/auth/logout
 * Ends the login here and asks Salesforce to cancel it too, so copied tokens stop working.
 * Cancelling the refresh token also cancels the access tokens made with it.
 * Logging out still succeeds if Salesforce is down.
 */
export async function POST(request) {
  const slots = getSlot(request) === 'b' ? ['b'] : ['a', 'b']
  for (const slot of slots) await endLogin(await getSession(slot))
  return NextResponse.json({ success: true })
}

async function endLogin(session) {
  const { accessToken, refreshToken, instanceUrl } = session
  if (accessToken && isSalesforceUrl(instanceUrl)) {
    for (const token of [refreshToken, accessToken].filter(Boolean)) {
      try {
        await fetch(`${instanceUrl}/services/oauth2/revoke`, {
          method:  'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body:    new URLSearchParams({ token }),
          signal:  AbortSignal.timeout(5_000),
        })
      } catch {}
    }
  }
  session.destroy()
}
