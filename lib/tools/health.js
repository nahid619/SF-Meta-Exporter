import { count, isFatal, tableNames, timestamp } from '../sf/util.js'
import { EXCEL_TYPE, toExcel } from '../files/excel.js'

export const OLD_API = 50 // more than five years old

/** One check gives: { id, title, tone: 'good'|'warn'|'bad'|'info', text, headers?, rows? } */
const CHECKS = [
  ['Old API versions', async client => {
    const kinds = [
      ['Apex class', () => client.tooling('SELECT Name, ApiVersion FROM ApexClass WHERE NamespacePrefix = null')],
      ['Apex trigger', () => client.tooling('SELECT Name, ApiVersion FROM ApexTrigger WHERE NamespacePrefix = null')],
      ['Flow', async () => (await client.tooling("SELECT MasterLabel, ApiVersion FROM Flow WHERE Status = 'Active'")).map(r => ({ Name: r.MasterLabel, ApiVersion: r.ApiVersion }))],
      ['Visualforce page', () => client.tooling('SELECT Name, ApiVersion FROM ApexPage WHERE NamespacePrefix = null')],
      ['Lightning web component', async () => (await client.tooling('SELECT DeveloperName, ApiVersion FROM LightningComponentBundle WHERE NamespacePrefix = null')).map(r => ({ Name: r.DeveloperName, ApiVersion: r.ApiVersion }))],
      ['Aura component', async () => (await client.tooling('SELECT DeveloperName, ApiVersion FROM AuraDefinitionBundle WHERE NamespacePrefix = null')).map(r => ({ Name: r.DeveloperName, ApiVersion: r.ApiVersion }))],
    ]
    const rows = [], skipped = []
    let all = 0
    for (const [kind, load] of kinds) {
      try {
        const list = await load()
        all += list.length
        for (const r of list) if (r.ApiVersion && r.ApiVersion < OLD_API) rows.push([kind, r.Name, r.ApiVersion])
      } catch (err) { if (isFatal(err)) throw err; skipped.push(kind) }
    }
    rows.sort((a, b) => a[2] - b[2])
    const oldest = rows[0]?.[2]
    return {
      tone: skipped.length === kinds.length ? 'info' : !rows.length ? 'good' : oldest <= 40 ? 'bad' : 'warn',
      text: skipped.length === kinds.length ? 'Your user may not read this.' : (rows.length ? `${rows.length} of ${count(all, 'item')} use a version below ${OLD_API}. Raise the version and test again, the oldest first.` : `All ${count(all, 'item')} use version ${OLD_API} or newer.`)
        + (skipped.length && skipped.length < kinds.length ? ` Not checked: ${skipped.join(', ')}.` : ''),
      headers: ['Type', 'Name', 'API Version'], rows,
    }
  }],
  ['Test coverage', async client => {
    const [org] = await client.tooling('SELECT PercentCovered FROM ApexOrgWideCoverage')
    const list = await client.tooling('SELECT ApexClassOrTrigger.Name, NumLinesCovered, NumLinesUncovered FROM ApexCodeCoverageAggregate')
    const rows = list.filter(r => r.NumLinesCovered + r.NumLinesUncovered > 0).map(r => [r.ApexClassOrTrigger?.Name || '', Math.round((r.NumLinesCovered / (r.NumLinesCovered + r.NumLinesUncovered)) * 100), r.NumLinesUncovered])
      .filter(r => r[1] < 75).sort((a, b) => a[1] - b[1])
    if (!list.length) return { tone: 'info', text: 'There are no test results yet. Run all tests in Setup, then check again.' }
    const percent = org?.PercentCovered ?? 0
    return {
      tone: percent < 75 ? 'bad' : rows.length ? 'warn' : 'good',
      text: `The org has ${percent}% coverage from its last tests. Salesforce needs 75% to deploy to production.${rows.length ? ` ${count(rows.length, 'class or trigger is', 'classes and triggers are')} below that.` : ''}`,
      headers: ['Class or Trigger', 'Coverage %', 'Lines Not Covered'], rows,
    }
  }],
  ['Several triggers on one object', async client => {
    const list = await client.tooling("SELECT Name, TableEnumOrId FROM ApexTrigger WHERE Status = 'Active' AND NamespacePrefix = null")
    const toName = await tableNames(client, list.map(r => r.TableEnumOrId))
    const byObject = new Map()
    for (const r of list) { const o = toName(r.TableEnumOrId); byObject.set(o, [...(byObject.get(o) || []), r]) }
    const rows = [...byObject].filter(([, t]) => t.length > 1).map(([o, t]) => [o, t.length, t.map(x => x.Name).join(', ')]).sort((a, b) => b[1] - a[1])
    return {
      tone: rows.length ? 'warn' : 'good',
      text: rows.length ? `${count(rows.length, 'object has', 'objects have')} more than one active trigger. Salesforce does not promise in which order they run.` : 'No object has more than one active trigger.',
      headers: ['Object', 'Triggers', 'Names'], rows,
    }
  }],
  ['Old automation', async client => {
    const rules = await client.tooling('SELECT Name FROM WorkflowRule WHERE NamespacePrefix = null')
    const old   = (await client.query("SELECT Label, ActiveVersionId FROM FlowDefinitionView WHERE ProcessType = 'Workflow' AND NamespacePrefix = null")).filter(r => r.ActiveVersionId)
    const rows  = [...rules.map(r => ['Workflow rule', r.Name]), ...old.map(r => ['Active process (Process Builder)', r.Label])]
    return {
      tone: rows.length ? 'warn' : 'good',
      text: rows.length ? `${count(rules.length, 'workflow rule')} and ${count(old.length, 'active process', 'active processes')}. They still run, but Salesforce ended support in December 2025. Plan to move them to flows.` : 'No workflow rules or active processes.',
      headers: ['Type', 'Name'], rows,
    }
  }],
  ['Storage and API use', async client => {
    const limits = await client.limits()
    const names  = { DataStorageMB: 'Data storage (MB)', FileStorageMB: 'File storage (MB)', DailyApiRequests: 'API requests in 24 hours', DailyAsyncApexExecutions: 'Async Apex in 24 hours', DailyWorkflowEmails: 'Workflow emails today', SingleEmail: 'Single emails today' }
    const rows = Object.entries(names).filter(([k]) => limits[k]?.Max > 0).map(([k, label]) => {
      const used = limits[k].Max - limits[k].Remaining
      return [label, used, limits[k].Max, Math.round((used / limits[k].Max) * 100)]
    }).sort((a, b) => b[3] - a[3])
    const top = rows[0]
    return {
      tone: !top ? 'info' : top[3] >= 95 ? 'bad' : top[3] >= 80 ? 'warn' : 'good',
      text: !top ? 'Salesforce did not give the limits.' : top[3] >= 80 ? `${top[0]} is ${top[3]}% full.` : `Nothing is close to its limit. The highest is ${top[0]} with ${top[3]}%.`,
      headers: ['Limit', 'Used', 'Allowed', 'Used %'], rows,
    }
  }],
]

