/** The objects someone chose last, per org, so they do not have to be searched again on the next page. */
const KEY = 'sfmeta_last_objects'

function readAll() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {} } catch { return {} }
}

export function getLastObjects(instanceUrl) {
  const list = readAll()[instanceUrl]
  return Array.isArray(list) ? list.filter(n => typeof n === 'string') : []
}

export function saveLastObjects(instanceUrl, names) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...readAll(), [instanceUrl]: names })) } catch { /* no storage: nothing to remember */ }
}
