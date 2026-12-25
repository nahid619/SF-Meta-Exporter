import { withOrg, readBody, badRequest, NAME_PATTERN } from '@/lib/server/salesforce'
import { describeMetadata, listMetadata } from '@/lib/server/metadataSoap'

export const maxDuration = 120

/**
 * POST /api/sf/metadata
 * { op: 'describe' }                              → { types: [{ name, inFolder, children }] }
 * { op: 'list', queries: [{ type, folder? }] }    → { items: [{ type, fullName, … }] }  (1 to 3 queries)
 */
export async function POST(request) {
  return withOrg(request, async ({ session }) => {
    const { op, queries } = await readBody(request)
    if (op === 'describe') return Response.json({ types: await describeMetadata(session) })
    if (op === 'list') {
      if (!Array.isArray(queries) || !queries.length || queries.length > 3
        || queries.some(q => !NAME_PATTERN.test(q?.type || '') || (q.folder != null && (typeof q.folder !== 'string' || q.folder.length > 255)))) throw badRequest('Unknown types.')
      return Response.json({ items: await listMetadata(session, queries) })
    }
    throw badRequest('Unknown action.')
  })
}
