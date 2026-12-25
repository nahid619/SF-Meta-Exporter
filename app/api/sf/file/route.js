import { withOrg, passThrough, badRequest, ID_PATTERN } from '@/lib/server/salesforce'

export const maxDuration = 300

const PATHS = {
  version:    id => `/sobjects/ContentVersion/${id}/VersionData`,
  attachment: id => `/sobjects/Attachment/${id}/Body`,
}

/** GET /api/sf/file?kind=version&id=068… — the content of one file */
export async function GET(request) {
  return withOrg(request, async ({ sf }) => {
    const params = new URL(request.url).searchParams
    const path   = Object.hasOwn(PATHS, params.get('kind')) ? PATHS[params.get('kind')] : null
    const id     = params.get('id') || ''
    if (!path || !ID_PATTERN.test(id)) throw badRequest('Unknown file.')
    // Always as a plain download, so the browser never opens a file from the org as a page
    return passThrough(await sf(path(id), { timeout: 290_000 }), {
      'Content-Type':        'application/octet-stream',
      'Content-Disposition': 'attachment',
    })
  })
}