/** Runs all checks. A check that your user may not run does not stop the others. */
export async function checkHealth(job) {
  const results = []
  for (const [i, [title, check]] of CHECKS.entries()) {
    job.progress((i / CHECKS.length) * 100, `Checking: ${title.toLowerCase()}`)
    try { results.push({ title, ...await check(job.client) }) }
    catch (err) {
      if (isFatal(err)) throw err
      results.push({ title, tone: 'info', text: `This could not be checked: ${err.message}` })
      job.log('warn', `${title}: ${err.message}`)
    }
    job.show({ checks: [...results] })
  }
  return results
}

/** Asks Salesforce to compile the Apex it marked as invalid. Needs API 68 and Author Apex. */
export async function checkBrokenApex(job) {
  job.progress(10, 'Salesforce is compiling the invalid Apex')
  const answer = await job.client.compile()
  const broken = (answer.results || []).filter(r => r.success === false)
  const rows   = broken.flatMap(r => (r.problems?.length ? r.problems : [{}])
    .map(p => [r.namespace ? `${r.namespace}__${r.name}` : r.name || '', p.line ?? '', p.message || 'No details from Salesforce']))
  const fine   = answer.status === 'OK' && !rows.length
  return {
    title: 'Broken Apex',
    tone:  fine ? 'good' : 'bad',
    text:  fine ? 'All Apex classes and triggers compile.' : `${count(broken.length, 'class or trigger does', 'classes and triggers do')} not compile.`,
    headers: ['Name', 'Line', 'Problem'], rows,
  }
}

export async function healthFile(results, org) {
  return {
    name: `org_health_${timestamp()}.xlsx`, type: EXCEL_TYPE,
    data: await toExcel([
      { name: 'Overview', title: `Health check of ${org}`, note: new Date().toLocaleString(), headers: ['Check', 'Result', 'Details'], rows: results.map(r => [r.title, { good: 'Good', warn: 'Look at this', bad: 'Needs work', info: 'Not known' }[r.tone], r.text]) },
      ...results.filter(r => r.rows?.length).map(r => ({ name: r.title, headers: r.headers, rows: r.rows })),
    ]),
  }
}
