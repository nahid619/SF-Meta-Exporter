/**
 * OrgClient — how the browser talks to a Salesforce org.
 *
 * Every tool uses this one class, so these things work the same everywhere:
 *   - results that come in pages are always read to the end
 *   - short Salesforce or network problems are tried again automatically
 *   - an ended login is renewed once, then the step is repeated
 *   - nothing runs against a different org than the one the page was opened with
 *
 * It has no imports from Next.js, so the automatic tests can use it too.
 */

import { sleep } from './util.js'

const WAITS_MS       = [1000, 3000, 8000]
const TRY_AGAIN      = new Set([429, 502, 503, 504])
const TRY_AGAIN_CODE = new Set(['SERVER_UNAVAILABLE', 'NETWORK', 'TIMEOUT'])

export class OrgError extends Error {
  constructor(message, code = 'ERROR', status = 0) {
    super(message)
    this.code   = code
    this.status = status
  }
}

/** Renew the login one at a time, also across browser tabs. */
let renewing = {}
export function renewLogin(slot = 'a', doFetch = (...args) => fetch(...args)) {
  renewing[slot] ??= (async () => {
    const renew = async () => {
      const res  = await doFetch('/api/auth/refresh', { method: 'POST', headers: { 'x-org': slot } })
      const data = await res.json().catch(() => ({}))
      if (res.ok) return true
      if (data.code === 'LOGIN_ENDED') return false
      throw new OrgError(data.error || 'Could not check your login.', 'NETWORK', res.status)
    }
    const locks = globalThis.navigator?.locks
    return locks ? locks.request(`sfmeta-login-${slot}`, renew) : renew()
  })().finally(() => { delete renewing[slot] })
  return renewing[slot]
}

function loginEnded(slot) {
  globalThis.dispatchEvent?.(new CustomEvent('sfmeta:login-ended', { detail: { slot } }))
  return new OrgError('Your Salesforce login has ended. Log in again, then start once more.', 'LOGIN_ENDED', 401)
}

export class OrgClient {
  /**
   * @param {object}      o
   * @param {string}      o.instanceUrl  the org this page was opened with
   * @param {'a'|'b'}     [o.slot]       'b' = the second org of Compare
   * @param {AbortSignal} [o.signal]     Cancel
   * @param {(text: string) => void} [o.onRetry]  told before a step is tried again
   */
  constructor({ instanceUrl, slot = 'a', signal, onRetry, doFetch, waits = WAITS_MS }) {
    this.instanceUrl = instanceUrl
    this.slot        = slot
    this.signal      = signal
    this.onRetry     = onRetry
    this.waits       = waits
    this.doFetch     = doFetch || ((...args) => fetch(...args))
    this.describes   = new Map()
    this.usage       = null // { used, total } — daily API requests of the org
  }

  /** The same org, but with another Cancel signal. */
  with(options) {
    const copy = new OrgClient({ ...this, ...options })
    copy.describes = this.describes
    return copy
  }

