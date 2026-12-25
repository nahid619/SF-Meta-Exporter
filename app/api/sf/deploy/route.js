import { withOrg, readBody, badRequest, SalesforceError, ID_PATTERN } from '@/lib/server/salesforce'
import { buildTriggerZip } from '@/lib/server/triggerDeploy'

export const maxDuration = 120

/**
 * Switch Apex triggers on or off with Salesforce's Metadata API.
 * The deployment runs at Salesforce, so the browser starts it here and then asks for its state.
 *
 * POST   { triggers: [{ id, active }] }  → { id }
 * GET    ?id=0Af…                        → { done, success, status, … }
 * DELETE ?id=0Af…                        → asks Salesforce to cancel it
 */
export async function POST(request) {
  return withOrg(request, async ({ session, sf }) => {
    const { triggers } = await readBody(request)
    if (!Array.isArray(triggers) || !triggers.length || triggers.length > 100
      || triggers.some(t => !ID_PATTERN.test(t?.id || '') || typeof t.active !== 'boolean')) throw badRequest('Unknown triggers.')

    // Read the newest code right now, so changes made since the page was opened are kept.
    const items = await Promise.all(triggers.map(async ({ id, active }) => {
      const record = await (await sf(`/tooling/sobjects/ApexTrigger/${id}`)).json()
      if (record.NamespacePrefix || !record.Body || record.Body === '(hidden)') {
        throw new SalesforceError(`${record.Name || 'This trigger'} belongs to an installed package and cannot be changed.`, { status: 400, code: 'MANAGED' })
      }
      return { record, active }
    }))

    const options = {
      allowMissingFiles: false, checkOnly: false, ignoreWarnings: false, performRetrieve: false,
      purgeOnDelete: false, rollbackOnError: true, singlePackage: true,
      // No testLevel: Salesforce uses its own default. Production runs all local tests,
      // a sandbox or developer org runs none.
    }
    const form = new FormData()
    form.append('json', new Blob([JSON.stringify({ deployOptions: options })], { type: 'application/json' }))
    form.append('file', new Blob([await buildTriggerZip(items, session.apiVersion)], { type: 'application/zip' }), 'deploy.zip')

    const started = await (await sf('/metadata/deployRequest', { method: 'POST', body: form })).json()
    return Response.json({ id: started.id })
  }, { primaryOnly: true })
}

function deployId(request) {
  const id = new URL(request.url).searchParams.get('id') || ''
  if (!ID_PATTERN.test(id)) throw badRequest('Unknown deployment.')
  return id
}

export async function GET(request) {
  return withOrg(request, async ({ sf }) => {
    const { deployResult: r = {} } = await (await sf(`/metadata/deployRequest/${deployId(request)}?includeDetails=true`)).json()
    const list = value => (Array.isArray(value) ? value : value ? [value] : [])
    return Response.json({
      done:     !!r.done,
      success:  !!r.success,
      status:   r.status || 'Pending',
      error:    r.errorMessage || '',
      testsRun: r.numberTestsCompleted || 0,
      testsAll: r.numberTestsTotal || 0,
      problems: [
        ...list(r.details?.componentFailures).map(f => ({ name: f.fullName, problem: f.problem })),
        ...list(r.details?.runTestResult?.failures).map(f => ({ name: `Test ${f.name}.${f.methodName}`, problem: f.message })),
        ...list(r.details?.runTestResult?.codeCoverageWarnings).map(w => ({ name: w.name || 'Test coverage', problem: w.message })),
      ].slice(0, 20),
    })
  }, { primaryOnly: true })
}

export async function DELETE(request) {
  return withOrg(request, async ({ sf }) => {
    await sf(`/metadata/deployRequest/${deployId(request)}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ deployResult: { status: 'Canceling' } }),
    })
    return Response.json({ success: true })
  }, { primaryOnly: true })
}
