import { count, isFatal, pool, timestamp } from '../sf/util.js'
import { EXCEL_TYPE } from '../files/excel.js'
import { toCsv } from '../files/csv.js'
import { safeFileName, uniquePath } from '../files/names.js'
import { ZipMaker } from '../files/zip.js'

export const ROW_LIMIT = 2000 // Salesforce stops each report run of the API here

export async function listReports(client) {
  const list = await client.query('SELECT Id, Name, FolderName, Format, Description, LastRunDate FROM Report ORDER BY FolderName ASC NULLS LAST, Name ASC')
  return list.map(r => ({ id: r.Id, name: r.Name, folder: r.FolderName || 'Unfiled reports', format: r.Format || 'Tabular', lastRun: r.LastRunDate }))
}

function cellValue({ label, value } = {}, type) {
  if (value == null) return ''
  if (['currency', 'double', 'int', 'long', 'percent'].includes(type)) return typeof value === 'object' ? value.amount ?? '' : value
  if (type === 'boolean') return value === true ? 'true' : 'false'
  return label ?? String(value)
}

/**
 * Salesforce's report data as a plain table. The API has no CSV, only JSON and Excel.
 * Each line gets its groups in front, so nothing of a summary or matrix report is lost.
 */
export function reportTable(data) {
  const meta = data.reportMetadata || {}, more = data.reportExtendedMetadata || {}
  if (meta.reportFormat === 'MULTI_BLOCK' || data.multiBlock) throw new Error('Joined reports can only be exported as Excel.')

  const groupLabel = g => more.groupingColumnInfo?.[g.name]?.label || g.name
  const down   = meta.groupingsDown || [], across = meta.groupingsAcross || []
  // All paths of a group tree in order: [{ key: '0_1', labels: ['Bangladesh', 'Won'] }]
  const paths = (tree, depth) => {
    const out = []
    const walk = (groups, labels) => groups.forEach(g => {
      const path = [...labels, g.label]
      if (g.groupings?.length) walk(g.groupings, path)
      else if (path.length === depth) out.push({ key: g.key, labels: path })
    })
    walk(tree?.groupings || [], [])
    return depth ? out : [{ key: 'T', labels: [] }]
  }
  const rowsOf = d => {
    const out = []
    for (const r of paths(data.groupingsDown, down.length)) for (const c of paths(data.groupingsAcross, across.length)) {
      const facts = data.factMap?.[`${r.key}!${c.key}`]
      if (facts) out.push(...d([...r.labels, ...c.labels], facts))
    }
    return out
  }

  const groups  = [...down, ...across].map(groupLabel)
  const columns = (meta.detailColumns || []).map(name => ({ name, ...more.detailColumnInfo?.[name] }))
  const cut     = data.allData === false

  if (data.hasDetailRows !== false && columns.length) {
    const rows = rowsOf((labels, facts) => (facts.rows || []).map(row => [...labels, ...row.dataCells.map((cell, i) => cellValue(cell, columns[i]?.dataType))]))
    return { headers: [...groups, ...columns.map(c => c.label || c.name)], rows, cut }
  }
  const sums = (meta.aggregates || []).map(name => ({ name, ...more.aggregateColumnInfo?.[name] }))
  const rows = rowsOf((labels, facts) => [[...labels, ...(facts.aggregates || []).map((cell, i) => cellValue(cell, sums[i]?.dataType))]])
  return { headers: [...groups, ...sums.map(s => s.label || s.name)], rows, cut }
}

/** How many lines an Excel report has. 2,000 or more means that Salesforce may have cut it. */
async function excelLines(data) {
  try {
    const JSZip = (await import('jszip')).default
    const zip   = await JSZip.loadAsync(data)
    const xml   = await zip.file(/xl\/worksheets\/sheet1\.xml$/)[0].async('string')
    return (xml.match(/<row[ >]/g) || []).length
  } catch { return 0 }
}

/** @param {{ reports: Array<{ id, name, folder }>, format: 'excel'|'csv' }} options */
export async function exportReports(job, { reports, format }) {
  const { client } = job
  const used = new Set(), files = [], cut = []
  let done = 0, bad = 0

  await pool(reports, 4, async report => {
    try {
      let data, lines
      if (format === 'csv') {
        const table = reportTable(await client.reportJson(report.id))
        data = toCsv(table.headers, table.rows, { excel: true })
        lines = table.rows.length
        if (table.cut || lines >= ROW_LIMIT) cut.push(report.name)
      } else {
        data = await client.reportExcel(report.id)
        if (data[0] !== 0x50 || data[1] !== 0x4b) throw new Error('Salesforce did not send an Excel file for this report.')
        lines = await excelLines(data)
        if (lines >= ROW_LIMIT) cut.push(report.name)
      }
      files.push({ report, data })
      job.log('success', `${report.name}${format === 'csv' ? `: ${count(lines, 'row')}` : ''}`)
    } catch (err) {
      if (isFatal(err)) throw err
      bad++
      job.log('error', `${report.name}: ${err.message}`)
    }
    done++
    job.progress((done / reports.length) * 92, `${done} of ${count(reports.length, 'report')}`)
  })

  if (!files.length) return { tone: 'bad', title: 'No report could be exported', numbers: [], notes: ['The details below say why.'] }
  const ending = format === 'csv' ? '.csv' : '.xlsx'
  if (files.length === 1) {
    job.file({ name: safeFileName(files[0].report.name, `_${timestamp()}${ending}`), data: files[0].data, type: format === 'csv' ? 'text/csv' : EXCEL_TYPE })
  } else {
    const zip = new ZipMaker(`Reports_Export_${timestamp()}`, { onPart: job.file })
    for (const { report, data } of files) await zip.add(uniquePath(used, `${safeFileName(report.folder)}/${safeFileName(report.name, ending)}`), data)
    await zip.finish()
  }

  if (cut.length) job.log('warn', `Probably not complete (more than ${ROW_LIMIT.toLocaleString()} rows): ${cut.join(', ')}`)
  return {
    tone:    bad || cut.length ? 'warn' : 'good',
    title:   bad ? `${count(bad, 'report')} could not be exported` : cut.length ? 'Ready, but some reports are probably cut off' : files.length === 1 ? 'Your report is ready' : 'Your reports are ready',
    numbers: [['Reports', files.length], ['Failed', bad]],
    notes: cut.length ? [
      `Salesforce gives at most ${ROW_LIMIT.toLocaleString()} rows per report here. These reached that limit: ${cut.slice(0, 10).join(', ')}${cut.length > 10 ? ', …' : ''}.`,
      'To get all rows, add a filter to the report (for example one month at a time) or use the SOQL Runner.',
    ] : [],
  }
}
