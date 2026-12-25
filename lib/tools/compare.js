import { count, inList, isFatal, pool, tableKeys, timestamp } from '../sf/util.js'
import { EXCEL_TYPE, toExcel } from '../files/excel.js'
import { dataType } from './metadata.js'

/** Field settings that are compared: name → text */
const fieldFacts = f => ({
  Type:      dataType(f),
  Label:     f.label,
  Length:    ['string', 'textarea', 'encryptedstring'].includes(f.type) ? String(f.length) : f.precision ? `${f.precision}, ${f.scale}` : '',
  Required:  f.nillable === false && f.type !== 'boolean' ? 'Yes' : 'No',
  Unique:    f.unique ? 'Yes' : 'No',
  'External ID': f.externalId ? 'Yes' : 'No',
  Formula:   f.calculatedFormula || '',
  'Help text': f.inlineHelpText || '',
})

/** What each org has for one object: kind → Map(name → { facts }) */
async function readObject({ client, keys, flows }, object, options) {
  const parts = { Object: new Map(), Field: new Map(), 'Picklist value': new Map() }
  let describe
  try { describe = await client.describe(object) }
  catch (err) { if (isFatal(err)) throw err; return { parts, problems: [], missing: true } }

  const problems = []
  parts.Object.set(object, { Label: describe.label })
  for (const f of describe.fields) {
    parts.Field.set(f.name, fieldFacts(f))
    if (options.picklists) for (const v of f.picklistValues || []) if (v.active) parts['Picklist value'].set(`${f.name}: ${v.value}`, { Label: v.label })
  }
  const step = async (kind, work) => {
    parts[kind] = new Map()
    try { await work(parts[kind]) } catch (err) { if (isFatal(err)) throw err; problems.push(kind); delete parts[kind] }
  }
  await step('Record type', async map => {
    for (const r of await client.query(`SELECT DeveloperName, Name, IsActive FROM RecordType WHERE SobjectType = '${object}'`)) map.set(r.DeveloperName, { Label: r.Name, Active: r.IsActive ? 'Yes' : 'No' })
  })
  if (options.automation) {
    await step('Validation rule', async map => {
      const list = await client.tooling(`SELECT Id, ValidationName, Active, ErrorMessage FROM ValidationRule WHERE EntityDefinition.QualifiedApiName = '${object}'`)
      await pool(list, 5, async r => {
        const { Metadata: m } = await client.record('ValidationRule', r.Id)
        map.set(r.ValidationName, { Active: r.Active ? 'Yes' : 'No', Formula: (m?.errorConditionFormula || '').replace(/\r\n/g, '\n').trim(), Message: r.ErrorMessage || '' })
      })
    })
    await step('Apex trigger', async map => {
      for (const r of await client.tooling(`SELECT Name, Status, Body FROM ApexTrigger WHERE TableEnumOrId IN ${inList(keys.get(object) || [object])}`)) {
        map.set(r.Name, { Active: r.Status === 'Active' ? 'Yes' : 'No', Code: String(r.Body || '').replace(/\r\n/g, '\n').trim() })
      }
    })
    await step('Record-triggered flow', async map => {
      for (const r of (await flows()).filter(f => f.TriggerObjectOrEvent?.QualifiedApiName === object)) {
        map.set(r.ApiName, { Label: r.Label, Active: r.ActiveVersionId ? 'Yes' : 'No', Trigger: [r.TriggerType, r.RecordTriggerType].filter(Boolean).join(' ') })
      }
    })
  }
  return { parts, problems, missing: false }
}

/** Compare two maps of facts. Only differences come back. */
export function differences(kind, a, b) {
  const rows = []
  const lower = map => new Map([...map].map(([name, facts]) => [name.toLowerCase(), { name, facts }]))
  const left = lower(a), right = lower(b)
  for (const key of [...new Set([...left.keys(), ...right.keys()])].sort()) {
    const x = left.get(key), y = right.get(key)
    if (!y)      rows.push({ kind, name: x.name, state: 'onlyA', what: '', a: 'Yes', b: '' })
    else if (!x) rows.push({ kind, name: y.name, state: 'onlyB', what: '', a: '', b: 'Yes' })
    else for (const what of Object.keys({ ...x.facts, ...y.facts })) {
      if ((x.facts[what] ?? '') !== (y.facts[what] ?? '')) rows.push({ kind, name: x.name, state: 'different', what, a: x.facts[what] ?? '', b: y.facts[what] ?? '' })
    }
  }
  return rows
}

/**
 * @param {{ objects: string[], second: OrgClient, picklists: boolean, automation: boolean }} options
 * @returns {Promise<{ rows, same: string[], problems: string[] }>}
 */
export async function compareOrgs(job, { objects, second, picklists, automation }) {
  const options = { picklists, automation }
  const [left, right] = await Promise.all([job.client, second].map(async client => {
    let loading // the flows of an org are read once, not once per object
    return {
      client,
      keys:  await tableKeys(client, objects).catch(err => { if (isFatal(err)) throw err; return new Map() }),
      flows: () => (loading ??= client.query('SELECT ApiName, Label, ActiveVersionId, TriggerType, RecordTriggerType, TriggerObjectOrEvent.QualifiedApiName FROM FlowDefinitionView')),
    }
  }))
  const rows = [], same = [], problems = []
  let done = 0

  await pool(objects, 3, async object => {
    const [a, b] = await Promise.all([readObject(left, object, options), readObject(right, object, options)])
    let found
    if (a.missing || b.missing) {
      found = a.missing && b.missing ? [] : [{ kind: 'Object', name: object, state: a.missing ? 'onlyB' : 'onlyA', what: '', a: a.missing ? '' : 'Yes', b: b.missing ? '' : 'Yes' }]
      if (a.missing && b.missing) problems.push(`${object}: not found in both orgs`)
    } else {
      found = Object.keys(a.parts).filter(kind => b.parts[kind]).flatMap(kind => differences(kind, a.parts[kind], b.parts[kind]))
      for (const kind of new Set([...a.problems, ...b.problems])) problems.push(`${object}: ${kind.toLowerCase()}s could not be read in both orgs`)
      if (!found.length) same.push(object)
    }
    rows.push(...found.map(r => ({ object, ...r })))
    done++
    job.progress((done / objects.length) * 100, `${done} of ${count(objects.length, 'object')}`)
    job.log(found.length ? 'info' : 'success', `${object}: ${found.length ? count(found.length, 'difference') : 'the same'}`)
  })
  rows.sort((x, y) => x.object.localeCompare(y.object) || x.kind.localeCompare(y.kind) || x.name.localeCompare(y.name))
  return { rows, same, problems }
}

export async function compareFile(rows, nameA, nameB) {
  const state = { onlyA: `Only in ${nameA}`, onlyB: `Only in ${nameB}`, different: 'Different' }
  return {
    name: `org_compare_${timestamp()}.xlsx`, type: EXCEL_TYPE,
    data: await toExcel([{
      name: 'Differences', title: `${nameA} compared with ${nameB}`, note: `${count(rows.length, 'difference')} · ${new Date().toLocaleString()}`,
      headers: ['Object', 'Type', 'Name', 'Result', 'What', nameA, nameB], rows: rows.map(r => [r.object, r.kind, r.name, state[r.state], r.what, r.a, r.b]),
    }]),
  }
}
