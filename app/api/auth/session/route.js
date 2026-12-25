import { NextResponse } from 'next/server'
import { getSession, getSlot, isSecretReady, SECRET_HELP } from '@/lib/session'
import { fetchOrgInfo } from '@/lib/salesforce/org'

export const dynamic = 'force-dynamic'

/**
 * GET /api/auth/session
 * Returns the current authentication status and public session data.
 * Never returns the raw accessToken.
 */
export async function GET(request) {
  if (!isSecretReady()) {
    return NextResponse.json({ authenticated: false, setupError: SECRET_HELP })
  }

  const session = await getSession(getSlot(request))
  if (!session.accessToken) return NextResponse.json({ authenticated: false })

  // Logins made before this version do not know their org kind yet.
  if (!session.org || session.org.kind === 'unknown') {
    session.org = await fetchOrgInfo(session)
    if (session.org.kind !== 'unknown') await session.save()
  }

  return NextResponse.json({
    authenticated: true,
    instanceUrl:   session.instanceUrl,
    orgType:       session.orgType,
    org:           session.org,
    domain:        session.domain  || null,
    apiVersion:    session.apiVersion,
    userInfo:      session.userInfo || null,
  })
}
