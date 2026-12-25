import { count, isFatal, pool, readableSize, timestamp } from '../sf/util.js'
import { toCsv } from '../files/csv.js'
import { safeFileName, uniquePath } from '../files/names.js'
import { ZipMaker } from '../files/zip.js'

const HEADERS = [
  'Id', 'Name', 'ParentId', 'ParentType', 'ParentName', 'ContentType', 'BodyLength (Bytes)', 'IsPrivate', 'Description', 'OwnerId', 'OwnerName',
  'CreatedById', 'CreatedDate', 'LastModifiedById', 'LastModifiedDate', 'PathInZip', 'DownloadStatus', 'FailureReason',
]

/** "Invoice.pdf" + Id → "Invoice_00P….pdf" */
export function attachmentName(name, id) {
  const [, base, ext = ''] = String(name || '').match(/^(.+?)(\.[A-Za-z0-9]{1,10})?$/s) || [null, name]
  return safeFileName(base, `_${id}${ext}`)
}

/** @param {{ objects: string[], atOnce: number }} options */
export async function downloadAttachments(job, { objects, atOnce }) {
  const { client } = job
  const zip  = new ZipMaker(`Attachment_Export_${timestamp()}`, { onPart: job.file, compress: false })
  const used = new Set(), manifest = []
  const table = objects.map(object => ({ object, found: null, ok: 0, bad: 0, bytes: 0, problem: '' }))
  const show  = () => job.show({ table: { headers: ['Object', 'Found', 'Downloaded', 'Failed', 'Size'], rows: table.map(t => [t.object, t.problem || (t.found ?? '…'), t.ok, t.bad, readableSize(t.bytes)]) } })

  for (const [i, line] of table.entries()) {
    const { object } = line
    const base = (i / objects.length) * 94
    job.progress(base, `Looking for attachments of ${object}`)
    show()
    let list
    try {
      list = await client.query(
        `SELECT Id, Name, ParentId, Parent.Type, Parent.Name, ContentType, BodyLength, IsPrivate, Description, OwnerId, Owner.Name, CreatedById, CreatedDate, LastModifiedById, LastModifiedDate ` +
        `FROM Attachment WHERE Parent.Type = '${object}' ORDER BY CreatedDate DESC`)
    } catch (err) {
      if (isFatal(err)) throw err
      line.found = 0; line.problem = 'Not possible'
      job.log('error', `${object}: ${err.message}`)
      continue
    }
    line.found = list.length
    job.log('info', `${object}: ${count(list.length, 'attachment')}`)

    let done = 0
    await pool(list, atOnce, async a => {
      const path = uniquePath(used, `Attachments/${attachmentName(a.Name, a.Id)}`)
      let problem = ''
      try {
        const data = await client.file('attachment', a.Id)
        line.bytes += data.length
        await zip.add(path, data)
        line.ok++
      } catch (err) {
        if (isFatal(err)) throw err
        problem = err.message
        line.bad++
        job.log('error', `${a.Name}: ${err.message}`)
      }
      done++
      job.progress(base + (done / list.length) * (94 / objects.length), `${object}: ${done.toLocaleString()} of ${count(list.length, 'attachment')}`)
      show()
      manifest.push([
        a.Id, a.Name, a.ParentId, a.Parent?.Type || object, a.Parent?.Name || '', a.ContentType || '', a.BodyLength || 0, a.IsPrivate ? 'TRUE' : 'FALSE', a.Description || '',
        a.OwnerId || '', a.Owner?.Name || '', a.CreatedById, a.CreatedDate, a.LastModifiedById, a.LastModifiedDate, path, problem ? 'Failed' : 'Success', problem,
      ])
    })
  }
  show()

  const sum = key => table.reduce((n, t) => n + t[key], 0)
  if (!manifest.length) {
    const problem = table.some(t => t.problem)
    return { tone: problem ? 'bad' : 'warn', title: problem ? 'The attachments could not be read' : 'No attachments found', numbers: [], notes: ['Newer orgs keep files in Salesforce Files. Try the page "Files".'] }
  }
  await zip.add('attachment_manifest.csv', toCsv(HEADERS, manifest))
  job.progress(97, 'Making the ZIP')
  await zip.finish()

  const bad = sum('bad'), notRead = table.filter(t => t.problem).length
  return {
    tone:    bad || notRead ? 'warn' : 'good',
    title:   bad ? `${count(bad, 'attachment')} could not be downloaded` : notRead ? `Finished, but ${count(notRead, 'object')} could not be read` : 'Your attachments are ready',
    numbers: [['Downloaded', sum('ok')], ['Failed', bad], ['Size', readableSize(sum('bytes'))]],
    notes:   ['attachment_manifest.csv in the ZIP lists every attachment and its record.'],
  }
}
