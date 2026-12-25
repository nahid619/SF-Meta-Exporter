/** The last switch of each org is remembered in this browser, so it can be turned back. */
const KEY = 'sfmeta_switch_undo'

function readAll() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {} } catch { return {} }
}
function writeAll(all) {
  try { localStorage.setItem(KEY, JSON.stringify(all)) } catch { /* private window: no undo after a reload */ }
}

export function getUndo(instanceUrl) {
  const undo = readAll()[instanceUrl]
  return Array.isArray(undo?.items) && undo.items.length ? undo : null
}

/** items: how each changed item was before: { id, type, name, object, active, versionNumber } */
export function saveUndo(instanceUrl, items) {
  const undo = { date: Date.now(), items }
  writeAll({ ...readAll(), [instanceUrl]: undo })
  return undo
}

export function clearUndo(instanceUrl) {
  const all = readAll()
  delete all[instanceUrl]
  writeAll(all)
}
