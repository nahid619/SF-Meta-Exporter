import { count, customName, inList, isFatal, pool, tableKeys, timestamp } from '../sf/util.js'
import { EXCEL_TYPE, toExcel } from '../files/excel.js'
import { toCsv } from '../files/csv.js'
import { ZipMaker } from '../files/zip.js'

const HEADERS = ['Object', 'Field Label', 'Field API', 'Picklist Value Label', 'Picklist Value API', 'Status', 'IsGlobal?']

/** Value lists that several fields share. Read once, and only when a field uses one. */
function globalValueSets(client) {
  let loading
  return async name => {
    loading ??= (async () => {
      const sets = new Map()
      const list = await client.tooling('SELECT Id, MasterLabel FROM GlobalValueSet')
      await pool(list, 5, async ({ Id }) => {
        const r = await client.record('GlobalValueSet', Id)
        sets.set(r.FullName, r.Metadata?.customValue || [])
      })
      return sets
    })()
    return (await loading).get(name)
  }
}

const toValue = v => ({ label: v.label || v.valueName, value: v.valueName ?? v.fullName ?? '', active: v.isActive !== false })

/**
 * The normal field description leaves out inactive values.
 * For custom fields the complete list is in the field's Metadata.
 */
async function customFieldValues(client, keys, globalSet) {
  const list = await client.tooling(`SELECT Id, DeveloperName, NamespacePrefix FROM CustomField WHERE TableEnumOrId IN ${inList(keys)}`)
  return new Map(list.map(r => [customName(r), async () => {
    const { Metadata } = await client.record('CustomField', r.Id)
    const set = Metadata?.valueSet
    if (!set) return null
    if (set.valueSetName) {
      const values = await globalSet(set.valueSetName).catch(err => { if (isFatal(err)) throw err })
      return { isGlobal: true, values: values?.map(toValue) }
    }
    return { isGlobal: false, values: set.valueSetDefinition?.value?.map(toValue) }
  }]))
}

/** @param {{ objects: string[], layout: 'single'|'tabs'|'files', csv: boolean }} options */
export async function exportPicklists(job, { objects, layout, csv }) {
  const { client } = job
  const globalSet = globalValueSets(client)
  const keys   = await tableKeys(client, objects).catch(err => { if (isFatal(err)) throw err; return new Map() })
  const tables = []
  const stats  = { objects: 0, failed: 0, empty: 0, fields: 0, global: 0, active: 0, inactive: 0 }

  for (const [i, object] of objects.entries()) {
    job.progress((i / objects.length) * 90, `${object} (${i + 1} of ${objects.length})`)
    try {
      const { fields } = await client.describe(object)
      const picklists  = fields.filter(f => f.type === 'picklist' || f.type === 'multipicklist')
      stats.objects++
      if (!picklists.length) { stats.empty++; job.log('info', `${object}: no picklist fields`); continue }

      let details = new Map()
      if (picklists.some(f => f.name.endsWith('__c'))) {
        try { details = await customFieldValues(client, keys.get(object) || [object], globalSet) }
        catch (err) {
          if (isFatal(err)) throw err
          job.log('warn', `${object}: inactive values are missing, because the field details could not be read (${err.message})`)
        }
      }

      const perField = await pool(picklists, 5, async f => {
        let extra
        try { extra = await details.get(f.name)?.() }
        catch (err) {
          if (isFatal(err)) throw err
          job.log('warn', `${object}.${f.name}: only the active values could be read (${err.message})`)
        }
        const values = extra?.values || (f.picklistValues || []).map(v => ({ label: v.label, value: v.value, active: v.active !== false }))
        return { f, values, isGlobal: !!extra?.isGlobal }
      })

      const rows = []
      for (const { f, values, isGlobal } of perField) {
        stats.fields++
        if (isGlobal) stats.global++
        if (!values.length) rows.push([object, f.label, f.name, '(no values)', '', '', isGlobal ? 'Yes' : ''])
        for (const v of values) {
          stats[v.active ? 'active' : 'inactive']++
          rows.push([object, f.label, f.name, v.label, v.value, v.active ? 'Active' : 'Inactive', isGlobal ? 'Yes' : ''])
        }
      }
      tables.push({ object, rows, fields: picklists.length })
      job.log('success', `${object}: ${count(picklists.length, 'field')}, ${count(rows.length, 'value')}`)
    } catch (err) {
      if (isFatal(err)) throw err
      stats.failed++
      job.log('error', `${object}: ${err.message}`)
    }
  }

  if (!tables.length) {
    return { tone: stats.failed ? 'bad' : 'warn', title: stats.failed ? 'Nothing was exported' : 'These objects have no picklist fields', numbers: [], notes: [] }
  }

  job.progress(93, 'Making the file')
  const name    = `picklist_export_${timestamp()}`
  const note    = `${count(stats.fields, 'field')} · ${count(stats.active + stats.inactive, 'value')} · ${new Date().toLocaleString()}`
  const sheet   = t => ({ name: t.object, title: `Picklists of ${t.object}`, note: `${count(t.fields, 'field')} · ${count(t.rows.length, 'value')}`, headers: HEADERS, rows: t.rows })
  const summary = [
    ['Picklist export', job.org], ['Date', new Date().toLocaleString()],
    ['Objects', stats.objects], ['Objects without picklists', stats.empty], ['Objects that failed', stats.failed],
    ['Fields', stats.fields], ['Fields with a global value set', stats.global],
    ['Active values', stats.active], ['Inactive values', stats.inactive],
    ['Good to know', 'For standard fields Salesforce gives only the active values.'],
  ]

  if (layout === 'files') {
    const zip = new ZipMaker(name, { onPart: job.file })
    for (const t of tables) {
      await zip.add(`${t.object}_picklists.${csv ? 'csv' : 'xlsx'}`, csv ? toCsv(HEADERS, t.rows, { excel: true }) : await toExcel([sheet(t)]))
    }
    await zip.finish()
  } else if (csv) {
    job.file({ name: `${name}.csv`, data: toCsv(HEADERS, tables.flatMap(t => t.rows), { excel: true }), type: 'text/csv' })
  } else {
    const sheets = layout === 'tabs' ? tables.map(sheet) : [{ name: 'Picklist Data', title: 'Salesforce picklists', note, headers: HEADERS, rows: tables.flatMap(t => t.rows) }]
    job.file({ name: `${name}.xlsx`, data: await toExcel(sheets, { summary }), type: EXCEL_TYPE })
  }

  return {
    tone:    stats.failed ? 'warn' : 'good',
    title:   stats.failed ? `Finished, but ${count(stats.failed, 'object')} failed` : 'Your picklists are ready',
    numbers: [['Objects', stats.objects - stats.empty], ['Fields', stats.fields], ['Active values', stats.active], ['Inactive values', stats.inactive]],
    notes:   ['For standard fields Salesforce gives only the active values.'],
  }
}
