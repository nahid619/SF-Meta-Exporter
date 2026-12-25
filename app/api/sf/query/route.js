import { withOrg, passThrough, readBody, badRequest, SalesforceError } from '@/lib/server/salesforce'

export const maxDuration = 120

const NEXT_PAGE = /^\/services\/data\/v\d+\.\d\/(tooling\/)?query\/[A-Za-z0-9-]+$/

/**
 * POST /api/sf/query — one page of a SOQL query.
 * Body: { soql, tooling?: boolean } or { next: nextRecordsUrl }
 */
export async function POST(request) {
  return withOrg(request, async ({ sf, raw }) => {
    const { soql, next, tooling } = await readBody(request)

    if (next) {
      if (!NEXT_PAGE.test(next)) throw badRequest('Unknown page.')
      return passThrough(await raw(next))
    }

    const text = String(soql || '').trim()
    if (!/^select\s/i.test(text)) throw badRequest('A query has to start with SELECT.')

    // Commas and spaces are the most common characters. Keeping them short matters,
    // because Salesforce refuses addresses above 16 KB.
    const q = encodeURIComponent(text).replace(/%2C/g, ',').replace(/%20/g, '+')
    if (q.length > 15_000) {
      throw new SalesforceError('This query is too long for Salesforce. Select fewer fields.', { status: 400, code: 'QUERY_TOO_LONG' })
    }
    return passThrough(await sf(`${tooling ? '/tooling' : ''}/query?q=${q}`))
  })
}
