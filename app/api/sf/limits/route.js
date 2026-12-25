import { withOrg, passThrough } from '@/lib/server/salesforce'

/** GET /api/sf/limits — storage and API use of the org */
export async function GET(request) {
  return withOrg(request, async ({ sf }) => passThrough(await sf('/limits')))
}
