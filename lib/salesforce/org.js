import { API_VERSION } from '@/lib/config'

/** The newest API version this org supports. */
export async function detectApiVersion(instanceUrl, accessToken, fallback = API_VERSION) {
  try {
    const res = await fetch(`${instanceUrl}/services/data/`, {
      headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(10_000),
    })
    const versions = (await res.json()).map(v => v.version).filter(v => /^\d+\.\d$/.test(v))
    if (versions.length) return versions.sort((a, b) => parseFloat(b) - parseFloat(a))[0]
  } catch {}
  return fallback
}

/**
 * Asks Salesforce which kind of org this is.
 *
 * The button picked on the login page is not enough: a Developer org also logs in
 * through "Production", and "My Domain" can be anything.
 *
 * kind: 'production' | 'sandbox' | 'developer' | 'unknown'
 */
export async function fetchOrgInfo({ instanceUrl, accessToken, apiVersion }) {
  try {
    const q   = encodeURIComponent('SELECT Name, IsSandbox, OrganizationType FROM Organization LIMIT 1')
    const res = await fetch(`${instanceUrl}/services/data/v${apiVersion}/query?q=${q}`, {
      headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(20_000),
    })
    const o = (await res.json()).records?.[0]
    if (!o || typeof o.IsSandbox !== 'boolean') return { name: '', kind: 'unknown' }
    const kind = o.IsSandbox ? 'sandbox'
      : /developer/i.test(o.OrganizationType || '') ? 'developer'
      : 'production'
    return { name: o.Name || '', kind }
  } catch {
    return { name: '', kind: 'unknown' }
  }
}

export async function fetchUserInfo({ instanceUrl, accessToken }) {
  try {
    const res = await fetch(`${instanceUrl}/services/oauth2/userinfo`, {
      headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) return null
    const raw = await res.json()
    return {
      username:    raw.preferred_username || raw.email || '',
      displayName: raw.name || raw.preferred_username || '',
      email:       raw.email || '',
      userId:      raw.user_id || '',
    }
  } catch {
    return null
  }
}
