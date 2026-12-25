import { chunk, count, inList, isFatal, pool, tableKeys, timestamp, yes } from '../sf/util.js'
import { EXCEL_TYPE, toExcel } from '../files/excel.js'
import { toCsv } from '../files/csv.js'
import { ZipMaker } from '../files/zip.js'
import { CHECKED_PLACES, NOT_CHECKED_PLACES, createUsageReader, usageText } from './fieldUsage.js'

const BASE_HEADERS = [
  'Object Name', 'Field Label', 'API Name', 'Data Type', 'Length', 'Field Type', 'Required', 'Picklist Values', 'Formula',
  'External ID', 'Track History', 'Description', 'Help Text', 'Attributes', 'Field Usage',
]
const EXTRA_HEADERS = ['Indexed', 'Data Sensitivity', 'Compliance', 'Data Owner', 'Usage Status']

const TYPE_NAMES = {
  string: 'Text', boolean: 'Checkbox', int: 'Number', double: 'Number', long: 'Number', currency: 'Currency', percent: 'Percent',
  date: 'Date', datetime: 'Date/Time', time: 'Time', id: 'ID', picklist: 'Picklist', multipicklist: 'Multi-Select Picklist',
  email: 'Email', phone: 'Phone', url: 'URL', address: 'Address', location: 'Geolocation', encryptedstring: 'Text (Encrypted)',
  base64: 'File', combobox: 'Combobox', anyType: 'Any Type', complexvalue: 'Complex Value', datacategorygroupreference: 'Data Category',
}

export function dataType(f) {
  let name = TYPE_NAMES[f.type] || f.type
  if (f.type === 'reference') name = `${f.relationshipOrder != null ? 'Master-Detail' : 'Lookup'}(${(f.referenceTo || []).slice(0, 5).join(', ')}${f.referenceTo?.length > 5 ? ', …' : ''})`
  if (f.type === 'textarea')  name = f.extraTypeInfo === 'richtextarea' ? 'Rich Text Area' : f.length > 255 ? 'Long Text Area' : 'Text Area'
  if (f.autoNumber)           name = 'Auto Number'
  return f.calculated ? (f.calculatedFormula ? `Formula (${name})` : `Roll-Up or Calculated (${name})`) : name
}

function lengthText(f) {
  if (['string', 'textarea', 'encryptedstring', 'email', 'phone', 'url'].includes(f.type)) return f.length ? String(f.length) : ''
  if (f.type === 'int') return f.digits ? String(f.digits) : ''
  if (['double', 'currency', 'percent'].includes(f.type)) return f.precision != null ? `${f.precision}, ${f.scale}` : ''
  return ''
}

const attributes = f => [
  f.unique && 'Unique', f.caseSensitive && 'Case Sensitive', f.autoNumber && 'Auto Number', f.calculated && 'Formula', f.encrypted && 'Encrypted',
  f.externalId && 'External ID', f.idLookup && 'ID Lookup', f.nameField && 'Name Field', f.dependentPicklist && 'Dependent Picklist',
  f.filterable === false && 'Not Filterable', f.sortable === false && 'Not Sortable', f.groupable === false && 'Not Groupable',
].filter(Boolean).join(', ')

export const isRequired = f => !!f.createable && !f.nillable && !f.defaultedOnCreate && f.type !== 'boolean'

/** Description, history and data classification of all fields of one object. */
async function fieldDefinitions(client, object, columns) {
  const list = await client.tooling(`SELECT QualifiedApiName, ${columns.join(', ')} FROM FieldDefinition WHERE EntityDefinition.QualifiedApiName = '${object}'`)
  return new Map(list.map(r => [r.QualifiedApiName, r]))
}

async function ownerNames(client, ids) {
  const names = new Map()
  for (const [prefix, table] of [['005', 'User'], ['00G', 'Group']]) {
    for (const part of chunk([...ids].filter(id => id.startsWith(prefix)), 200)) {
      for (const r of await client.query(`SELECT Id, Name FROM ${table} WHERE Id IN ${inList(part)}`)) names.set(r.Id, r.Name)
    }
  }
  return names
}

