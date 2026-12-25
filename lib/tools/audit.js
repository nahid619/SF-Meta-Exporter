import { count, timestamp } from '../sf/util.js'
import { EXCEL_TYPE, toExcel } from '../files/excel.js'

const MAX = 20_000

/** Changes that people made in Setup. Salesforce keeps about 180 days. */
export async function loadSetupChanges(job, { days }) {
  const from = new Date(Date.now() - days * 86_400_000).toISOString().replace(/\.\d+Z$/, 'Z')
  const list = await job.client.query(
    `SELECT Id, CreatedDate, CreatedBy.Name, CreatedBy.Username, Section, Display, DelegateUser, ResponsibleNamespacePrefix FROM SetupAuditTrail WHERE CreatedDate >= ${from} ORDER BY CreatedDate DESC LIMIT ${MAX}`,
    { onPage: (n, of) => job.progress(Math.min(99, (n / Math.max(1, of)) * 100), `${count(n, 'change')} loaded`) })
  return {
    cut: list.length >= MAX,
    items: list.map(r => ({
      id: r.Id, date: r.CreatedDate, who: r.CreatedBy?.Name || 'Salesforce', username: r.CreatedBy?.Username || '',
      section: r.Section || 'Other', what: r.Display || '', by: r.DelegateUser || '', package: r.ResponsibleNamespacePrefix || '',
    })),
  }
}

export async function setupChangesFile(items, org) {
  return {
    name: `setup_changes_${timestamp()}.xlsx`, type: EXCEL_TYPE,
    data: await toExcel([{
      name: 'Setup Changes', title: `Setup changes in ${org}`, note: count(items.length, 'change'),
      headers: ['Date', 'Who', 'Username', 'Section', 'What changed', 'Logged in as this user', 'Package'],
      rows: items.map(i => [new Date(i.date).toLocaleString(), i.who, i.username, i.section, i.what, i.by, i.package]),
    }]),
  }
}
