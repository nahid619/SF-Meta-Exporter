/** The class that every tool uses to talk to Salesforce, and the small helpers. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { OrgClient } from '../lib/sf/client.js'
import { id15, id18, like, pool, quote } from '../lib/sf/util.js'
import { parseCsv, toCsv } from '../lib/files/csv.js'
import { safeFileName, uniquePath } from '../lib/files/names.js'
import { flatten, formatSoql, selectedColumns, tableColumns } from '../lib/tools/soql.js'

const answer = (status, body, headers) => new Response(JSON.stringify(body), { status, headers })
/** A client that gets these answers one after the other. */
function client(answers, options) {
  const calls = []
  const doFetch = async (path, init) => {
    calls.push([init?.method, path, init?.body && JSON.parse(init.body)])
    const next = answers.shift()
    if (next instanceof Error) throw next
    return next
  }
  return { calls, org: new OrgClient({ instanceUrl: 'https://a.my.salesforce.com', doFetch, waits: [1, 1, 1], ...options }) }
}

test('reads all pages', async () => {
  const { org, calls } = client([answer(200, { records: [{ a: 1 }], totalSize: 2, nextRecordsUrl: '/n' }), answer(200, { records: [{ a: 2 }], totalSize: 2 })])
  assert.deepEqual(await org.query('SELECT a FROM b'), [{ a: 1 }, { a: 2 }])
  assert.deepEqual(calls[1][2], { next: '/n' })
})

test('tries short problems again, but not mistakes', async () => {
  const busy = client([answer(503, { error: 'busy', refused: true }), new Error('no network'), answer(200, { ok: 1 })])
  assert.deepEqual(await busy.org.limits(), { ok: 1 })
  const wrong = client([answer(400, { error: 'No such column', code: 'INVALID_FIELD', refused: true })])
  await assert.rejects(wrong.org.limits(), /No such column/)
  assert.equal(wrong.calls.length, 1)
})

test('a change whose answer got lost is never sent twice', async () => {
  const lost = client([new Error('no network'), answer(200, [])])
  await assert.rejects(lost.org.insert('Account', [{}]), e => e.code === 'UNCERTAIN')
  assert.equal(lost.calls.length, 1)
  const refused = client([answer(503, { error: 'busy', refused: true }), answer(200, [{ success: true }])])
  assert.deepEqual(await refused.org.insert('Account', [{}]), [{ success: true }])
})

test('an ended login is renewed once, for all steps that run at the same time', async () => {
  let good = false, renewals = 0
  const doFetch = async path => {
    if (path === '/api/auth/refresh') { renewals++; await new Promise(r => setTimeout(r, 5)); good = true; return answer(200, {}) }
    return good ? answer(200, { ok: 1 }) : answer(401, { code: 'SESSION_EXPIRED', error: 'ended', refused: true })
  }
  const org = new OrgClient({ instanceUrl: 'x', doFetch, waits: [1] })
  await Promise.all([org.limits(), org.limits(), org.limits()])
  assert.equal(renewals, 1)

  const over = client([answer(401, { code: 'SESSION_EXPIRED' }), answer(401, { code: 'LOGIN_ENDED' })])
  await assert.rejects(over.org.limits(), e => e.code === 'LOGIN_ENDED')
})

test('Cancel stops at once, also while waiting', async () => {
  const stop = new AbortController()
  const { org } = client([answer(503, { error: 'busy', refused: true })], { signal: stop.signal, waits: [60_000] })
  setTimeout(() => stop.abort(), 10)
  await assert.rejects(org.limits(), { name: 'AbortError' })
})

test('SOQL: columns, also when the first record has empty parents', () => {
  const soql = "SELECT Id, Account.Name, (SELECT Id FROM Contacts), COUNT(Id) total FROM Case WHERE Subject = 'a, b FROM c'"
  assert.deepEqual(selectedColumns(soql), ['Id', 'Account.Name', 'Contacts', 'total'])
  const rows = [{ Id: 1, Account: null }, { Id: 2, Account: { attributes: {}, Name: 'X', Owner: { attributes: {}, Name: 'Y' } } }].map(r => flatten(r))
  assert.deepEqual(tableColumns('select id, account.name, account.owner.name from Case', rows), ['Id', 'Account.Name', 'Account.Owner.Name'])
  assert.deepEqual(tableColumns('SELECT FIELDS(STANDARD) FROM Case', [{ Id: 1 }, { Id: 2, Subject: 'x' }]), ['Id', 'Subject'])
  assert.equal(formatSoql("select Id from A where N='x and  y' and B=1"), "select Id\nFROM A\nWHERE N='x and  y'\n  AND B=1")
})

test('CSV: Bangla, quotes, commas and line breaks survive', () => {
  const rows = [['রহিম, "ঢাকা"', 'a\r\nb'], ['', '1']]
  const csv  = toCsv(['x', 'y'], rows, { excel: true })
  assert.equal(csv.charCodeAt(0), 0xfeff)
  assert.deepEqual(parseCsv(csv), [['x', 'y'], ...rows])
})

test('file names keep their ending, and nothing overwrites', () => {
  const name = safeFileName('অনেক লম্বা নাম '.repeat(50), '_069_v2.pdf')
  assert.ok(name.endsWith('_069_v2.pdf') && new TextEncoder().encode(name).length <= 180)
  assert.equal(safeFileName('a/b:c?'), 'a_b_c_')
  const used = new Set()
  assert.deepEqual(['S/A.csv', 'S/a.csv', 'S/A.csv'].map(p => uniquePath(used, p)), ['S/A.csv', 'S/a (2).csv', 'S/A (3).csv'])
})

test('small helpers', async () => {
  assert.equal(quote("O'Neil\\"), "'O\\'Neil\\\\'")
  assert.equal(like('50%_'), "'%50\\%\\_%'")
  assert.equal(id18('001A000000B1cDe'), '001A000000B1cDeIAJ')
  assert.equal(id15('001A000000B1cDeIAJ'), '001A000000B1cDe')
  assert.deepEqual(await pool([3, 1, 2], 2, async n => n * 2), [6, 2, 4])
})
