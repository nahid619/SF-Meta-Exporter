/**
 * Server side of every Salesforce call.
 *
 * The browser runs the jobs in small steps and asks one of the /api/sf routes for each
 * step. The routes add the access token (which never reaches the browser) and pass
 * Salesforce's answer through as a stream. That way:
 *   - no answer is limited to 4.5 MB (Vercel's limit for answers that are not streamed)
 *   - no job has to finish within one function's time limit
 *   - Cancel works at once, because the browser simply does not ask for the next step
 */

import { getSession, getSlot } from '@/lib/session'

export const ID_PATTERN   = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/
export const NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,254}$/

export class SalesforceError extends Error {
  constructor(message, { status = 500, code = 'SALESFORCE_ERROR' } = {}) {
    super(message)
    this.status = status
    this.code   = code
  }
}

export const badRequest = message => new SalesforceError(message, { status: 400, code: 'BAD_REQUEST' })

/** Turn a refused Salesforce answer into one clear error. */
export async function readError(res) {
  const text = await res.text().catch(() => '')
  let data
  try { data = JSON.parse(text) } catch {}
  const first = Array.isArray(data) ? data[0] : data
  const code  = first?.errorCode || first?.error || ''
  const message = first?.message || first?.error_description || first?.error || `Salesforce answered with HTTP ${res.status}`
  if (res.status === 401 || code === 'INVALID_SESSION_ID') {
    return new SalesforceError('Your Salesforce login has ended.', { status: 401, code: 'SESSION_EXPIRED' })
  }
  return new SalesforceError(message, { status: res.status, code: code || 'SALESFORCE_ERROR' })
}

/**
 * Wraps a route: checks the login, checks that the browser is still looking at the same
 * org, and turns errors into JSON.
 *
 * @param {Request} request
 * @param {(tools) => Promise<Response>} work
 *   tools.sf(path, init) — fetch below /services/data/vXX.0; throws on a refusal
 *   tools.raw(path, init) — fetch below the org's address; throws on a refusal
 * @param {{ primaryOnly?: boolean }} [options] primaryOnly: refuse the second (compare) org
 */
export async function withOrg(request, work, { primaryOnly = false } = {}) {
  try {
    const slot    = getSlot(request)
    const session = await getSession(slot)
    if (!session.accessToken) {
      throw new SalesforceError('You are not logged in.', { status: 401, code: 'NOT_LOGGED_IN' })
    }
    if (primaryOnly && slot !== 'a') throw badRequest('The second org is only for reading.')

    // Another tab can log in to a different org while a job runs here.
    if (request.headers.get('x-instance') !== session.instanceUrl) {
      throw new SalesforceError(
        'You are now connected to a different org than the one on this page. Nothing was changed. Reload the page and check the org.',
        { status: 409, code: 'ORG_CHANGED' }
      )
    }

    const raw = async (path, init = {}) => {
      const { timeout = 110_000, ...rest } = init
      const res = await fetch(`${session.instanceUrl}${path}`, {
        ...rest,
        redirect: 'manual',
        signal:   AbortSignal.timeout(timeout),
        headers:  { Authorization: `Bearer ${session.accessToken}`, ...rest.headers },
      })
      if (!res.ok) throw await readError(res)
      return res
    }
    const base = `/services/data/v${session.apiVersion}`

    return await work({ session, raw, sf: (path, init) => raw(`${base}${path}`, init) })
  } catch (err) {
    if (err instanceof SalesforceError) {
      return Response.json({ error: err.message, code: err.code, refused: true }, { status: err.status })
    }
    const slow = err?.name === 'TimeoutError'
    if (!slow && !err?.cause && err?.message !== 'fetch failed') { // our own mistake, not the network
      console.error(err)
      return Response.json({ error: `Something went wrong in the app: ${err?.message || err}`, code: 'APP_ERROR' }, { status: 500 })
    }
    return Response.json(
      { error: slow ? 'Salesforce took too long to answer.' : `Could not reach Salesforce: ${err?.message || err}`, code: slow ? 'TIMEOUT' : 'NETWORK' },
      { status: slow ? 504 : 502 }
    )
  }
}

/** Stream Salesforce's answer to the browser without collecting it first. */
export function passThrough(res, headers = {}) {
  const usage = res.headers.get('sforce-limit-info')?.match(/api-usage=(\d+\/\d+)/)?.[1]
  return new Response(res.body, {
    status: 200,
    headers: {
      'Content-Type':  res.headers.get('content-type') || 'application/octet-stream',
      'Cache-Control': 'no-store',
      ...(usage ? { 'x-api-usage': usage } : {}),
      ...headers,
    },
  })
}

export async function readBody(request) {
  try {
    const body = await request.json()
    if (body && typeof body === 'object') return body
  } catch {}
  throw badRequest('The request could not be read.')
}
