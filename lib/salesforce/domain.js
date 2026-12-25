/**
 * Checks and cleans Salesforce addresses.
 *
 * Only real Salesforce hosts are accepted. The check looks at how the host name
 * ENDS, so "x.salesforce.com.evil.example" and "evil.example/.salesforce.com"
 * are both refused.
 *
 * No server-only imports here: the login page uses this file too.
 */

const ALLOWED_ENDINGS = ['.salesforce.com', '.force.com', '.salesforce.mil']
const HOST_PATTERN    = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/

export const DOMAIN_HELP =
  'This is not a Salesforce address. Use your My Domain address, for example mycompany.my.salesforce.com.'

export function isSalesforceHost(host) {
  const h = String(host || '').toLowerCase()
  return HOST_PATTERN.test(h) && ALLOWED_ENDINGS.some(end => h.endsWith(end))
}

/** True for "https://<real salesforce host>" with nothing unusual in it. */
export function isSalesforceUrl(value) {
  try {
    const u = new URL(value)
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && isSalesforceHost(u.hostname)
  } catch {
    return false
  }
}

/**
 * Turn what a person types into a login address.
 *   mycompany                                  → https://mycompany.my.salesforce.com
 *   mycompany.my                               → https://mycompany.my.salesforce.com
 *   https://mycompany.my.salesforce.com/       → https://mycompany.my.salesforce.com
 *   https://mycompany.lightning.force.com/...  → https://mycompany.my.salesforce.com
 * Returns null when it is not a Salesforce address.
 */
export function toLoginUrl(raw) {
  const text = String(raw || '').trim().toLowerCase()
  if (!text) return null

  let url
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(text) ? text : `https://${text}`)
  } catch {
    return null
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.port || url.username || url.password) return null

  let host = url.hostname
  if (/^[a-z0-9-]+$/.test(host))                          host = `${host}.my.salesforce.com`
  else if (/^[a-z0-9-]+(\.(sandbox|develop|scratch|trailblaze|demo|patch|free))?\.my$/.test(host)) host = `${host}.salesforce.com`
  else if (host.endsWith('.lightning.force.com'))         host = host.replace(/\.lightning\.force\.com$/, '.my.salesforce.com')

  return isSalesforceHost(host) ? `https://${host}` : null
}
