/**
 * Excel files. The library is large, so it is only loaded when a file is made.
 */

const MAX_CELL = 32_767     // Excel refuses longer texts
const MAX_ROWS = 1_000_000  // Excel allows 1,048,576 rows on a sheet
const PLAIN_AFTER = 30_000  // more rows than this: no cell styles, to stay fast
const CUT = '… (cut: Excel allows 32,767 characters)'

export const EXCEL_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

const fill = rgb => ({ patternType: 'solid', fgColor: { rgb } })
const STYLES = {
  title:  { fill: fill('0176D3'), font: { bold: true, color: { rgb: 'FFFFFF' }, sz: 13 }, alignment: { vertical: 'center' } },
  note:   { fill: fill('1C4587'), font: { color: { rgb: 'FFFFFF' }, sz: 10 }, alignment: { vertical: 'center' } },
  header: { fill: fill('0176D3'), font: { bold: true, color: { rgb: 'FFFFFF' }, sz: 11 }, alignment: { vertical: 'center' } },
  cell:   { font: { sz: 10 }, alignment: { vertical: 'top', wrapText: true } },
  label:  { font: { bold: true, sz: 10 }, alignment: { vertical: 'top' } },
}

const safeValue = value => {
  if (value == null) return ''
  if (typeof value === 'number' || typeof value === 'boolean') return value
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value)
  return text.length > MAX_CELL ? text.slice(0, MAX_CELL - CUT.length) + CUT : text
}

/** Excel: at most 31 characters, some characters not allowed, no name twice (capitals do not count). */
export function sheetName(name, used) {
  const base = String(name || 'Sheet').replace(/[/\\?*[\]:']/g, '_').slice(0, 31) || 'Sheet'
  let safe = base
  for (let i = 2; used.has(safe.toLowerCase()); i++) safe = `${base.slice(0, 31 - String(i).length - 1)}_${i}`
  used.add(safe.toLowerCase())
  return safe
}

/**
 * @param {Array<{ name, title?, note?, headers: string[], rows: any[][] }>} sheets
 * @param {{ summary?: Array<[string, any]> }} [options] summary: first sheet with label / value lines
 * @returns {Promise<Uint8Array>}
 */
export async function toExcel(sheets, { summary } = {}) {
  const XLSX = (await import('xlsx-js-style')).default
  const book = XLSX.utils.book_new()
  const used = new Set()
  const at   = (r, c) => XLSX.utils.encode_cell({ r, c })

  for (const { name, title, note, headers, rows } of sheets) {
    const pages = Math.max(1, Math.ceil(rows.length / MAX_ROWS))
    for (let page = 0; page < pages; page++) {
      const part  = pages === 1 ? rows : rows.slice(page * MAX_ROWS, (page + 1) * MAX_ROWS)
      const top   = [title, note].filter(Boolean)
      const sheet = XLSX.utils.aoa_to_sheet([...top.map(t => [t]), headers, ...part.map(row => row.map(safeValue))])
      const last  = Math.max(0, headers.length - 1)

      top.forEach((text, r) => {
        for (let c = 0; c <= last; c++) (sheet[at(r, c)] ??= { t: 's', v: ' ' }).s = text === title ? STYLES.title : STYLES.note
      })
      sheet['!merges'] = last ? top.map((_, r) => ({ s: { r, c: 0 }, e: { r, c: last } })) : []
      headers.forEach((_, c) => { if (sheet[at(top.length, c)]) sheet[at(top.length, c)].s = STYLES.header })
      if (part.length <= PLAIN_AFTER) {
        part.forEach((row, r) => row.forEach((_, c) => {
          const cell = sheet[at(r + top.length + 1, c)]
          if (cell) cell.s = STYLES.cell
        }))
      }

      const sample = part.slice(0, 300)
      sheet['!cols'] = headers.map((h, c) => {
        const longest = sample.reduce((max, row) => Math.max(max, String(row[c] ?? '').split('\n', 1)[0].length), String(h).length)
        return { wch: Math.min(Math.max(longest + 3, 9), 60) }
      })
      sheet['!autofilter'] = { ref: `${at(top.length, 0)}:${at(top.length + part.length, last)}` }
      XLSX.utils.book_append_sheet(book, sheet, sheetName(pages === 1 ? name : `${name} ${page + 1}`, used))
    }
  }

  if (summary) {
    const sheet = XLSX.utils.aoa_to_sheet(summary.map(row => row.map(safeValue)))
    summary.forEach((_, r) => {
      if (sheet[at(r, 0)]) sheet[at(r, 0)].s = STYLES.label
      if (sheet[at(r, 1)]) sheet[at(r, 1)].s = STYLES.cell
    })
    sheet['!cols'] = [{ wch: 34 }, { wch: 80 }]
    XLSX.utils.book_append_sheet(book, sheet, sheetName('Summary', used))
  }

  return new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx', compression: true }))
}