/** Record types, page layouts and Lightning pages of the chosen objects. */
async function pageSetup(job, objects, keys) {
  const { client } = job
  const recordTypes = [], layouts = [], layoutFields = [], lightning = []
  const step = async (what, work) => {
    try { await work() } catch (err) { if (isFatal(err)) throw err; job.log('warn', `${what} could not be read (${err.message})`) }
  }

  for (const [i, object] of objects.entries()) {
    job.progress(80 + (i / objects.length) * 12, `Page setup of ${object}`)
    const tables = inList(keys.get(object) || [object])

    await step(`${object}: record types`, async () => {
      const list = await client.query(`SELECT Id, Name, DeveloperName, IsActive, Description FROM RecordType WHERE SobjectType = '${object}' ORDER BY Name`)
      for (const r of list) recordTypes.push([object, r.Name, r.DeveloperName, r.IsActive ? 'Active' : 'Inactive', r.Description || ''])
    })
    await step(`${object}: page layouts`, async () => {
      const list = await client.tooling(`SELECT Id, Name FROM Layout WHERE TableEnumOrId IN ${tables} ORDER BY Name`)
      const all  = await pool(list, 5, async r => ({ name: r.Name, m: (await client.record('Layout', r.Id)).Metadata || {} }))
      for (const { name, m } of all) {
        let fields = 0
        for (const s of m.layoutSections || []) for (const c of s.layoutColumns || []) for (const f of c.layoutItems || []) {
          if (!f.field) continue
          fields++
          layoutFields.push([object, name, s.label || '', f.field, { Required: 'Required', Readonly: 'Read only', Edit: 'Can edit' }[f.behavior] || f.behavior || ''])
        }
        layouts.push([object, name, (m.layoutSections || []).length, fields, (m.relatedLists || []).length])
      }
    })
    await step(`${object}: Lightning pages`, async () => {
      const list = await client.tooling(`SELECT MasterLabel, DeveloperName, NamespacePrefix, Type, Description, LastModifiedDate FROM FlexiPage WHERE EntityDefinitionId IN ${tables} ORDER BY MasterLabel`)
      for (const r of list) lightning.push([object, r.MasterLabel, r.DeveloperName, r.Type || '', r.Description || '', r.LastModifiedDate || ''])
    })
  }
  return [
    { name: 'Record Types',    headers: ['Object', 'Name', 'API Name', 'Status', 'Description'], rows: recordTypes },
    { name: 'Page Layouts',    headers: ['Object', 'Layout', 'Sections', 'Fields', 'Related Lists'], rows: layouts },
    { name: 'Layout Fields',   headers: ['Object', 'Layout', 'Section', 'Field', 'On the Page'], rows: layoutFields },
    { name: 'Lightning Pages', headers: ['Object', 'Name', 'API Name', 'Type', 'Description', 'Last Changed'], rows: lightning },
  ]
}

/**
 * @param {{ objects: string[], layout: 'tabs'|'files', csv: boolean,
 *   descriptions: boolean, classification: boolean, usage: boolean, pages: boolean }} options
 */
