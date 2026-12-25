/**
 * Where is a field used?
 *
 * Two ways are combined:
 *   1. Salesforce's own list of dependencies (custom fields only, still beta at Salesforce)
 *   2. Reading layouts, rules, flows, code and templates, also for standard fields
 *
 * Neither is complete. So the export never says "not used", only "nothing found".
 */

import { chunk, customName, id15, inList, isFatal, pool } from '../sf/util.js'

export const NOTHING_FOUND = 'Nothing found in the places we checked'

export const CHECKED_PLACES = [
  'Formulas and dependent picklists on the same object', 'Page layouts', 'Record types (picklist values)', 'Validation rules', 'Workflow rules and field updates', 'Active flows and processes',
  'Apex triggers and classes', 'Visualforce pages and components', 'Buttons and links', 'Classic email templates',
  "Everything in Salesforce's own dependency list (custom fields only, beta)",
]
export const NOT_CHECKED_PLACES = [
  'Reports, dashboards and list views',
  'Standard fields that code uses through SOQL or a variable, for example acc.Industry in a class',
  'Integrations, Data Loader jobs and other apps',
  'Code of installed packages',
]

const DEPENDENCY_NAMES = {
  ApexClass: 'Apex Classes', ApexTrigger: 'Apex Triggers', ApexPage: 'Visualforce Pages', ApexComponent: 'Visualforce Components',
  Layout: 'Page Layouts', Flow: 'Flows', ValidationRule: 'Validation Rules', WorkflowFieldUpdate: 'Workflows', WorkflowRule: 'Workflows',
  FlexiPage: 'Lightning Pages', LightningComponentBundle: 'Lightning Components', AuraDefinitionBundle: 'Lightning Components',
  CustomField: 'Formulas and Other Fields', WebLink: 'Custom Buttons/Links', EmailTemplate: 'Email Templates', QuickActionDefinition: 'Quick Actions',
}

/** Names in a formula, without the texts in quotes. */
export function namesInFormula(formula) {
  return new Set(String(formula || '').replace(/"(?:[^"\\]|\\.)*"/g, ' ').match(/[A-Za-z]\w*/g) || [])
}

/** Fields of `object` that a flow touches. Works on the flow's Metadata. */
export function fieldsInFlow(metadata, object) {
  const found     = new Set()
  const variables = new Set() // names that hold a record of this object

  const visit = (node, work) => {
    if (Array.isArray(node)) node.forEach(n => visit(n, work))
    else if (node && typeof node === 'object') { work(node); Object.values(node).forEach(n => visit(n, work)) }
  }

  if (metadata.start?.object === object) { variables.add('$Record'); variables.add('$Record__Prior') }
  const oldProcess = (metadata.processMetadataValues || []).find(v => v.name === 'ObjectType')?.value?.stringValue
  if (oldProcess === object) variables.add('myVariable_current').add('myVariable_old')
  for (const v of metadata.variables || []) if (v.objectType === object) variables.add(v.name)
  for (const e of metadata.recordLookups || []) if (e.object === object) variables.add(e.name)
  for (const e of metadata.loops || []) {
    if (variables.has(e.collectionReference)) variables.add(e.name)
  }

  visit(metadata, node => {
    if (node.object !== object) return
    for (const key of ['filters', 'inputAssignments', 'outputAssignments']) for (const x of node[key] || []) if (x.field) found.add(x.field)
    for (const f of node.queriedFields || []) found.add(f)
    if (node.sortField) found.add(node.sortField)
  })

  const text = JSON.stringify(metadata)
  for (const m of text.matchAll(/([$\w]+)\.([A-Za-z]\w*)/g)) if (variables.has(m[1]) || m[1] === object) found.add(m[2])
  return found
}

/**
 * Reads the things that belong to the whole org only once, however many objects are exported.
 * Returns a function: (object, fields) → Map of field name → { place: Set of names }.
 */
