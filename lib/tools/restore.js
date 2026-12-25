/**
 * Restore: put a backup into the connected org.
 *
 *   readBackup()    parse the ZIP
 *   checkRestore()  the preview: only reads, says what will happen
 *   runRestore()    inserts the records
 *
 * A lookup can point to a record that is not inserted yet: a parent Account further down
 * the same file, or two objects that point at each other. Those lookups are left empty
 * first and filled in at the end.
 */

import { chunk, count, id15, inList, isFatal } from '../sf/util.js'
import { parseCsv } from '../files/csv.js'
import { isRequired } from './metadata.js'

const BATCH_ROWS  = 200       // Salesforce's limit for one call
const BATCH_BYTES = 3_500_000 // Vercel accepts about 4.5 MB
const NUMBERS     = new Set(['int', 'double', 'currency', 'percent', 'long'])

export async function readBackup(zipData) {
  const JSZip = (await import('jszip')).default
  let zip
  try { zip = await JSZip.loadAsync(zipData) } catch { throw new Error('This file is not a ZIP or it is damaged.') }
  const find = name => zip.file(name) || zip.file(new RegExp(`(^|/)${name.replace(/[.]/g, '\\.')}$`))[0]

  let metadata
  try { metadata = JSON.parse(await find('metadata.json').async('string')) } catch { throw new Error('This ZIP is not a backup from this app: metadata.json is missing or damaged.') }
  if (!metadata?.objects || typeof metadata.objects !== 'object') throw new Error('This ZIP is not a backup from this app: metadata.json is missing or damaged.')

  const tables = new Map(), missing = []
  for (const name of Object.keys(metadata.objects)) {
    const file = /^[A-Za-z]\w*$/.test(name) && find(`${name}.csv`)
    if (!file) { missing.push(name); continue }
    const [headers = [], ...all] = parseCsv(await file.async('string'))
    tables.set(name, { headers, rows: all.filter(row => row.some(c => c !== '')), idCol: headers.indexOf('Id') })
  }
  if (!tables.size) throw new Error('This backup has no CSV files.')
  return { metadata, tables, missing }
}

/** Parents before children. Objects in a circle go last. */
export function sortByDependency(objects, relationships) {
  const names = new Set(objects)
  const needs = new Map(objects.map(n => [n, new Set()]))
  for (const [object, links] of Object.entries(relationships || {})) {
    if (!names.has(object) || !Array.isArray(links)) continue
    for (const { references: to } of links) if (names.has(to) && to !== object) needs.get(object).add(to)
  }
  const sorted = []
  const ready  = objects.filter(n => !needs.get(n).size).sort()
  while (ready.length) {
    const node = ready.shift()
    sorted.push(node)
    for (const [object, set] of needs) if (set.delete(node) && !set.size) ready.push(object)
  }
  return [...sorted, ...objects.filter(n => !sorted.includes(n))]
}

function allBackupIds(tables) {
  const ids = new Set()
  for (const { rows, idCol } of tables.values()) if (idCol >= 0) for (const row of rows) if (row[idCol]) ids.add(row[idCol])
  return ids
}

/**
 * The preview. Reads the target org and changes nothing.
 * @returns {{ objects, sameOrg, stillThere, replace: Map, drop: Set, blocked: number }}
 *   replace  old Id → Id in this org (record types and users found by name)
 *   drop     Ids that do not exist here; these links can be left empty
 */
