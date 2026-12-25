import { count, isFatal, pool, tableNames, timestamp } from '../sf/util.js'
import { EXCEL_TYPE, toExcel } from '../files/excel.js'

const SAVE = { Create: 'created', Update: 'updated', CreateAndUpdate: 'created or updated', Delete: 'deleted' }
const FLOW_TRIGGER = { RecordBeforeSave: 'Before save', RecordAfterSave: 'After save', RecordBeforeDelete: 'Before delete', Scheduled: 'On a schedule', PlatformEvent: 'On a platform event' }

const EVENTS = [
  ['UsageBeforeInsert', 'before insert'], ['UsageAfterInsert', 'after insert'], ['UsageBeforeUpdate', 'before update'], ['UsageAfterUpdate', 'after update'],
  ['UsageBeforeDelete', 'before delete'], ['UsageAfterDelete', 'after delete'], ['UsageAfterUndelete', 'after undelete'],
]

/** Each source gives lines: { object, step, type, name, active, when }. step = the place in Salesforce's order when a record is saved. */
const SOURCES = [
  ['Flows', async client => {
    const list = await client.query(
      'SELECT ApiName, Label, ActiveVersionId, LatestVersionId, ProcessType, TriggerType, RecordTriggerType, TriggerOrder, TriggerObjectOrEvent.QualifiedApiName FROM FlowDefinitionView')
    const old = list.filter(f => f.ProcessType === 'Workflow' && !f.TriggerObjectOrEvent)
    const objectOf = new Map()
    await pool(old, 5, async f => {
      try {
        const { Metadata } = await client.record('Flow', f.ActiveVersionId || f.LatestVersionId)
        objectOf.set(f.ApiName, Metadata?.processMetadataValues?.find(v => v.name === 'ObjectType')?.value?.stringValue)
      } catch (err) { if (isFatal(err)) throw err }
    })
    return list.map(f => {
      const isOld = f.ProcessType === 'Workflow'
      return {
        object: f.TriggerObjectOrEvent?.QualifiedApiName || objectOf.get(f.ApiName) || '',
        step:   f.TriggerType === 'RecordBeforeSave' ? 1 : isOld ? 7 : f.TriggerType === 'RecordAfterSave' ? 8 : 9,
        type:   isOld ? 'Process Builder' : 'Flow', name: f.Label || f.ApiName, active: !!f.ActiveVersionId,
        when:   [FLOW_TRIGGER[f.TriggerType], SAVE[f.RecordTriggerType] && `when ${SAVE[f.RecordTriggerType]}`, f.TriggerOrder && `order ${f.TriggerOrder}`].filter(Boolean).join(', ') || (isOld ? 'After save' : 'Started by a person, a button or another flow'),
        old:    isOld,
      }
    })
  }],
  ['Apex triggers', async client => {
    const list = await client.tooling(`SELECT Name, NamespacePrefix, Status, TableEnumOrId, ${EVENTS.map(e => e[0]).join(', ')} FROM ApexTrigger`)
    const toName = await tableNames(client, list.map(r => r.TableEnumOrId))
    return list.flatMap(r => {
      const base = { object: toName(r.TableEnumOrId), type: 'Apex trigger', name: r.NamespacePrefix ? `${r.NamespacePrefix}__${r.Name}` : r.Name, active: r.Status === 'Active' }
      const before = EVENTS.filter(([f, e]) => r[f] && e.startsWith('before')).map(e => e[1]), after = EVENTS.filter(([f, e]) => r[f] && e.startsWith('after')).map(e => e[1])
      return [before.length && { ...base, step: 2, when: before.join(', ') }, (after.length || !before.length) && { ...base, step: 5, when: after.join(', ') }].filter(Boolean)
    })
  }],
  ['Validation rules', async client => (await client.tooling('SELECT ValidationName, NamespacePrefix, Active, ErrorMessage, EntityDefinition.QualifiedApiName FROM ValidationRule'))
    .map(r => ({ object: r.EntityDefinition?.QualifiedApiName || '', step: 3, type: 'Validation rule', name: r.ValidationName, active: !!r.Active, when: r.ErrorMessage ? `Shows: ${r.ErrorMessage}` : '' }))],
  ['Duplicate rules', async client => (await client.query('SELECT MasterLabel, IsActive, SobjectType FROM DuplicateRule'))
    .map(r => ({ object: r.SobjectType, step: 4, type: 'Duplicate rule', name: r.MasterLabel, active: !!r.IsActive, when: 'Before the record is saved' }))],
  ['Assignment rules', async client => (await client.query('SELECT Name, Active, SobjectType FROM AssignmentRule'))
    .map(r => ({ object: r.SobjectType, step: 6, type: 'Assignment rule', name: r.Name, active: !!r.Active, when: 'After save' }))],
  ['Workflow rules', async client => {
    const list = await client.tooling('SELECT Id, Name, TableEnumOrId FROM WorkflowRule')
    const toName = await tableNames(client, list.map(r => r.TableEnumOrId))
    return pool(list, 6, async r => {
      let active = null, when = ''
      try {
        const { Metadata: m } = await client.record('WorkflowRule', r.Id)
        active = m?.active === true
        when   = { onAllChanges: 'when created or edited', onCreateOnly: 'when created', onCreateOrTriggeringUpdate: 'when created or edited to match' }[m?.triggerType] || ''
      } catch (err) { if (isFatal(err)) throw err }
      return { object: toName(r.TableEnumOrId), step: 6.5, type: 'Workflow rule', name: r.Name, active, when, old: true }
    })
  }],
  ['Approval processes', async client => {
    const list = await client.query("SELECT Name, State, TableEnumOrId FROM ProcessDefinition WHERE Type = 'Approval'")
    const toName = await tableNames(client, list.map(r => r.TableEnumOrId))
    return list.map(r => ({ object: toName(r.TableEnumOrId), step: 10, type: 'Approval process', name: r.Name, active: r.State === 'Active', when: 'When a record is submitted' }))
  }],
]

/** @returns {Promise<{ items, problems }>} everything that runs by itself in the org */
export async function listAutomation(job) {
  const items = [], problems = []
  for (const [i, [label, load]] of SOURCES.entries()) {
    job.progress((i / SOURCES.length) * 100, `Loading ${label.toLowerCase()}`)
    try {
      const found = await load(job.client)
      items.push(...found)
      job.log('success', `${label}: ${found.length}`)
    } catch (err) {
      if (isFatal(err)) throw err
      problems.push(`${label} could not be loaded: ${err.message}`)
      job.log('error', problems.at(-1))
    }
  }
  items.sort((a, b) => (a.object || '~').localeCompare(b.object || '~') || a.step - b.step || a.name.localeCompare(b.name))
  return { items, problems }
}

export const stateText = active => (active == null ? 'Unknown' : active ? 'On' : 'Off')

export async function automationFile(items, org) {
  const headers = ['Object', 'Type', 'Name', 'State', 'When it runs', 'Note']
  const rows = items.map(i => [i.object || '(no object)', i.type, i.name, stateText(i.active), i.when, i.old ? 'No longer supported by Salesforce. Move it to a flow.' : ''])
  return {
    name: `automation_list_${timestamp()}.xlsx`, type: EXCEL_TYPE,
    data: await toExcel([{ name: 'Automation', title: `Automation in ${org}`, note: `${count(items.length, 'item')} · sorted by object and by the order in which Salesforce runs them`, headers, rows }]),
  }
}
