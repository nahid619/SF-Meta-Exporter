import JSZip from 'jszip'

const xml = value => String(value ?? '').replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]))

/** The settings file that belongs to a trigger. Only the status differs from what the org has. */
function triggerMeta({ Metadata, ApiVersion }, active) {
  const packages = (Metadata?.packageVersions || []).map(p =>
    `    <packageVersions>\n        <majorNumber>${xml(p.majorNumber)}</majorNumber>\n        <minorNumber>${xml(p.minorNumber)}</minorNumber>\n        <namespace>${xml(p.namespace)}</namespace>\n    </packageVersions>\n`
  ).join('')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<ApexTrigger xmlns="http://soap.sforce.com/2006/04/metadata">\n` +
    `    <apiVersion>${Number(Metadata?.apiVersion ?? ApiVersion).toFixed(1)}</apiVersion>\n${packages}` +
    `    <status>${active ? 'Active' : 'Inactive'}</status>\n</ApexTrigger>\n`
}

/**
 * Build the ZIP that Salesforce's Metadata API needs to switch triggers on or off.
 * The Tooling API cannot do this.
 *
 * @param {Array<{ record: object, active: boolean }>} triggers  record = ApexTrigger from the Tooling API
 */
export async function buildTriggerZip(triggers, apiVersion) {
  const zip = new JSZip()
  for (const { record, active } of triggers) {
    zip.file(`triggers/${record.Name}.trigger`, record.Body)
    zip.file(`triggers/${record.Name}.trigger-meta.xml`, triggerMeta(record, active))
  }
  zip.file('package.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<Package xmlns="http://soap.sforce.com/2006/04/metadata">\n    <types>\n` +
    triggers.map(({ record }) => `        <members>${xml(record.Name)}</members>\n`).join('') +
    `        <name>ApexTrigger</name>\n    </types>\n    <version>${apiVersion}</version>\n</Package>\n`)
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}
