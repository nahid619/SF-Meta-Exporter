import { chunk, count, inList, isFatal, like, pool, readableSize, timestamp } from '../sf/util.js'
import { toCsv } from '../files/csv.js'
import { safeFileName, uniquePath } from '../files/names.js'
import { ZipMaker } from '../files/zip.js'

const MANIFEST_HEADERS = [
  'Title', 'PathOnClient', 'ContentDocumentId', 'LinkedObjectNames', 'LinkedRecordIds', 'LinkedRecordCount', 'FirstPublishLocationId', 'Description', 'Origin',
  'VersionNumber', 'IsLatestVersion', 'Total_Versions_Available', 'FileExtension', 'FileType', 'ContentSize (Bytes)', 'CreatedDate', 'LastModifiedDate', 'OwnerId',
  'DownloadStatus', 'FailureReason',
]

/** The start or end of a day in the person's own time zone, the way Salesforce wants it. */
const day = (date, time) => new Date(`${date}T${time}`).toISOString().replace(/\.\d+Z$/, 'Z')

export function fileConditions(f = {}) {
  return [
    f.created_from   && `CreatedDate >= ${day(f.created_from, '00:00:00')}`,
    f.created_to     && `CreatedDate <= ${day(f.created_to, '23:59:59')}`,
    f.modified_from  && `LastModifiedDate >= ${day(f.modified_from, '00:00:00')}`,
    f.modified_to    && `LastModifiedDate <= ${day(f.modified_to, '23:59:59')}`,
    f.file_type      && `FileType LIKE ${like(f.file_type)}`,
    f.file_extension && `FileExtension LIKE ${like(f.file_extension.replace(/^\./, ''))}`,
    f.title          && `Title LIKE ${like(f.title)}`,
    ['true', 'false'].includes(f.is_archived) && `IsArchived = ${f.is_archived}`,
  ].filter(Boolean)
}

async function findDocuments(job, objects, conditions) {
  const { client } = job
  const query = more => client.query(
    `SELECT Id, Title, FileExtension, FileType, ContentSize, CreatedDate, LastModifiedDate, OwnerId, Description FROM ContentDocument` +
    ([...conditions, ...more].length ? ` WHERE ${[...conditions, ...more].join(' AND ')}` : '') + ' ORDER BY CreatedDate DESC',
    { onPage: n => job.progress(4, `Found ${count(n, 'file')} so far`) })

  if (!objects.length) return { documents: await query([]), problems: 0 }

  const ids = new Set()
  let problems = 0
  for (const object of objects) {
    try {
      const links = await client.query(`SELECT ContentDocumentId FROM ContentDocumentLink WHERE LinkedEntityId IN (SELECT Id FROM ${object})`)
      links.forEach(l => ids.add(l.ContentDocumentId))
      job.log('info', `${object}: ${count(links.length, 'linked file')}`)
    } catch (err) {
      if (isFatal(err)) throw err
      problems++
      job.log('error', `${object}: Salesforce does not let us search files by this object (${err.message})`)
    }
  }
  const documents = []
  for (const part of chunk([...ids], 400)) documents.push(...await query([`Id IN ${inList(part)}`]))
  return { documents, problems }
}