export async function checkRestore(job, { metadata, tables }) {
  const { client } = job
  const backupIds = allBackupIds(tables)
  const replace = new Map(), drop = new Set()
  const prefixes = new Map((await client.objects()).filter(o => o.prefix).map(o => [o.prefix, o.name]))
  const result = { objects: [], sameOrg: metadata.org_instance === client.instanceUrl, stillThere: 0, replace, drop }
  const outside = new Map() // object → Ids that the backup points to but does not contain
  const names = [...tables.keys()]

  for (const [i, name] of names.entries()) {
    job.progress((i / names.length) * 60, `Checking ${name}`)
    const { headers, rows, idCol } = tables.get(name)
    const line = { name, rows: rows.length, problem: '', skipped: [], required: [], links: [] }
    result.objects.push(line)
    let describe
    try { describe = await client.describe(name) }
    catch (err) { if (isFatal(err)) throw err; line.problem = 'This object does not exist here, or you cannot see it.'; continue }
    if (!describe.createable) { line.problem = 'You cannot create records of this object here.'; continue }

    const fields = new Map(describe.fields.map(f => [f.name, f]))
    const filled = headers.map((_, c) => rows.reduce((n, row) => n + (row[c] ? 1 : 0), 0))
    headers.forEach((h, c) => { if (h !== 'Id' && !fields.has(h) && filled[c]) line.skipped.push(h) })
    for (const f of describe.fields.filter(isRequired)) {
      const c = headers.indexOf(f.name), empty = rows.length - (c >= 0 ? filled[c] : 0)
      if (empty) line.required.push({ field: f.name, empty })
    }
    headers.forEach((h, c) => {
      const f = fields.get(h)
      if (!f?.createable || f.type !== 'reference') return
      const ids = new Set(rows.map(row => row[c]).filter(id => id && !backupIds.has(id)))
      if (!ids.size) return
      line.links.push({ field: h, c, ids, canBeEmpty: f.nillable || f.defaultedOnCreate })
      for (const id of ids) {
        const to = prefixes.get(id.slice(0, 3)) || (f.referenceTo?.length === 1 ? f.referenceTo[0] : null)
        if (!to) { drop.add(id); continue }
        if (!outside.has(to)) outside.set(to, new Set())
        outside.get(to).add(id)
      }
    })

    if (idCol >= 0 && rows.length) {
      try { result.stillThere += (await client.query(`SELECT Id FROM ${name} WHERE Id IN ${inList(rows.slice(0, 200).map(r => r[idCol]).filter(id => /^\w{15,18}$/.test(id)))}`)).length }
      catch (err) { if (isFatal(err)) throw err }
    }
  }

  // Which of the outside records exist here?
  for (const [i, [object, ids]] of [...outside].entries()) {
    job.progress(60 + (i / outside.size) * 35, `Checking links to ${object}`)
    const here = new Set()
    for (const part of chunk([...ids].filter(id => /^\w{15,18}$/.test(id)), 200)) {
      try { for (const r of await client.query(`SELECT Id FROM ${object} WHERE Id IN ${inList(part)}`)) here.add(id15(r.Id)) }
      catch (err) { if (isFatal(err)) throw err }
    }
    const gone = [...ids].filter(id => !here.has(id15(id)))
    if (!gone.length) continue

    if (object === 'RecordType' && metadata.record_types) {
      const list = await client.query('SELECT Id, SobjectType, DeveloperName, NamespacePrefix FROM RecordType WHERE IsActive = true')
      const byName = new Map(list.map(r => [`${r.SobjectType}.${r.NamespacePrefix ? `${r.NamespacePrefix}__` : ''}${r.DeveloperName}`, r.Id]))
      for (const id of gone) { const old = metadata.record_types[id]; const hit = old && byName.get(`${old.object}.${old.name}`); if (hit) replace.set(id, hit) }
    }
    if (object === 'User' && metadata.users) {
      const wanted = gone.filter(id => metadata.users[id])
      for (const part of chunk(wanted, 50)) {
        // A sandbox adds its name at the end: anna@acme.com.dev. A backup from a sandbox has it too.
        const conditions = part.map(id => metadata.users[id]).map(u => u.replace(/\\/g, '').replace(/'/g, "\\'")).flatMap(u => [`Username = '${u}'`, `Username LIKE '${u.replace(/[%_]/g, '\\$&')}.%'`])
        const users = await client.query(`SELECT Id, Username FROM User WHERE IsActive = true AND (${conditions.join(' OR ')})`)
        for (const id of part) {
          const old = metadata.users[id].toLowerCase()
          const hit = users.find(u => u.Username.toLowerCase() === old) || users.find(u => u.Username.toLowerCase().startsWith(`${old}.`))
          if (hit) replace.set(id, hit.Id)
        }
      }
    }
    for (const id of gone) if (!replace.has(id)) drop.add(id)
  }

  for (const line of result.objects) {
    const { rows } = tables.get(line.name)
    line.links = line.links.map(({ field, c, canBeEmpty }) => ({
      field, canBeEmpty,
      matched: rows.reduce((n, row) => n + (replace.has(row[c]) ? 1 : 0), 0),
      missing: rows.reduce((n, row) => n + (drop.has(row[c]) ? 1 : 0), 0),
    })).filter(l => l.matched || l.missing)
  }
  job.progress(100, 'Checked')
  return result
}

function toFieldValue(text, type) {
  if (type === 'boolean') return text.toLowerCase() === 'true'
  if (NUMBERS.has(type)) { const n = Number(text); return Number.isNaN(n) ? text : n }
  return text
}

/** Another job was changing the same record at that moment. Salesforce saved nothing, so it is safe to repeat. */
const isLocked = r => !r?.success && r?.errors?.some(e => e.statusCode === 'UNABLE_TO_LOCK_ROW')

async function withLockRetry(send, records) {
  const results = await send(records)
  for (let round = 0; round < 2; round++) {
    const again = results.map((r, i) => (isLocked(r) ? i : -1)).filter(i => i >= 0)
    if (!again.length) break
    // The first answer is already real, so a problem here must not hide it
    const second = await send(again.map(i => records[i])).catch(() => null)
    if (!second) break
    again.forEach((i, n) => { results[i] = second[n] })
  }
  return results
}

/**
 * @param {object} o
 * @param {object} o.plan  from checkRestore()
 * @param {boolean} o.emptyMissingLinks  leave links empty when the record does not exist here
 */
export async function runRestore(job, { metadata, tables, plan, emptyMissingLinks = true }) {
  const { client, signal } = job
  const backupIds = allBackupIds(tables)
  const order  = sortByDependency([...tables.keys()], metadata.relationships)
  const newIds = new Map(plan?.replace || []) // old Id → new Id
  const drop   = plan?.drop || new Set()
  const tried  = new Set() // old Ids already sent, whether they worked or not
  const later  = new Map() // object → [{ id, fields: { field: oldId } }]
  const stats  = { inserted: 0, failed: 0, notTried: 0, linked: 0, linksFailed: 0, emptied: 0 }
  const all    = order.reduce((n, name) => n + tables.get(name).rows.length, 0)
  const lines  = order.map(name => ({ name, rows: tables.get(name).rows.length, inserted: 0, failed: 0, status: 'waiting', reason: '' }))
  const started = Date.now()
  let ended = null // the error that ended the restore early (login ended, other org)

  const show = text => {
    const done = stats.inserted + stats.failed
    job.progress(Math.min(95, (done / Math.max(1, all)) * 95), text, { started, share: done / Math.max(1, all) })
    job.show({ restore: { stats: { ...stats }, all, lines: lines.map(l => ({ ...l })) } })
  }
  job.log('info', `Order: ${order.join(' → ')}`)

  for (const line of lines) {
    if (signal.aborted || ended) break
    const { name } = line
    const { headers, rows, idCol } = tables.get(name)
    line.status = 'running'
    show(`${name}: ${count(rows.length, 'record')}`)
    if (!rows.length) { line.status = 'done'; continue }

    let columns
    try {
      const describe = await client.describe(name)
      const fields = new Map(describe.fields.filter(f => f.createable).map(f => [f.name, f]))
      columns = headers.map((h, c) => ({ c, field: fields.get(h) })).filter(x => x.field)
      if (!describe.createable || !columns.length) throw new Error('You cannot create records of this object here.')
    } catch (err) {
      if (err?.name === 'AbortError') break
      if (isFatal(err)) ended = err
      Object.assign(line, { status: 'failed', failed: rows.length, reason: err.message })
      stats.failed += rows.length
      job.log('error', `${name}: ${err.message}`)
      continue
    }

    const note = message => {
      if (!line.reason) line.reason = message
      if ((line.shown ??= new Set()).size < 3 && !line.shown.has(message)) { line.shown.add(message); job.log('warn', `${name}: ${message}`) }
    }

    for (let from = 0; from < rows.length && !signal.aborted && !ended;) {
      // Up to 200 records, fewer when they are very large
      const batch = [], records = [], waiting = [], emptied = []
      let bytes = 0
      while (batch.length < BATCH_ROWS && from + batch.length < rows.length) {
        const row = rows[from + batch.length], record = {}
        let wait, empty = 0
        for (const { c, field } of columns) {
          const text = row[c] ?? ''
          if (text === '') continue // let Salesforce use its default
          if (field.type !== 'reference') { record[field.name] = toFieldValue(text, field.type); continue }
          const isLater = backupIds.has(text) && !newIds.has(text) && !tried.has(text)
          if (isLater && field.updateable && field.nillable) wait = { ...wait, [field.name]: text }
          else if (emptyMissingLinks && drop.has(text) && (field.nillable || field.defaultedOnCreate)) empty++
          else record[field.name] = newIds.get(text) ?? text
        }
        const size = new TextEncoder().encode(JSON.stringify(record)).length + 80
        if (batch.length && bytes + size > BATCH_BYTES) break
        bytes += size
        batch.push(row); records.push(record); waiting.push(wait); emptied.push(empty)
      }
      from += batch.length

      let results
      try {
        results = await withLockRetry(part => client.insert(name, part), records)
      } catch (err) {
        if (err?.name === 'AbortError') { from -= batch.length; break }
        if (isFatal(err)) ended = err
        line.failed += batch.length
        stats.failed += batch.length
        note(err.code === 'UNCERTAIN'
          ? `The answer for ${count(batch.length, 'record')} got lost. They may be in Salesforce, so check before you try them again.`
          : err.message)
        batch.forEach(row => row[idCol] && tried.add(row[idCol]))
        show(`${name}: ${count(line.inserted, 'record')} inserted, ${line.failed.toLocaleString()} failed`)
        continue
      }

      batch.forEach((row, i) => {
        const oldId = idCol >= 0 ? row[idCol] : '', r = results[i]
        if (oldId) tried.add(oldId)
        if (r?.success) {
          line.inserted++; stats.inserted++; stats.emptied += emptied[i]
          if (oldId && r.id) newIds.set(oldId, r.id)
          if (waiting[i] && r.id) { if (!later.has(name)) later.set(name, []); later.get(name).push({ id: r.id, fields: waiting[i] }) }
        } else {
          line.failed++; stats.failed++
          note(r?.errors?.[0]?.message || 'Unknown error')
        }
      })
      show(`${name}: ${count(line.inserted, 'record')} inserted${line.failed ? `, ${line.failed.toLocaleString()} failed` : ''}`)
    }

    const left = rows.length - line.inserted - line.failed
    line.status = left ? 'stopped' : !line.failed ? 'done' : line.inserted ? 'partly' : 'failed'
    job.log(line.status === 'done' ? 'success' : 'warn', `${name}: ${count(line.inserted, 'record')} inserted${line.failed ? `, ${line.failed.toLocaleString()} failed: ${line.reason}` : ''}`)
  }
  for (const line of lines) {
    if (['waiting', 'running'].includes(line.status)) line.status = 'stopped'
    delete line.shown
    stats.notTried += line.rows - line.inserted - line.failed
  }
  show('Finishing')

  // Fill in the links that had to wait
  for (const [name, list] of later) {
    for (const part of chunk(list, BATCH_ROWS)) {
      if (signal.aborted || ended) { stats.linksFailed += part.length; continue }
      job.progress(96, `Connecting ${name} records to their parents`)
      try {
        const results = await withLockRetry(p => client.update(name, p), part.map(({ id, fields }) => ({
          id, ...Object.fromEntries(Object.entries(fields).map(([f, old]) => [f, newIds.get(old) ?? old])),
        })))
        const bad = results.filter(r => !r?.success)
        stats.linked += part.length - bad.length
        stats.linksFailed += bad.length
        if (bad.length) job.log('warn', `${name}: ${count(bad.length, 'record')} could not be connected to a parent (${bad[0]?.errors?.[0]?.message || 'Unknown error'})`)
      } catch (err) {
        if (isFatal(err) && err?.name !== 'AbortError') ended = err
        stats.linksFailed += part.length
        job.log('warn', `${name}: ${count(part.length, 'record')} could not be connected to a parent (${err.message})`)
      }
    }
  }

  const stopped  = signal.aborted
  const problems = stats.failed + stats.notTried + stats.linksFailed
  const tone = !problems && !stopped ? 'good' : stats.inserted ? 'warn' : 'bad'
  return {
    tone,
    title: stopped ? 'Restore stopped before the end' : ended ? 'The restore ended early' : !problems ? 'All records were restored' : stats.inserted ? 'Some records were not restored' : 'Nothing was restored',
    numbers: [['Inserted', stats.inserted], ['Failed', stats.failed], ['Not tried', stats.notTried], ['In the backup', all]],
    notes: [
      ended && ended.message,
      (stopped || ended) && stats.inserted > 0 && 'The inserted records stay in Salesforce. Restoring again would make them twice.',
      stats.linked > 0 && `${count(stats.linked, 'record')} ${stats.linked === 1 ? 'was' : 'were'} connected to their parents after the insert.`,
      stats.linksFailed > 0 && `${count(stats.linksFailed, 'inserted record')} ${stats.linksFailed === 1 ? 'is' : 'are'} missing a parent link. Set it by hand in Salesforce.`,
      stats.emptied > 0 && `${count(stats.emptied, 'link')} ${stats.emptied === 1 ? 'was' : 'were'} left empty, because the record does not exist in this org.`,
    ].filter(Boolean),
    restore: { stats, all, lines },
  }
}
