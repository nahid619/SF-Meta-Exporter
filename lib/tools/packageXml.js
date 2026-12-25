import { chunk, count, isFatal } from '../sf/util.js'

// These types keep their items in folders. The folder list has its own type name.
const FOLDER_TYPES = { Report: 'ReportFolder', Dashboard: 'DashboardFolder', Document: 'DocumentFolder', EmailTemplate: 'EmailFolder' }

export const COMMON_TYPES = ['CustomObject', 'CustomField', 'Layout', 'ApexClass', 'ApexTrigger', 'Flow', 'PermissionSet', 'LightningComponentBundle', 'FlexiPage', 'ValidationRule', 'RecordType', 'CustomTab', 'CustomApplication', 'EmailTemplate', 'Report']

/** All types of the org. Parts of an object, like CustomField, count as their own type. */
export async function loadTypes(client) {
  const types = new Map()
  for (const t of await client.metadataTypes()) {
    types.set(t.name, { name: t.name, inFolder: t.inFolder })
    for (const child of t.children) if (child && !types.has(child)) types.set(child, { name: child, inFolder: false })
  }
  return [...types.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** @returns {Promise<{ items, problems: string[] }>} */
export async function loadItems(job, type) {
  const { client } = job
  const problems = []
  let list
  if (type.inFolder && FOLDER_TYPES[type.name]) {
    const folders = await client.metadataList([{ type: FOLDER_TYPES[type.name] }])
    list = folders.map(f => ({ ...f, isFolder: true }))
    const parts = chunk(folders, 3)
    for (const [i, part] of parts.entries()) {
      job.progress((i / parts.length) * 100, `${type.name}: folder ${i * 3 + 1} of ${folders.length}`)
      try { list.push(...await client.metadataList(part.map(f => ({ type: type.name, folder: f.fullName })))) }
      catch (err) { if (isFatal(err)) throw err; problems.push(`Folder ${part.map(f => f.fullName).join(', ')}: ${err.message}`) }
    }
  } else {
    list = await client.metadataList([{ type: type.name }])
  }
  const seen = new Set()
  const items = list.filter(i => i.fullName && !seen.has(i.fullName) && seen.add(i.fullName))
    // state "installed…" = part of an installed package that you cannot change
    .map(i => ({ name: i.fullName, managed: /^installed(?!Editable)/.test(i.state) || (!!i.namespace && !/Editable$/.test(i.state)), changed: i.changed, by: i.changedBy }))
    .sort((a, b) => a.name.localeCompare(b.name))
  return { items, problems }
}

const xml = text => String(text).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]))

/** @param {Map<string, Set<string>>} chosen  type → item names, or '*' for all */
export function packageXml(chosen, apiVersion) {
  const types = [...chosen].filter(([, names]) => names.size).sort(([a], [b]) => a.localeCompare(b))
  return `<?xml version="1.0" encoding="UTF-8"?>\n<Package xmlns="http://soap.sforce.com/2006/04/metadata">\n` +
    types.map(([type, names]) => `    <types>\n${(names.has('*') ? ['*'] : [...names].sort()).map(n => `        <members>${xml(n)}</members>\n`).join('')}        <name>${xml(type)}</name>\n    </types>\n`).join('') +
    `    <version>${apiVersion}</version>\n</Package>\n`
}

export const chosenText = chosen => {
  const types = [...chosen.values()].filter(n => n.size)
  return types.length ? `${count(types.reduce((n, s) => n + s.size, 0), 'item')} in ${count(types.length, 'type')}` : 'Nothing chosen yet'
}