export async function exportMetadata(job, { objects, layout, csv, descriptions, classification, usage, pages }) {
  const { client } = job
  const list    = [...objects].sort()
  const keys    = await tableKeys(client, list).catch(err => { if (isFatal(err)) throw err; return new Map() })
  const reader  = usage ? createUsageReader(job, o => keys.get(o) || [o]) : null
  const all     = classification ? [...BASE_HEADERS, ...EXTRA_HEADERS] : BASE_HEADERS
  // A column that was not asked for is left out. Empty, it would look like "no".
  const wanted  = all.map(h => (['Track History', 'Description'].includes(h) ? descriptions : h === 'Field Usage' ? usage : true))
  const headers = all.filter((_, c) => wanted[c])
  const columns = [...(descriptions ? ['Description', 'IsFieldHistoryTracked'] : []), ...(classification ? ['IsIndexed', 'SecurityClassification', 'ComplianceGroup', 'BusinessStatus', 'BusinessOwnerId'] : [])]
  const tables  = []
  const owners  = new Set()
  let failed = 0, fields = 0, noDetails = 0
  const share = pages ? 78 : 92

  for (const [i, object] of list.entries()) {
    job.progress((i / list.length) * share, `${object} (${i + 1} of ${list.length})`)
    try {
      const describe = await client.describe(object)
      let definitions = new Map(), refused = false
      if (columns.length) {
        try { definitions = await fieldDefinitions(client, object, columns) }
        catch (err) {
          if (isFatal(err)) throw err
          noDetails++
          refused = true
          job.log('warn', `${object}: descriptions and extra columns are missing, because Salesforce refused them (${err.message})`)
        }
      }
      const used = reader ? await reader.readObject(object, describe.fields) : null

      const rows = describe.fields.map(f => {
        const d = definitions.get(f.name) || {}
        if (d.BusinessOwnerId) owners.add(d.BusinessOwnerId)
        const row = [
          object, f.label, f.name, dataType(f), lengthText(f), f.soapType || '', yes(isRequired(f)),
          (f.picklistValues || []).filter(v => v.active).map(v => v.label).join(', '), f.calculatedFormula || '',
          yes(f.externalId), refused ? 'Unknown' : yes(d.IsFieldHistoryTracked), d.Description || '', f.inlineHelpText || '', attributes(f),
          used ? usageText(used.get(f.name.toLowerCase())) : '',
        ]
        const full = classification ? [...row, refused ? 'Unknown' : yes(d.IsIndexed), d.SecurityClassification || '', String(d.ComplianceGroup || '').replace(/;/g, ', '), d.BusinessOwnerId || '', d.BusinessStatus || ''] : row
        return full.filter((_, c) => wanted[c])
      })
      fields += rows.length
      tables.push({ object, label: describe.label, rows })
      job.log('success', `${object}: ${count(rows.length, 'field')}`)
    } catch (err) {
      if (isFatal(err)) throw err
      failed++
      job.log('error', `${object}: ${err.message}`)
    }
  }
  if (!tables.length) return { tone: 'bad', title: 'Nothing was exported', numbers: [], notes: [] }

  if (owners.size) {
    const names = await ownerNames(client, owners).catch(err => { if (isFatal(err)) throw err; return new Map() })
    const at    = headers.indexOf('Data Owner')
    for (const t of tables) for (const row of t.rows) row[at] = names.get(row[at]) || row[at]
  }

  const extra = pages ? await pageSetup(job, tables.map(t => t.object), keys) : []
  if (usage) extra.push({
    name: 'About Field Usage', headers: ['Checked?', 'Place'],
    rows: [
      ...CHECKED_PLACES.map(p => ['Checked', p]), ...NOT_CHECKED_PLACES.map(p => ['NOT checked', p]),
      ...[...reader.missing].map(p => ['Could not be read this time', p]),
    ],
  })

  job.progress(94, 'Making the file')
  const name  = `metadata_export_${timestamp()}`
  const sheet = t => ({ name: t.object, title: `Fields of ${t.label || t.object} (${t.object})`, note: `${count(t.rows.length, 'field')} · ${new Date().toLocaleString()}`, headers, rows: t.rows })
  const summary = [
    ['Metadata export', job.org], ['Date', new Date().toLocaleString()], ['Objects', tables.length], ['Objects that failed', failed], ['Fields', fields],
    ['Descriptions and history', descriptions ? 'Yes' : 'No'], ['Sensitivity, owner and index', classification ? 'Yes' : 'No'],
    ['Field usage', usage ? 'Yes. Read the sheet "About Field Usage" before you delete a field.' : 'No'], ['Page setup', pages ? 'Yes' : 'No'],
  ]

  if (layout === 'files' || csv) {
    const zip = new ZipMaker(name, { onPart: job.file })
    for (const t of tables) await zip.add(`${t.object}_metadata.${csv ? 'csv' : 'xlsx'}`, csv ? toCsv(headers, t.rows, { excel: true }) : await toExcel([sheet(t)]))
    for (const s of extra)  await zip.add(`${s.name}.${csv ? 'csv' : 'xlsx'}`, csv ? toCsv(s.headers, s.rows, { excel: true }) : await toExcel([s]))
    await zip.finish()
  } else {
    job.file({ name: `${name}.xlsx`, data: await toExcel([...tables.map(sheet), ...extra], { summary }), type: EXCEL_TYPE })
  }

  return {
    tone:    failed || noDetails ? 'warn' : 'good',
    title:   failed ? `Finished, but ${count(failed, 'object')} failed` : 'Your field list is ready',
    numbers: [['Objects', tables.length], ['Fields', fields], ...extra.filter(s => s.name !== 'About Field Usage').map(s => [s.name, s.rows.length])],
    notes: [
      usage && `"Nothing found" does not mean a field is unused. Reports, list views and integrations are not checked.`,
      noDetails > 0 && `Descriptions could not be read for ${count(noDetails, 'object')}.`,
    ].filter(Boolean),
  }
}