export function createUsageReader(job, keysOf) {
  const { client } = job
  const once = load => { let answer; return () => (answer ??= load()) }
  const missing = new Set() // places that could not be read, for the notes

  const flows = once(async () => {
    const list = await client.tooling("SELECT Id, MasterLabel, ProcessType FROM Flow WHERE Status = 'Active'")
    job.log('info', `Reading ${list.length} active flows`)
    return (await pool(list, 6, async f => {
      try { return { name: f.MasterLabel, process: f.ProcessType === 'Workflow', metadata: (await client.record('Flow', f.Id)).Metadata || {} } }
      catch (err) { if (isFatal(err)) throw err; missing.add('Some flows'); return null }
    })).filter(Boolean)
  })
  const source = (type, column) => once(async () =>
    (await client.tooling(`SELECT Name, ${column} FROM ${type} WHERE NamespacePrefix = null`)).map(r => ({ name: r.Name, text: r[column] || '' })))
  const classes    = source('ApexClass', 'Body')
  const pages      = source('ApexPage', 'Markup')
  const components = source('ApexComponent', 'Markup')
  const templates  = once(async () => (await client.query('SELECT Name, Subject, HtmlValue, Body FROM EmailTemplate'))
    .map(r => ({ name: r.Name, text: `${r.Subject || ''} ${r.HtmlValue || ''} ${r.Body || ''}` })))

  async function readObject(object, fields) {
    const usage = new Map(fields.map(f => [f.name.toLowerCase(), {}]))
    const add = (field, place, name) => {
      const entry = usage.get(String(field || '').replace(/^.*\./, '').toLowerCase())
      if (entry) (entry[place] ??= new Set()).add(name)
    }
    const addFromText = (items, place) => {
      const re = new RegExp(`\\b${object}\\.([A-Za-z]\\w*)`, 'gi')
      for (const { name, text } of items) for (const m of text.matchAll(re)) add(m[1], place, name)
    }
    const tables = inList(keysOf(object))
    const step = async (place, work) => {
      try { await work() }
      catch (err) {
        if (isFatal(err)) throw err
        missing.add(place)
        job.log('warn', `${object}: ${place} could not be checked (${err.message})`)
      }
    }
    const withMetadata = async (type, query, work) => {
      const list = await client.tooling(query)
      await pool(list, 5, async r => work(r, (await client.record(type, r.Id)).Metadata || {}))
    }

    // Formulas and dependent picklists of the object itself are already in the field list
    for (const f of fields) {
      for (const n of namesInFormula(f.calculatedFormula)) if (n !== f.name) add(n, 'Formulas and Other Fields', f.name)
      if (f.controllerName) add(f.controllerName, 'Formulas and Other Fields', f.name)
    }

    await step('Page Layouts', () => withMetadata('Layout', `SELECT Id, Name FROM Layout WHERE TableEnumOrId IN ${tables}`, (r, m) => {
      for (const s of m.layoutSections || []) for (const c of s.layoutColumns || []) for (const i of c.layoutItems || []) if (i.field) add(i.field, 'Page Layouts', r.Name)
    }))
    await step('Record Types', () => withMetadata('RecordType', `SELECT Id, Name FROM RecordType WHERE SobjectType = '${object}'`, (r, m) => {
      for (const p of m.picklistValues || []) add(p.picklist, 'Record Types', r.Name)
    }))
    await step('Validation Rules', () => withMetadata('ValidationRule', `SELECT Id, ValidationName FROM ValidationRule WHERE EntityDefinition.QualifiedApiName = '${object}'`, (r, m) => {
      add(m.errorDisplayField, 'Validation Rules', r.ValidationName)
      for (const n of namesInFormula(m.errorConditionFormula)) add(n, 'Validation Rules', r.ValidationName)
    }))
    await step('Workflows', () => withMetadata('WorkflowRule', `SELECT Id, Name FROM WorkflowRule WHERE TableEnumOrId IN ${tables}`, (r, m) => {
      for (const c of m.criteriaItems || []) add(c.field, 'Workflows', r.Name)
      for (const n of namesInFormula(m.formula)) add(n, 'Workflows', r.Name)
    }))
    await step('Flows', async () => {
      for (const f of await flows()) for (const n of fieldsInFlow(f.metadata, object)) add(n, f.process ? 'Process Builder' : 'Flows', f.name)
    })
    await step('Apex Triggers', async () => {
      for (const t of await client.tooling(`SELECT Name, Body FROM ApexTrigger WHERE TableEnumOrId IN ${tables}`)) {
        for (const m of String(t.Body || '').matchAll(/\.\s*([A-Za-z]\w*)/g)) add(m[1], 'Apex Triggers', t.Name)
      }
    })
    await step('Apex Classes',           async () => addFromText(await classes(), 'Apex Classes'))
    await step('Visualforce Pages',      async () => addFromText(await pages(), 'Visualforce Pages'))
    await step('Visualforce Components', async () => addFromText(await components(), 'Visualforce Components'))
    await step('Email Templates',        async () => addFromText(await templates(), 'Email Templates'))
    await step('Custom Buttons/Links', async () => addFromText(
      (await client.tooling(`SELECT Name, Url FROM WebLink WHERE EntityDefinition.QualifiedApiName = '${object}'`)).map(r => ({ name: r.Name, text: r.Url || '' })),
      'Custom Buttons/Links'))

    // Salesforce's own list. At most 2,000 lines per question and no second page,
    // so a question that is full is asked again in smaller parts.
    await step('Salesforce dependency list', async () => {
      const custom = await client.tooling(`SELECT Id, DeveloperName, NamespacePrefix FROM CustomField WHERE TableEnumOrId IN ${tables}`)
      const names  = new Map(custom.map(r => [id15(r.Id), customName(r)]))
      const ask = async ids => {
        const list = await client.tooling(
          `SELECT MetadataComponentName, MetadataComponentType, RefMetadataComponentId FROM MetadataComponentDependency WHERE RefMetadataComponentId IN ${inList(ids)}`)
        if (list.length >= 2000 && ids.length > 1) {
          const half = Math.ceil(ids.length / 2)
          await ask(ids.slice(0, half)); await ask(ids.slice(half))
          return
        }
        for (const r of list) add(names.get(id15(r.RefMetadataComponentId)), DEPENDENCY_NAMES[r.MetadataComponentType] || r.MetadataComponentType, r.MetadataComponentName)
      }
      for (const ids of chunk(custom.map(r => r.Id), 50)) await ask(ids)
    })

    return usage
  }

  return { readObject, missing }
}

/** The text for one cell: place, then the names below it. */
export function usageText(entry) {
  const places = Object.entries(entry || {}).sort(([a], [b]) => a.localeCompare(b))
  if (!places.length) return NOTHING_FOUND
  return places.map(([place, names]) => `${place}\n${[...names].sort().map(n => `- ${n}`).join('\n')}`).join('\n\n')
}
