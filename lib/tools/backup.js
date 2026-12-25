import { chunk, count, inList, isFatal, timestamp } from '../sf/util.js'
import { csvLine } from '../files/csv.js'
import { ZipMaker } from '../files/zip.js'

// Addresses and locations come again as single fields; files would make the backup huge.
const LEAVE_OUT = new Set(['address', 'location', 'base64'])
const MAX_QUERY = 12_000 // characters; Salesforce refuses longer addresses

/** Objects with very many fields need several queries. Each one has the Id, to put the lines together again. */
export function fieldGroups(fields, max = MAX_QUERY) {
  const groups = [[]]
  let size = 0
  for (const f of fields.filter(f => f !== 'Id')) {
    if (size + f.length + 1 > max) { groups.push([]); size = 0 }
    groups.at(-1).push(f)
    size += f.length + 1
  }
  return groups.map(g => ['Id', ...g])
}

const text = value => (value !== null && typeof value === 'object' ? JSON.stringify(value) : value ?? '')

/** @param {{ objects: string[] }} options */
export async function makeBackup(job, { objects }) {
  const { client } = job
  const stamp = timestamp()
  const name  = `backup_${stamp}`
  const zip   = new ZipMaker(name, { onPart: job.file, partBytes: Infinity }) // Restore needs one single ZIP
  const info  = { objects: {}, relationships: {} }
  const userIds = new Set()
  const table = objects.map(object => [object, '…', ''])
  const show  = () => job.show({ table: { headers: ['Object', 'Records', 'Result'], rows: table } })
  let failed = 0, total = 0
  show()

  for (const [i, object] of objects.entries()) {
    const base = (i / objects.length) * 92
    job.progress(base, `${object} (${i + 1} of ${objects.length})`)
    try {
      const { fields: all } = await client.describe(object)
      const fields = all.filter(f => !f.deprecatedAndHidden && !LEAVE_OUT.has(f.type))
      const groups = fieldGroups(fields.map(f => f.name))
      const names  = groups.flatMap((g, n) => (n ? g.slice(1) : g))
      const users  = fields.filter(f => f.type === 'reference' && f.createable && f.referenceTo?.includes('User')).map(f => names.indexOf(f.name))
      const parts  = [csvLine(names)]
      const onPage = (n, of) => job.progress(base + (92 / objects.length) * Math.min(0.95, n / Math.max(1, of)), `${object}: ${count(n, 'record')}`)
      const write  = row => { for (const u of users) if (String(row[u]).startsWith('005')) userIds.add(row[u]); parts.push(csvLine(row)) }
      let records = 0

      if (groups.length === 1) {
        // Page by page, so a large object does not fill the memory twice
        let page = await client.queryPage(`SELECT ${names.join(',')} FROM ${object}`)
        for (;;) {
          const lines = []
          for (const r of page.records) { write(names.map(f => text(r[f]))); records++ }
          lines.push(parts.splice(0).join(''))
          parts.push(...lines)
          onPage(records, page.totalSize)
          if (!page.nextRecordsUrl) break
          page = await client.queryPage(null, { next: page.nextRecordsUrl })
        }
      } else {
        const rows = new Map()
        for (const [g, group] of groups.entries()) {
          for (const r of await client.query(`SELECT ${group.join(',')} FROM ${object}`, { onPage })) {
            if (g === 0) rows.set(r.Id, group.map(f => text(r[f])))
            else rows.get(r.Id)?.push(...group.slice(1).map(f => text(r[f])))
          }
        }
        // A record that was deleted between two queries is incomplete, so it is left out
        for (const row of rows.values()) if (row.length === names.length) { write(row); records++ }
      }

      await zip.add(`${object}.csv`, parts.join(''))
      info.objects[object] = { fields: names, record_count: records, file: `${object}.csv` }
      const links = fields.filter(f => f.type === 'reference').flatMap(f => (f.referenceTo || [])
        .filter(to => objects.includes(to) && to !== object)
        .map(to => ({ field: f.name, references: to, relationship_name: f.relationshipName ?? null })))
      if (links.length) info.relationships[object] = links
      total += records
      table[i] = [object, records, 'Done']
      job.log('success', `${object}: ${count(records, 'record')}, ${count(names.length, 'field')}`)
    } catch (err) {
      if (isFatal(err)) throw err
      failed++
      table[i] = [object, '', `Failed: ${err.message}`]
      job.log('error', `${object}: ${err.message}`)
    }
    show()
  }

  const saved = Object.keys(info.objects)
  if (!saved.length) return { tone: 'bad', title: 'Nothing could be backed up', numbers: [], notes: [] }

  // Names of record types and users, so a restore into another org can find the matching ones
  job.progress(94, 'Saving record types and users')
  const optional = async work => { try { return await work() } catch (err) { if (isFatal(err)) throw err; return {} } }
  const recordTypes = await optional(async () => Object.fromEntries(
    (await client.query(`SELECT Id, SobjectType, DeveloperName, NamespacePrefix FROM RecordType WHERE SobjectType IN ${inList(saved)}`))
      .map(r => [r.Id, { object: r.SobjectType, name: `${r.NamespacePrefix ? `${r.NamespacePrefix}__` : ''}${r.DeveloperName}` }])))
  const users = await optional(async () => {
    const out = {}
    for (const part of chunk([...userIds], 200)) for (const u of await client.query(`SELECT Id, Username FROM User WHERE Id IN ${inList(part)}`)) out[u.Id] = u.Username
    return out
  })

  await zip.add('metadata.json', JSON.stringify({
    backup_name: name, timestamp: stamp, created_at: new Date().toISOString(), org_instance: client.instanceUrl,
    objects: info.objects, relationships: info.relationships, record_types: recordTypes, users,
  }, null, 2))
  job.progress(96, 'Making the ZIP')
  await zip.finish()

  return {
    tone:    failed ? 'warn' : 'good',
    title:   failed ? `Backup made, but ${count(failed, 'object')} failed` : 'Your backup is ready',
    numbers: [['Objects', saved.length], ['Records', total], ['Failed objects', failed]],
    notes:   ['Keep the ZIP as it is. Restore needs all files in it.', 'Files and attachments are not part of a backup. Use the page "Files" for them.'],
  }
}
