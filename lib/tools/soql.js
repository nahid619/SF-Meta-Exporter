/** Split "a, b(c, d), (SELECT …)" at the commas that are not inside brackets or quotes. */
function splitList(text) {
  const parts = []
  let depth = 0, from = 0, quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) { if (c === '\\') i++; else if (c === "'") quoted = false }
    else if (c === "'") quoted = true
    else if (c === '(') depth++
    else if (c === ')') depth--
    else if (c === ',' && !depth) { parts.push(text.slice(from, i)); from = i + 1 }
  }
  parts.push(text.slice(from))
  return parts.map(p => p.trim()).filter(Boolean)
}

/** The columns a query asks for, in the order they were written. Unknown forms are skipped. */
export function selectedColumns(soql) {
  const text = String(soql).replace(/\s+/g, ' ').trim()
  if (!/^select /i.test(text)) return []
  let depth = 0, end = -1
  for (let i = 7; i < text.length; i++) {
    if (text[i] === '(') depth++
    else if (text[i] === ')') depth--
    else if (!depth && /^ from /i.test(text.slice(i, i + 6))) { end = i; break }
  }
  if (end < 0) return []
  return splitList(text.slice(7, end)).flatMap(part => {
    if (/^\(\s*select /i.test(part)) return [part.match(/ from (\w+)/i)?.[1]].filter(Boolean)
    if (/^typeof /i.test(part)) return [part.split(' ')[1]]
    if (/^fields\s*\(/i.test(part)) return []
    const alias = part.match(/^\w+\s*\(.*\)\s+(\w+)$/)?.[1]
    if (alias) return [alias]
    return /^[\w.]+$/.test(part) ? [part] : []
  })
}

/** Salesforce's nested answer → flat lines: Account.Owner.Name gets its own column. */
export function flatten(record, prefix = '', out = {}) {
  for (const [key, value] of Object.entries(record)) {
    if (key === 'attributes') continue
    if (value && typeof value === 'object') {
      if (Array.isArray(value.records)) out[prefix + key] = JSON.stringify(value.records.map(r => flatten(r)))
      else if ('attributes' in value)   flatten(value, `${prefix}${key}.`, out)
      else                              out[prefix + key] = JSON.stringify(value)
    } else {
      out[prefix + key] = value
    }
  }
  return out
}

/**
 * Which columns to show. All records count, not only the first one: when the first Contact
 * has no Account, "Account.Name" must still be there.
 */
export function tableColumns(soql, rows) {
  const found = new Map() // small letters → the name as Salesforce writes it
  for (const row of rows) for (const key of Object.keys(row)) if (!found.has(key.toLowerCase())) found.set(key.toLowerCase(), key)
  const columns = []
  const take = key => { const name = found.get(key.toLowerCase()); if (name) { columns.push(name); found.delete(key.toLowerCase()) } return name }

  for (const wanted of selectedColumns(soql)) {
    if (take(wanted)) continue
    const inside = [...found.keys()].filter(k => k.startsWith(`${wanted.toLowerCase()}.`))
    if (inside.length) inside.forEach(take)
    else if (wanted.includes('.') && !columns.some(c => c.toLowerCase() === wanted.toLowerCase())) columns.push(wanted) // empty on every line
  }
  const parents = new Set(columns.filter(c => c.includes('.')).flatMap(c => c.split('.').slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join('.').toLowerCase())))
  // "Account: empty" is only there because this line has no Account
  for (const [low, name] of found) if (!parents.has(low)) columns.push(name)
  return columns
}

export function formatSoql(soql) {
  // Texts in quotes stay as they are
  return String(soql).trim().split(/('(?:[^'\\]|\\.)*')/).map((part, i) => i % 2 ? part : part
    .replace(/\s+/g, ' ')
    .replace(/ ?\b(FROM|WHERE|ORDER BY|GROUP BY|HAVING|LIMIT|OFFSET)\b/gi, (_, w) => `\n${w.toUpperCase()}`)
    .replace(/ ?\b(AND|OR)\b/gi, (_, w) => `\n  ${w.toUpperCase()}`)).join('').replace(/^\n/, '')
}
