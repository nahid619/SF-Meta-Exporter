import { withOrg, passThrough, badRequest, ID_PATTERN, NAME_PATTERN } from '@/lib/server/salesforce'

/**
 * GET /api/sf/record?type=ValidationRule&id=03d… — one Tooling record with its details.
 * Salesforce gives the Metadata of only one record at a time.
 */
export async function GET(request) {
  return withOrg(request, async ({ sf }) => {
    const params = new URL(request.url).searchParams
    const type   = params.get('type') || ''
    const id     = params.get('id')   || ''
    if (!NAME_PATTERN.test(type) || !ID_PATTERN.test(id)) throw badRequest('Unknown item.')
    return passThrough(await sf(`/tooling/sobjects/${type}/${id}`))
  })
}
