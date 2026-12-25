import { NextResponse } from 'next/server'
import crypto from 'crypto'
import { getSession, saveSession } from '@/lib/session'
import { isSalesforceUrl } from '@/lib/salesforce/domain'
import { detectApiVersion, fetchOrgInfo, fetchUserInfo } from '@/lib/salesforce/org'

function sameText(a, b) {
  const x = Buffer.from(String(a || ''))
  const y = Buffer.from(String(b || ''))
  return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y)
}

const fail = (error, status = 400) => NextResponse.json({ error }, { status })

/**
 * POST /api/auth/exchange
 * Exchanges the Salesforce OAuth code for an access token and finishes the login.
 *
 * Body: { code: string, state: string }
 */
export async function POST(request) {
  const { code, state } = await request.json().catch(() => ({}))

  // The first letter says which login this is; the whole text is checked below.
  const session = await getSession(String(state || '').startsWith('b.') ? 'b' : 'a')
  const pending = session.pending

  if (!pending?.verifier || !pending.consumerKey || !isSalesforceUrl(pending.sfBaseUrl)) {
    return fail('This login has expired. Please start again.')
  }
  if (!sameText(state, pending.state)) {
    return fail('This reply does not belong to your login. Please start again.')
  }
  if (!code?.trim()) return fail('Salesforce did not send a login code. Please start again.')

  let tokenData
  try {
    const tokenRes = await fetch(`${pending.sfBaseUrl}/services/oauth2/token`, {
      method:   'POST',
      headers:  { 'Content-Type': 'application/x-www-form-urlencoded' },
      redirect: 'error',
      signal:   AbortSignal.timeout(30_000),
      body: new URLSearchParams({
        grant_type:    'authorization_code',
        code:          code.trim(),
        client_id:     pending.consumerKey,
        // Must be identical to the redirect_uri sent in the initiate step.
        redirect_uri:  pending.redirectUri,
        code_verifier: pending.verifier,
      }),
    })
    tokenData = await tokenRes.json()
  } catch (err) {
    return fail(`Could not reach Salesforce: ${err.message}`, 502)
  }

  if (tokenData.error) return fail(`Salesforce said: ${tokenData.error_description || tokenData.error}`)
  if (!tokenData.access_token || !tokenData.instance_url) {
    return fail('Salesforce sent an unexpected reply. Please try again.')
  }
  if (!isSalesforceUrl(tokenData.instance_url)) {
    return fail('The reply points to an address that is not Salesforce, so the login was stopped.')
  }

  const instanceUrl = new URL(tokenData.instance_url).origin
  const accessToken = tokenData.access_token
  const apiVersion  = await detectApiVersion(instanceUrl, accessToken)

  // Both are only for display and warnings, so a failure does not stop the login.
  const [userInfo, org] = await Promise.all([
    fetchUserInfo({ instanceUrl, accessToken }),
    fetchOrgInfo({ instanceUrl, accessToken, apiVersion }),
  ])

  session.accessToken = accessToken
  session.refreshToken = tokenData.refresh_token || undefined
  session.instanceUrl = instanceUrl
  session.apiVersion  = apiVersion
  session.org         = org
  session.consumerKey = pending.consumerKey
  session.orgType     = pending.orgType
  session.domain      = pending.domain
  session.sfBaseUrl   = pending.sfBaseUrl
  session.userInfo    = userInfo
  session.pending     = undefined
  await saveSession(session)

  return NextResponse.json({ success: true, instanceUrl, apiVersion })
}
