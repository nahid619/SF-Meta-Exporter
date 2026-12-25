import { withOrg, passThrough, readBody, badRequest, NAME_PATTERN } from '@/lib/server/salesforce'

export const maxDuration = 120

/**
 * POST /api/sf/collections — insert or update up to 200 records of one object (Restore).
 * Body: { op: 'insert' | 'update', object, records }
 */
export async function POST(request) {
  return withOrg(request, async ({ sf }) => {
    const { op, object, records } = await readBody(request)
    if (!['insert', 'update'].includes(op))                  throw badRequest('Unknown action.')
    if (!NAME_PATTERN.test(object || ''))                    throw badRequest('Unknown object.')
    if (!Array.isArray(records) || !records.length || records.length > 200) throw badRequest('Send 1 to 200 records.')

    return passThrough(await sf('/composite/sobjects', {
      method:  op === 'insert' ? 'POST' : 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({
        allOrNone: false,
        records:   records.map(r => ({ ...r, attributes: { type: object } })),
      }),
    }))
  }, { primaryOnly: true })
}
