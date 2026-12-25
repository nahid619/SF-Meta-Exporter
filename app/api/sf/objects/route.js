import { withOrg } from '@/lib/server/salesforce'

/** GET /api/sf/objects — all objects that can be queried */
export async function GET(request) {
  return withOrg(request, async ({ sf }) => {
    const { sobjects = [] } = await (await sf('/sobjects')).json()
    const objects = sobjects
      .filter(o => o.queryable && !o.deprecatedAndHidden)
      .map(o => ({ name: o.name, label: o.label || o.name, custom: !!o.custom, createable: !!o.createable, prefix: o.keyPrefix || '' }))
      .sort((a, b) => a.name.localeCompare(b.name))
    return Response.json({ objects })
  })
}
