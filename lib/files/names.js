const bytes = text => new TextEncoder().encode(text).length

/**
 * A file name that works on Windows, Mac and Linux.
 * `ending` (Id, version, ".pdf") always stays complete: only the title is shortened.
 * Bangla and other scripts need up to 4 bytes per letter, so bytes are counted, not letters.
 */
export function safeFileName(title, ending = '', maxBytes = 180) {
  const clean = text => String(text ?? '').replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, '_')
  const tail  = clean(ending)
  let base    = clean(title).replace(/\s+/g, ' ').trim() || 'untitled'
  if (bytes(base) + bytes(tail) > maxBytes) {
    const letters = [...base]
    while (letters.length > 1 && bytes(letters.join('')) + bytes(tail) > maxBytes) letters.pop()
    base = letters.join('').trim()
  }
  // Windows does not allow a dot or space at the end, or names like "CON"
  const name = (base + tail).replace(/[. ]+$/, '') || 'untitled'
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) ? `_${name}` : name
}

/** "Sales/Pipeline.xlsx" the second time becomes "Sales/Pipeline (2).xlsx". */
export function uniquePath(used, path) {
  const dot  = path.lastIndexOf('.')
  const cut  = dot > path.lastIndexOf('/') + 1 ? dot : path.length
  let result = path
  for (let i = 2; used.has(result.toLowerCase()); i++) result = `${path.slice(0, cut)} (${i})${path.slice(cut)}`
  used.add(result.toLowerCase())
  return result
}
