import { withOrg, passThrough, badRequest, ID_PATTERN } from '@/lib/server/salesforce'

export const maxDuration = 300

const EXCEL = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** GET /api/sf/report?id=00O…&format=excel|json */
export async function GET(request) {
  return withOrg(request, async ({ sf }) => {
    const params = new URL(request.url).searchParams
    const id     = params.get('id') || ''
    const format = params.get('format')
    if (!ID_PATTERN.test(id)) throw badRequest('Unknown report.')

    if (format === 'excel') {
      return passThrough(await sf(`/analytics/reports/${id}`, { headers: { Accept: EXCEL }, timeout: 290_000 }))
    }
    return passThrough(await sf(`/analytics/reports/${id}?includeDetails=true`, { timeout: 290_000 }))
  })
}