/** @param {{ objects: string[], latestOnly: boolean, atOnce: number, filters: object }} options */
export async function downloadFiles(job, { objects, latestOnly, atOnce, filters }) {
  const { client } = job
  job.progress(1, 'Looking for files')
  const { documents, problems } = await findDocuments(job, objects, fileConditions(filters))
  if (!documents.length) {
    return problems
      ? { tone: 'bad', title: 'The files could not be searched', numbers: [], notes: ['Look at the details below. Try it without choosing an object.'] }
      : { tone: 'warn', title: 'No files found', numbers: [], notes: ['Try fewer filters or other objects.'] }
  }
  job.log('info', count(documents.length, 'file') + ' found')

  const versions = [], links = new Map()
  let linksMissing = false
  for (const [i, part] of chunk(documents.map(d => d.Id), 200).entries()) {
    job.progress(5 + Math.min(5, i / 10), 'Reading versions and links')
    versions.push(...await client.query(
      `SELECT Id, ContentDocumentId, VersionNumber, IsLatest, FileExtension, ContentSize, FirstPublishLocationId, Origin, CreatedDate, LastModifiedDate FROM ContentVersion ` +
      `WHERE ContentDocumentId IN ${inList(part)}${latestOnly ? ' AND IsLatest = true' : ''}`))
    try {
      for (const l of await client.query(`SELECT ContentDocumentId, LinkedEntityId, LinkedEntity.Type FROM ContentDocumentLink WHERE ContentDocumentId IN ${inList(part)}`)) {
        if (!links.has(l.ContentDocumentId)) links.set(l.ContentDocumentId, [])
        links.get(l.ContentDocumentId).push({ type: l.LinkedEntity?.Type || 'Unknown', id: l.LinkedEntityId })
      }
    } catch (err) {
      if (isFatal(err)) throw err
      linksMissing = true
    }
  }
  if (linksMissing) job.log('warn', 'Some links between files and records could not be read, so these columns are partly empty.')

  const docs    = new Map(documents.map(d => [d.Id, d]))
  const howMany = new Map()
  versions.forEach(v => howMany.set(v.ContentDocumentId, (howMany.get(v.ContentDocumentId) || 0) + 1))

  const name = `ContentDocument_Export_${timestamp()}`
  const zip  = new ZipMaker(name, { onPart: job.file, compress: false })
  const used = new Set(), manifest = []
  let done = 0, ok = 0, bad = 0, bytes = 0
  const started = Date.now()

  await pool(versions, atOnce, async v => {
    const doc  = docs.get(v.ContentDocumentId) || {}
    const ext  = doc.FileExtension || v.FileExtension || ''
    const path = uniquePath(used, `Files/${safeFileName(doc.Title, `_${v.ContentDocumentId}_v${v.VersionNumber}${ext ? `.${ext}` : ''}`)}`)
    let problem = ''
    try {
      const data = await client.file('version', v.Id)
      bytes += data.length
      await zip.add(path, data)
      ok++
    } catch (err) {
      if (isFatal(err)) throw err
      problem = err.message
      bad++
      job.log('error', `${doc.Title}: ${err.message}`)
    }
    done++
    job.progress(10 + (done / versions.length) * 85, `${done.toLocaleString()} of ${count(versions.length, 'file')} · ${readableSize(bytes)}`, { started, share: done / versions.length })
    const linked = links.get(v.ContentDocumentId) || []
    manifest.push([
      doc.Title, path, v.ContentDocumentId, linked.map(l => l.type).join(' | '), linked.map(l => l.id).join(' | '), linked.length, v.FirstPublishLocationId || '', doc.Description || '', v.Origin || '',
      v.VersionNumber, v.IsLatest ? 'TRUE' : 'FALSE', howMany.get(v.ContentDocumentId), ext, doc.FileType || '', v.ContentSize || 0, v.CreatedDate, v.LastModifiedDate, doc.OwnerId || '',
      problem ? 'Failed' : 'Success', problem,
    ])
  })

  await zip.add('file_manifest.csv', toCsv(MANIFEST_HEADERS, manifest))
  job.progress(97, 'Making the ZIP')
  await zip.finish()

  return {
    tone:    bad || problems ? 'warn' : 'good',
    title:   bad ? `${count(bad, 'file')} could not be downloaded` : 'Your files are ready',
    numbers: [['Downloaded', ok], ['Failed', bad], ['Size', readableSize(bytes)]],
    notes:   [
      'file_manifest.csv in the ZIP lists every file and the records it belongs to.',
      zip.part > 1 && `The files are split into ${zip.part} ZIPs, so your browser does not run out of memory.`,
      'Salesforce only gives files you may see. To get all files, your user needs the permission "Query All Files".',
    ].filter(Boolean),
  }
}
