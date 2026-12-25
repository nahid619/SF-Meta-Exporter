import { NextResponse } from 'next/server'
import { getSession, getSlot, SECRET_HELP } from '@/lib/session'
import { ORG_URLS } from '@/lib/config'
import { toLoginUrl, DOMAIN_HELP } from '@/lib/salesforce/domain'
import crypto from 'crypto'

function generatePKCEPair() {
  const verifier  = crypto.randomBytes(48).toString('base64url')
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url')
  return { verifier, challenge }
}

/**
 * Build the redirect URI from the actual incoming request — no env var needed.
 *
 * Priority:
 *   1. NEXT_PUBLIC_APP_URL env var (explicit override, useful for production)
 *   2. Origin header (always sent by browsers in POST requests — most reliable)
 *   3. Host header (fallback for non-browser clients)
 */
function buildRedirectUri(request) {
  const envUrl = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/$/, '')
  if (envUrl) return `${envUrl}/auth/callback`

  const origin = request.headers.get('origin')
  if (origin) return `${origin}/auth/callback`

  const host     = request.headers.get('host') || 'localhost:3000'
  const isLocal  = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)
  const fwdProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
  return `${fwdProto ?? (isLocal ? 'http' : 'https')}://${host}/auth/callback`
}

/**
 * POST /api/auth/initiate
 * Starts a login and returns the Salesforce address to open.
 *
 * The current login (if any) stays untouched until the new one succeeds, so a
 * cancelled or failed attempt does not log anyone out.
 */
export async function POST(request) {
  const { consumerKey, orgType, domain, forceLogin } = await request.json().catch(() => ({}))

  if (!consumerKey?.trim()) {
    return NextResponse.json({ error: 'Enter your Consumer Key first.' }, { status: 400 })
  }

  let sfBaseUrl
  if (orgType === 'custom') {
    if (!domain?.trim()) {
      return NextResponse.json({ error: 'Enter your My Domain address first.' }, { status: 400 })
    }
    sfBaseUrl = toLoginUrl(domain)
    if (!sfBaseUrl) return NextResponse.json({ error: DOMAIN_HELP }, { status: 400 })
  } else {
    sfBaseUrl = ORG_URLS[orgType] ?? ORG_URLS.production
  }

  const slot = getSlot(request) // 'b' = the second org of Compare
  let session
  try {
    session = await getSession(slot)
  } catch (err) {
    if (err.code === 'SECRET_MISSING') return NextResponse.json({ error: SECRET_HELP }, { status: 500 })
    throw err
  }

  const redirectUri             = buildRedirectUri(request)
  const { verifier, challenge } = generatePKCEPair()
  // Salesforce sends this value back. If it differs, the reply belongs to
  // another login attempt (or to somebody else) and is refused.
  const state                   = `${slot}.${crypto.randomBytes(24).toString('base64url')}`

  const params = new URLSearchParams({
    response_type:         'code',
    client_id:             consumerKey.trim(),
    redirect_uri:          redirectUri,
    code_challenge:        challenge,
    code_challenge_method: 'S256',
    state,
  })
  // Always show the Salesforce login form, even with an active Salesforce
  // cookie. Otherwise a retry after a wrong org fails again without a form.
  if (forceLogin !== false) params.set('prompt', 'login')

  session.pending = {
    state,
    verifier,
    redirectUri,
    sfBaseUrl,
    consumerKey: consumerKey.trim(),
    orgType:     ['sandbox', 'custom'].includes(orgType) ? orgType : 'production',
    domain:      orgType === 'custom' ? sfBaseUrl.replace('https://', '') : null,
  }
  await session.save()

  return NextResponse.json({
    authUrl: `${sfBaseUrl}/services/oauth2/authorize?${params.toString()}`,
    redirectUri,
  })
}
