import { chunk, count, inList, isFatal, pool, sleep, tableNames } from '../sf/util.js'

export const TYPES = {
  ValidationRule: { one: 'Validation rule', many: 'Validation rules' },
  WorkflowRule:   { one: 'Workflow rule',   many: 'Workflow rules' },
  Flow:           { one: 'Flow',            many: 'Flows' },
  ApexTrigger:    { one: 'Apex trigger',    many: 'Apex triggers' },
}

const name = r => `${r.NamespacePrefix ? `${r.NamespacePrefix}__` : ''}${r.ValidationName || r.Name || r.DeveloperName}`

async function validationRules({ client }) {
  const list = await client.tooling('SELECT Id, Active, ValidationName, NamespacePrefix, EntityDefinition.QualifiedApiName, ErrorMessage FROM ValidationRule')
  return list.map(r => ({ id: r.Id, type: 'ValidationRule', name: name(r), object: r.EntityDefinition?.QualifiedApiName || '', active: !!r.Active, info: r.ErrorMessage || '' }))
}

/** A workflow rule does not say in a list whether it is on. That is in the Metadata, one rule at a time. */
async function workflowRules({ client, progress }) {
  const list = await client.tooling('SELECT Id, Name, NamespacePrefix, TableEnumOrId FROM WorkflowRule')
  const toName = await tableNames(client, list.map(r => r.TableEnumOrId))
  let done = 0
  return pool(list, 6, async r => {
    const item = { id: r.Id, type: 'WorkflowRule', name: name(r), object: toName(r.TableEnumOrId), active: false, info: '' }
    try {
      const { Metadata } = await client.record('WorkflowRule', r.Id)
      if (!Metadata) throw new Error('no details')
      item.active = Metadata.active === true
      item.info   = Metadata.description || ''
    } catch (err) {
      if (isFatal(err)) throw err
      item.locked = 'Its state could not be read'
    }
    progress?.(++done, list.length)
    return item
  })
}

async function flows({ client }) {
  const list = await client.tooling('SELECT Id, DeveloperName, NamespacePrefix, MasterLabel, ActiveVersionId, LatestVersionId FROM FlowDefinition')
  const versions = new Map()
  for (const part of chunk([...new Set(list.flatMap(d => [d.ActiveVersionId, d.LatestVersionId]).filter(Boolean))], 200)) {
    for (const v of await client.tooling(`SELECT Id, MasterLabel, VersionNumber, ProcessType FROM Flow WHERE Id IN ${inList(part)}`)) versions.set(v.Id, v)
  }
  const objects = new Map()
  try {
    for (const v of await client.query('SELECT ApiName, NamespacePrefix, TriggerObjectOrEvent.QualifiedApiName FROM FlowDefinitionView')) {
      objects.set(v.ApiName, v.TriggerObjectOrEvent?.QualifiedApiName || '')
    }
  } catch (err) { if (isFatal(err)) throw err }

  return list.map(d => {
    const active = versions.get(d.ActiveVersionId), latest = versions.get(d.LatestVersionId)
    const shown  = active || latest
    const wait   = active && latest && active.VersionNumber !== latest.VersionNumber
    return {
      id: d.Id, type: 'Flow', name: shown?.MasterLabel || d.MasterLabel || d.DeveloperName, object: objects.get(d.DeveloperName) || objects.get(name(d)) || '',
      active: !!d.ActiveVersionId, versionNumber: shown?.VersionNumber || 0,
      info: [
        shown && `Version ${shown.VersionNumber}${wait ? ` is on, version ${latest.VersionNumber} is newer` : ''}`,
        shown?.ProcessType === 'Workflow' && 'Process Builder',
      ].filter(Boolean).join(' · '),
      ...(shown ? {} : { locked: 'It has no version that can be read' }),
    }
  })
}

async function triggers({ client }) {
  const list = await client.tooling('SELECT Id, Name, NamespacePrefix, TableEnumOrId, Status FROM ApexTrigger')
  const toName = await tableNames(client, list.map(r => r.TableEnumOrId))
  return list.map(r => ({
    id: r.Id, type: 'ApexTrigger', name: name(r), object: toName(r.TableEnumOrId), active: r.Status === 'Active', info: '',
    ...(r.NamespacePrefix ? { locked: 'It belongs to an installed package' } : {}),
  }))
}

