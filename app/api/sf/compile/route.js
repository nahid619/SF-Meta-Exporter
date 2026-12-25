import { withOrg, passThrough, SalesforceError } from '@/lib/server/salesforce'

export const maxDuration = 300

/**
 * POST /api/sf/compile — asks Salesforce to compile the Apex that it marked as invalid.
 * It does not change any code. Needs API 68 (Winter '27) and the Author Apex permission.
 */
export async function POST(request) {
  return withOrg(request, async ({ session, sf }) => {
    if (parseFloat(session.apiVersion) < 68) {
      throw new SalesforceError('This check needs API version 68 or newer.', { status: 400, code: 'API_TOO_OLD' })
    }
    return passThrough(await sf('/tooling/apexCompileResults/', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', timeout: 290_000,
    }))
  }, { primaryOnly: true })
}
