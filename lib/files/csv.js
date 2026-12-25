/** CSV after RFC 4180: commas, quotes and new lines inside a cell are safe. */

const BOM = '\uFEFF' // tells Excel that the text is UTF-8, so Bangla and other scripts show correctly

const cell = value => {
  const text = value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export const csvLine = row => row.map(cell).join(',') + '\r\n'

/** @param {{ excel?: boolean }} [options] excel: add the mark that Excel needs for other scripts */
export function toCsv(headers, rows, { excel = false } = {}) {
  const parts = [excel ? BOM : '', csvLine(headers)]
  for (const row of rows) parts.push(csvLine(row))
  return parts.join('')
}

/** CSV text → array of rows, each an array of texts. */
export function parseCsv(text) {
  const rows = []
  const n    = text.length
  let i      = text.charCodeAt(0) === 0xfeff ? 1 : 0

  while (i < n) {
    const row = []

    while (i < n) {
      let value = ''
      if (text[i] === '"') {
        i++ // skip opening quote
        let from = i
        while (i < n) {
          if (text[i] !== '"') { i++; continue }
          value += text.slice(from, i)
          if (text[i + 1] === '"') { value += '"'; i += 2; from = i }
          else { from = -1; i++; break }
        }
        if (from >= 0) value += text.slice(from, i) // the closing quote is missing
      } else {
        const from = i
        while (i < n && text[i] !== ',' && text[i] !== '\r' && text[i] !== '\n') i++
        value = text.slice(from, i)
      }
      row.push(value)

      if (text[i] !== ',') break // end of this row
      i++
      if (i >= n) row.push('') // a comma at the very end still means one more empty cell
    }

    if (text[i] === '\r') i++
    if (text[i] === '\n') i++
    if (!(row.length === 1 && row[0] === '')) rows.push(row) // skip empty lines
  }

  return rows
}
