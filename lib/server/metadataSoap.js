/**
 * The two calls of Salesforce's Metadata API that only exist as SOAP:
 * describeMetadata (which types exist) and listMetadata (which items a type has).
 */

import { SalesforceError } from '@/lib/server/salesforce'

const escape   = text => String(text).replace(/[<>&"']/g, c => `&#${c.charCodeAt(0)};`)
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const unescape = text => text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, dec, hex, name) =>
  dec ? String.fromCodePoint(+dec) : hex ? String.fromCodePoint(parseInt(hex, 16)) : ENTITIES[name] ?? all)

/** All texts between <name>…</name>. The answers are flat, so no XML library is needed. */
export function tags(xml, name) {
  const out = []
  const re  = new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'g')
  for (let m; (m = re.exec(xml));) out.push(m[1])
  return out
}
export const tag = (xml, name) => unescape(tags(xml, name)[0] ?? '')

export async function metadataSoap(session, body) {
  const res = await fetch(`${session.instanceUrl}/services/Soap/m/${session.apiVersion}`, {
    method:   'POST',
    headers:  { 'Content-Type': 'text/xml; charset=UTF-8', SOAPAction: '""' },
    redirect: 'manual',
    signal:   AbortSignal.timeout(110_000),
    body:
      `<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:met="http://soap.sforce.com/2006/04/metadata">` +
      `<soapenv:Header><met:SessionHeader><met:sessionId>${escape(session.accessToken)}</met:sessionId></met:SessionHeader></soapenv:Header>` +
      `<soapenv:Body>${body}</soapenv:Body></soapenv:Envelope>`,
  })
  const xml = await res.text()
  if (!res.ok || /<(?:\w+:)?Fault>/.test(xml)) {
    const message = tag(xml, 'faultstring') || `Salesforce answered with HTTP ${res.status}`
    if (res.status === 401 || /INVALID_SESSION_ID/.test(xml)) {
      throw new SalesforceError('Your Salesforce login has ended.', { status: 401, code: 'SESSION_EXPIRED' })
    }
    throw new SalesforceError(message.replace(/^\w+:\s*/, ''), { status: 400 })
  }
  return xml
}

export async function describeMetadata(session) {
  const xml = await metadataSoap(session, `<met:describeMetadata><met:asOfVersion>${session.apiVersion}</met:asOfVersion></met:describeMetadata>`)
  return tags(xml, 'metadataObjects').map(block => ({
    name:     tag(block, 'xmlName'),
    inFolder: tag(block, 'inFolder') === 'true',
    children: tags(block, 'childXmlNames').map(unescape),
  })).sort((a, b) => a.name.localeCompare(b.name))
}

/** Salesforce allows three questions per call. */
export async function listMetadata(session, queries) {
  const xml = await metadataSoap(session,
    `<met:listMetadata>${queries.map(q =>
      `<met:queries>${q.folder ? `<met:folder>${escape(q.folder)}</met:folder>` : ''}<met:type>${escape(q.type)}</met:type></met:queries>`
    ).join('')}<met:asOfVersion>${session.apiVersion}</met:asOfVersion></met:listMetadata>`)
  return tags(xml, 'result').map(block => ({
    type:      tag(block, 'type'),
    fullName:  tag(block, 'fullName'),
    namespace: tag(block, 'namespacePrefix'),
    state:     tag(block, 'manageableState'),
    changed:   tag(block, 'lastModifiedDate'),
    changedBy: tag(block, 'lastModifiedByName'),
  }))
}
