/** Small helpers that all tools share. No browser or server code in here. */

export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const stop  = () => { clearTimeout(timer); reject(signal.reason) }
    const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve() }, ms)
    signal?.addEventListener('abort', stop, { once: true })
  })
}

export function chunk(items, size) {
  const out = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

/** Run work(item, index) for all items, a few at the same time. Results keep the order. */
export async function pool(items, size, work) {
  const results = new Array(items.length)
  let next = 0
  let failed = false
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length && !failed) {
      const i = next++
      try { results[i] = await work(items[i], i) }
      catch (err) { failed = true; throw err }
    }
  }))
  return results
}

/** These end the whole job. Every other problem belongs to one object or one file. */
export function isFatal(err) {
  return err?.name === 'AbortError' || ['LOGIN_ENDED', 'ORG_CHANGED'].includes(err?.code)
}

/** Text inside a SOQL '…'. */
export const quote  = text => `'${String(text).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
export const inList = values => `(${[...values].map(quote).join(',')})`
/** Text inside LIKE '%…%': % and _ are taken as they are written. */
export const like   = text => `'%${String(text).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/[%_]/g, '\\$&')}%'`

export const count  = (n, word, many = `${word}s`) => `${Number(n || 0).toLocaleString('en-US')} ${n === 1 ? word : many}`
export const yes    = value => (value ? 'Yes' : '')

/** 2026-12-25_11-28-05, in the person's own time zone */
export function timestamp(date = new Date()) {
  const p = n => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}_${p(date.getHours())}-${p(date.getMinutes())}-${p(date.getSeconds())}`
}

export function readableSize(bytes) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 ** 3)   return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}

// ── Object names and Ids ─────────────────────────────────────────────────────

/** Ids come with 15 or 18 characters; the first 15 are the same. */
export const id15 = id => String(id || '').slice(0, 15)

/** The 18-character form: three letters are added that say which letters are capitals. */
export function id18(id) {
  const short = id15(id)
  if (short.length < 15) return id
  const extra = [0, 5, 10].map(from => {
    let bits = 0
    for (let i = 0; i < 5; i++) if (/[A-Z]/.test(short[from + i])) bits |= 1 << i
    return 'ABCDEFGHIJKLMNOPQRSTUVWXYZ012345'[bits]
  })
  return short + extra.join('')
}

/**
 * Salesforce stores the object of a layout, trigger, custom field … as a name for standard
 * objects ("Account") but as an Id for custom objects ("01I…").
 * Returns object name → every value to search for.
 */
export async function tableKeys(client, objects) {
  const keys = new Map(objects.map(o => [o, [o]]))
  const rest = objects.filter(o => /__\w+$/.test(o))
  for (const part of chunk(rest, 100)) {
    for (const r of await client.tooling(`SELECT DurableId, QualifiedApiName FROM EntityDefinition WHERE QualifiedApiName IN ${inList(part)}`)) {
      if (r.DurableId && r.DurableId !== r.QualifiedApiName) keys.get(r.QualifiedApiName)?.push(id15(r.DurableId), id18(r.DurableId))
    }
  }
  return keys
}

/** The other way round: a function that turns "Account" or "01I…" into the object's name. */
export async function tableNames(client, values) {
  const ids   = [...new Set(values.filter(v => /^01I\w{12}(\w{3})?$/.test(v || '')).map(id15))]
  const names = new Map()
  for (const part of chunk(ids, 100)) {
    for (const r of await client.tooling(`SELECT DurableId, QualifiedApiName FROM EntityDefinition WHERE DurableId IN ${inList(part.flatMap(id => [id, id18(id)]))}`)) {
      names.set(id15(r.DurableId), r.QualifiedApiName)
    }
  }
  return value => names.get(id15(value)) || value || ''
}

/** ns__Name__c from the separate parts the Tooling API gives. */
export const customName = (r, ending = '__c') => `${r.NamespacePrefix ? `${r.NamespacePrefix}__` : ''}${r.DeveloperName}${ending}`
