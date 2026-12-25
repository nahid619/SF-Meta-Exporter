import { withOrg, readBody, badRequest, SalesforceError, ID_PATTERN } from '@/lib/server/salesforce'

export const maxDuration = 120

const JSON_HEADERS = { 'Content-Type': 'application/json' }
const TYPES        = ['ValidationRule', 'WorkflowRule', 'FlowDefinition']

/**
 * POST /api/sf/switch — turn one validation rule, workflow rule or flow on or off.
 * Body: { type, id, active, versionNumber? }  (versionNumber: which flow version to activate)
 *
 * Salesforce wants the whole Metadata back, so it is read right before the change.
 * Afterwards the item is read again: only what Salesforce confirms counts as done.
 */
export async function POST(request) {
  return withOrg(request, async ({ sf }) => {
    const { type, id, active, versionNumber } = await readBody(request)
    if (!TYPES.includes(type) || !ID_PATTERN.test(id || '') || typeof active !== 'boolean') throw badRequest('Unknown change.')
    if (type === 'FlowDefinition' && active && !(versionNumber > 0)) throw badRequest('Unknown flow version.')

    const path = `/tooling/sobjects/${type}/${id}`
    const read = async () => {
      const { Metadata } = await (await sf(path)).json()
      if (!Metadata) throw new SalesforceError('Salesforce did not give the details of this item. Check your permissions.', { status: 403 })
      return Metadata
    }
    const change = type === 'FlowDefinition' ? { activeVersionNumber: active ? versionNumber : 0 } : { active }

    await sf(path, { method: 'PATCH', headers: JSON_HEADERS, body: JSON.stringify({ Metadata: { ...await read(), ...change } }) })

    const after = await read()
    const isOn  = type === 'FlowDefinition' ? (after.activeVersionNumber || 0) > 0 : after.active === true
    if (isOn !== active) throw new SalesforceError(`Salesforce accepted the change, but the item is still ${isOn ? 'on' : 'off'}.`, { status: 409, code: 'NOT_CHANGED' })
    return Response.json({ success: true })
  }, { primaryOnly: true })
}
