import { getIronSession } from 'iron-session'
import { cookies } from 'next/headers'
import crypto from 'crypto'

/** Two logins are possible: 'a' is the normal one, 'b' is the second org of Compare. */
const COOKIE_NAMES = { a: 'sfmeta_session', b: 'sfmeta_session_b' }

/** Which login a request is about. */
export function getSlot(request) {
  return request?.headers?.get('x-org') === 'b' ? 'b' : 'a'
}

/** Values that are written in this public repository, so they protect nothing. */
const PUBLIC_VALUES = new Set([
  'dev-fallback-password-change-in-production-32ch',
  'your-super-secret-password-at-least-32-chars',
])

export const SECRET_HELP =
  'SESSION_SECRET is missing or not safe. In Vercel open Settings → Environment Variables, ' +
  'add SESSION_SECRET with a random text of at least 32 characters, then redeploy.'

/**
 * The key that encrypts the login cookie.
 *
 * Production: must be set, at least 32 characters, and not one of the example
 * values from this repository. Anything else stops the app, because a known key
 * would let other people open or forge login cookies.
 *
 * Local development: a random key is made for this run, so you log in again
 * after a restart.
 */
function sessionSecret() {
  const value = process.env.SESSION_SECRET?.trim()
  if (value && value.length >= 32 && !PUBLIC_VALUES.has(value)) return value

  if (process.env.NODE_ENV === 'production') {
    throw Object.assign(new Error(SECRET_HELP), { code: 'SECRET_MISSING' })
  }
  if (!globalThis.__sfmeta_dev_secret) {
    globalThis.__sfmeta_dev_secret = crypto.randomBytes(32).toString('hex')
    console.warn('[session] SESSION_SECRET is not set. Using a random key for this run only.')
  }
  return globalThis.__sfmeta_dev_secret
}

/** True when the app has a safe key. The login page uses it to show a clear message. */
export function isSecretReady() {
  try { sessionSecret(); return true } catch { return false }
}

/**
 * Get the current iron-session from request cookies.
 * Works in both Server Components (page.js) and Route Handlers (route.js).
 *
 * Session shape:
 * {
 *   consumerKey:  string   — SF External Client App consumer key
 *   orgType:      string   — 'production' | 'sandbox' | 'custom' (what the user picked)
 *   domain:       string?  — custom domain, e.g. "myco.my.salesforce.com"
 *   sfBaseUrl:    string   — resolved SF auth base URL
 *   accessToken:  string   — SF OAuth access token
 *   refreshToken: string?  — gets a new access token when the old one ends
 *   instanceUrl:  string   — e.g. "https://myco.my.salesforce.com"
 *   apiVersion:   string   — e.g. "68.0"
 *   org:          object?  — { name, kind } read from Salesforce, see lib/salesforce/org.js
 *   userInfo:     object?  — { username, displayName, email }
 *   pending:      object?  — a login that has started but not finished
 * }
 */
export async function getSession(slot = 'a') {
  const cookieStore = await cookies()
  return getIronSession(cookieStore, {
    password:   sessionSecret(),
    cookieName: COOKIE_NAMES[slot] || COOKIE_NAMES.a,
    cookieOptions: {
      httpOnly: true,
      secure:   process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge:   60 * 60 * 24 * 7, // 7 days
    },
  })
}

/** Save the session. A very long token can make the cookie too big; then we do without the refresh token. */
export async function saveSession(session) {
  try {
    await session.save()
  } catch (err) {
    if (!session.refreshToken) throw err
    session.refreshToken = undefined
    await session.save()
  }
}
