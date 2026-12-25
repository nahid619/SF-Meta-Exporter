import { withOrg, passThrough, badRequest, NAME_PATTERN } from '@/lib/server/salesforce'

/** GET /api/sf/describe?object=Account */
export async function GET(request) {
  return withOrg(request, async ({ sf }) => {
    const object = new URL(request.url).searchParams.get('object') || ''
    if (!NAME_PATTERN.test(object)) throw badRequest('Unknown object.')
    return passThrough(await sf(`/sobjects/${object}/describe`))
  })
}