/** @returns {Promise<{ items, problems: string[] }>} */
export async function loadAutomation(job) {
  const steps = [['ValidationRule', validationRules], ['WorkflowRule', workflowRules], ['Flow', flows], ['ApexTrigger', triggers]]
  const items = [], problems = []
  for (const [i, [type, load]] of steps.entries()) {
    const label = TYPES[type].many
    job.progress(i * 25, `Loading ${label.toLowerCase()}`)
    try {
      const found = await load({ client: job.client, progress: (n, of) => job.progress(i * 25 + (n / of) * 25, `Loading ${label.toLowerCase()}: ${n} of ${of}`) })
      items.push(...found)
      job.log('success', `${label}: ${found.length}`)
    } catch (err) {
      if (isFatal(err)) throw err
      problems.push(`${label} could not be loaded: ${err.message}`)
      job.log('error', problems.at(-1))
    }
  }
  items.sort((a, b) => a.object.localeCompare(b.object) || a.name.localeCompare(b.name))
  return { items, problems }
}

/**
 * Turn items on or off.
 * @param {Array<{ id, type, name, active, versionNumber }>} changes  active = the wanted state
 * @param {(id, result: { ok: boolean, error?: string }) => void} onResult
 */
export async function deployChanges(job, { changes, onResult, pollMs = 3000 }) {
  const { client, signal } = job
  const fast  = changes.filter(c => c.type !== 'ApexTrigger')
  const slow  = changes.filter(c => c.type === 'ApexTrigger')
  const total = changes.length
  let ok = 0, bad = 0, ended = null
  const word   = c => (c.active ? 'on' : 'off')
  const report = (c, error) => {
    if (error) { bad++; job.log('error', `${c.name}: ${error}`) } else { ok++; job.log('success', `${c.name} is ${word(c)}`) }
    onResult?.(c.id, error ? { ok: false, error } : { ok: true })
  }

  for (const c of fast) {
    if (signal.aborted || ended) break
    job.progress(((ok + bad) / total) * 90, `Switching ${word(c)}: ${c.name}`)
    try {
      await client.switchItem({ type: c.type === 'Flow' ? 'FlowDefinition' : c.type, id: c.id, active: c.active, ...(c.type === 'Flow' ? { versionNumber: c.versionNumber } : {}) })
      report(c)
    } catch (err) {
      if (err?.name === 'AbortError') break
      if (isFatal(err)) ended = err
      report(c, err.code === 'UNCERTAIN' ? 'The answer got lost. Press Reload to see its state.' : err.message)
    }
  }

  if (slow.length && !signal.aborted && !ended) {
    job.progress(((ok + bad) / total) * 90, `Sending ${count(slow.length, 'Apex trigger')} to Salesforce`)
    try {
      const { id } = await client.startDeploy(slow.map(({ id, active }) => ({ id, active })))
      job.log('info', `Salesforce is working on the triggers (deployment ${id})`)
      // After Stop we still wait for Salesforce's final word, so the result is always known.
      const watcher = client.with({ signal: undefined })
      let state, asked = false
      do {
        await sleep(pollMs)
        if (signal.aborted && !asked) {
          asked = true
          job.log('warn', 'Asking Salesforce to stop the triggers')
          await watcher.cancelDeploy(id).catch(err => job.log('warn', `Salesforce did not stop it: ${err.message}`))
        }
        state = await watcher.deployState(id)
        job.progress(92, `Apex triggers: ${state.testsAll ? `${state.testsRun} of ${count(state.testsAll, 'test')} finished` : 'Salesforce is working'}`)
      } while (!state.done)

      const reason = c => state.problems.find(p => p.name === c.name)?.problem
        || (state.status === 'Canceled' ? 'Stopped before it was changed.' : state.problems.map(p => `${p.name}: ${p.problem}`).slice(0, 3).join(' · ') || state.error || `Salesforce ended with "${state.status}".`)
      // Look at the triggers themselves: only their real state counts.
      const now = new Map((await watcher.tooling(`SELECT Id, Status FROM ApexTrigger WHERE Id IN ${inList(slow.map(c => c.id))}`)).map(r => [r.Id, r.Status === 'Active']))
      for (const c of slow) report(c, now.get(c.id) === c.active ? '' : reason(c))
    } catch (err) {
      if (err?.name !== 'AbortError') {
        if (isFatal(err)) ended = err
        for (const c of slow) report(c, err.code === 'UNCERTAIN' ? 'The answer got lost. Press Reload to see its state.' : err.message)
      }
    }
  }

  const left = total - ok - bad
  return {
    tone:    bad || left ? (ok ? 'warn' : 'bad') : 'good',
    title:   signal.aborted ? 'Stopped' : bad ? 'Finished, but some items did not change' : 'All changes are live',
    numbers: [['Changed', ok], ['Failed', bad], ['Not done', left]],
    notes:   [ended?.message].filter(Boolean),
  }
}