  /**
   * One step.
   * @param {object} o
   * @param {'json'|'bytes'} [o.as]
   * @param {boolean} [o.write]  a change in Salesforce: only repeated when Salesforce
   *   clearly refused it, never when the answer got lost (it could happen twice)
   */
  async call(path, { method = 'GET', body, as = 'json', write = false } = {}) {
    let renewed = false
    for (let attempt = 0; ; attempt++) {
      this.signal?.throwIfAborted()
      let problem
      try {
        const res = await this.doFetch(path, {
          method,
          cache:   'no-store',
          headers: { 'x-org': this.slot, 'x-instance': this.instanceUrl, ...(body ? { 'Content-Type': 'application/json' } : {}) },
          body:    body ? JSON.stringify(body) : undefined,
          // A change that is on its way is never cut off, so its result is always known.
          signal:  write ? undefined : this.signal,
        })
        if (res.ok) {
          const usage = res.headers.get('x-api-usage')?.split('/')
          if (usage) this.usage = { used: +usage[0], total: +usage[1] }
          return as === 'bytes' ? new Uint8Array(await res.arrayBuffer()) : await res.json()
        }
        const data = await res.json().catch(() => ({}))
        problem = new OrgError(data.error || `The server answered with HTTP ${res.status}.`, data.code || 'ERROR', res.status)
        problem.refused = !!data.refused
      } catch (err) {
        if (err?.name === 'AbortError') throw err
        this.signal?.throwIfAborted()
        problem = new OrgError('The connection was lost.', 'NETWORK')
      }

      if (problem.code === 'NOT_LOGGED_IN') throw loginEnded(this.slot)
      if (problem.code === 'SESSION_EXPIRED') {
        if (!renewed && await renewLogin(this.slot, this.doFetch)) { renewed = true; attempt--; continue }
        throw loginEnded(this.slot)
      }

      const canRepeat = TRY_AGAIN.has(problem.status) || TRY_AGAIN_CODE.has(problem.code)
      if (!canRepeat || (write && !problem.refused) || attempt >= this.waits.length) {
        if (write && canRepeat && !problem.refused) problem.code = 'UNCERTAIN'
        throw problem
      }
      this.onRetry?.(`${problem.message} Trying again…`)
      await sleep(this.waits[attempt], this.signal)
    }
  }

  // ── Reading ────────────────────────────────────────────────────────────────

  /** One page. Go on with page.nextRecordsUrl until it is empty. */
  async queryPage(soql, { tooling = false, next } = {}) {
    return this.call('/api/sf/query', { method: 'POST', body: next ? { next } : { soql, tooling } })
  }

  /** All records of a query. onPage(count, total) is called after each page. */
  async query(soql, { tooling = false, onPage } = {}) {
    const records = []
    let page = await this.queryPage(soql, { tooling })
    for (;;) {
      for (const r of page.records || []) records.push(r)
      onPage?.(records.length, page.totalSize)
      if (!page.nextRecordsUrl) return records
      page = await this.queryPage(null, { next: page.nextRecordsUrl })
    }
  }

  tooling(soql, options) { return this.query(soql, { ...options, tooling: true }) }

  /** One Tooling record with its Metadata. */
  record(type, id) { return this.call(`/api/sf/record?type=${type}&id=${id}`) }

  /** Fields and settings of an object (remembered while the page is open). */
  describe(object) {
    if (!this.describes.has(object)) {
      const answer = this.call(`/api/sf/describe?object=${encodeURIComponent(object)}`)
      this.describes.set(object, answer)
      answer.catch(() => this.describes.delete(object))
    }
    return this.describes.get(object)
  }

  async objects() { return (await this.call('/api/sf/objects')).objects }
  file(kind, id)  { return this.call(`/api/sf/file?kind=${kind}&id=${id}`, { as: 'bytes' }) }
  limits()        { return this.call('/api/sf/limits') }
  compile()       { return this.call('/api/sf/compile', { method: 'POST' }) }
  reportExcel(id) { return this.call(`/api/sf/report?id=${id}&format=excel`, { as: 'bytes' }) }
  reportJson(id)  { return this.call(`/api/sf/report?id=${id}&format=json`) }

  async metadataTypes()       { return (await this.call('/api/sf/metadata', { method: 'POST', body: { op: 'describe' } })).types }
  async metadataList(queries) { return (await this.call('/api/sf/metadata', { method: 'POST', body: { op: 'list', queries } })).items }

  // ── Changing ───────────────────────────────────────────────────────────────

  insert(object, records) { return this.call('/api/sf/collections', { method: 'POST', write: true, body: { op: 'insert', object, records } }) }
  update(object, records) { return this.call('/api/sf/collections', { method: 'POST', write: true, body: { op: 'update', object, records } }) }
  switchItem(change)      { return this.call('/api/sf/switch', { method: 'POST', write: true, body: change }) }
  startDeploy(triggers)   { return this.call('/api/sf/deploy', { method: 'POST', write: true, body: { triggers } }) }
  deployState(id)         { return this.call(`/api/sf/deploy?id=${id}`) }
  cancelDeploy(id)        { return this.call(`/api/sf/deploy?id=${id}`, { method: 'DELETE', write: true }) }
}
