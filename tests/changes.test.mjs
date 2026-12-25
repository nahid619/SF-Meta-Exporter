/** Everything that writes to Salesforce: restore and switch. */
import assert from 'node:assert/strict'
import test from 'node:test'
import JSZip from 'jszip'
import { fakeClient, fakeJob } from './fakeOrg.mjs'
import { id, sampleOrg } from './sampleOrg.mjs'
import { fieldGroups, makeBackup } from '../lib/tools/backup.js'
import { checkRestore, readBackup, runRestore, sortByDependency } from '../lib/tools/restore.js'
import { deployChanges, loadAutomation } from '../lib/tools/switch.js'

async function backupOf(org, objects) {
  const job = fakeJob(org), result = await makeBackup(job, { objects })
  return { job, result, backup: await readBackup(job.files[0].data) }
}
const line = (plan, name) => plan.objects.find(o => o.name === name)

test('backup and restore into an empty sandbox: links, record types, users, Bangla, line breaks', async () => {
  const old = sampleOrg(), { result, backup } = await backupOf(old, ['Contact', 'Account', 'Invoice__c'])
  assert.equal(result.tone, 'good')
  assert.equal(backup.metadata.objects.Account.record_count, 5)

  const target = sampleOrg({ url: 'https://acme--dev.sandbox.my.salesforce.com', sandbox: true })
  for (const o of ['Account', 'Contact', 'Invoice__c']) target.rows.data[o] = []
  target.rows.data.User = [{ Id: id('005', 9), Name: 'Nahid', Username: 'nahid@acme.test.dev', IsActive: true }]
  target.rows.data.RecordType = [{ Id: id('012', 7), DeveloperName: 'Customer', SobjectType: 'Account', IsActive: true }]

  const plan = await checkRestore(fakeJob(target), backup)
  assert.equal(plan.stillThere, 0)
  assert.equal(plan.replace.get(id('012', 1)), id('012', 7))
  assert.equal(plan.replace.get(id('005', 1)), id('005', 9))
  assert.ok(plan.drop.has(id('005', 2)))
  assert.deepEqual(line(plan, 'Account').links.find(l => l.field === 'OwnerId'), { field: 'OwnerId', canBeEmpty: true, matched: 4, missing: 1 })
  assert.equal(target.rows.data.Account.length, 0, 'the preview writes nothing')

  const restoreJob = fakeJob(target), done = await runRestore(restoreJob, { ...backup, plan })
  assert.ok(restoreJob.views.at(-1).restore.lines.every(l => l.status === 'done'))
  assert.equal(done.tone, 'good', JSON.stringify(done))
  const { Account, Contact, Invoice__c } = target.rows.data
  const byName = n => Account.find(a => a.Name === n)
  assert.equal(Account.length + Contact.length + Invoice__c.length, 9)
  assert.ok(byName('রহিম ট্রেডার্স, "ঢাকা"'))
  assert.equal(byName('Account 1').Notes__c, 'line 1\nline 2')
  assert.equal(byName('Account 1').ParentId, byName('Account 3').Id)
  assert.equal(byName('Account 1').Main_Contact__c, Contact.find(c => c.LastName === 'Contact 1').Id)
  assert.equal(byName('Account 1').RecordTypeId, id('012', 7))
  assert.equal(byName('Account 1').IsActive__c, true)
  assert.equal(byName('Account 1').AnnualRevenue, 0)
  assert.equal(Contact[0].ReportsToId, Contact[2].Id)
  assert.equal(Invoice__c[0].Account__c, byName('Account 1').Id)
})

test('preview: records that are still there, missing objects and fields, required fields', async () => {
  const org = sampleOrg(), { backup } = await backupOf(org, ['Account', 'Contact', 'Invoice__c'])
  assert.equal((await checkRestore(fakeJob(org), backup)).stillThere, 9)
  delete org.objects.Invoice__c
  org.objects.Account.fields = org.objects.Account.fields.filter(f => f.name !== 'Notes__c')
  org.objects.Contact.fields.push({ name: 'Phone', type: 'phone', createable: true, nillable: false })
  const plan = await checkRestore(fakeJob(org), backup)
  assert.match(line(plan, 'Invoice__c').problem, /does not exist/)
  assert.deepEqual(line(plan, 'Account').skipped, ['Notes__c'])
  assert.deepEqual(line(plan, 'Contact').required, [{ field: 'Phone', empty: 3 }])
})

test('restore: failures are counted, locked records are tried again', async () => {
  const org = sampleOrg(), { backup } = await backupOf(org, ['Account'])
  let locked = 1
  org.refuse = (object, r) => (r.Name === 'Account 4' ? 'Rating is missing' : r.Name === 'Account 5' && locked-- > 0 ? { success: false, errors: [{ statusCode: 'UNABLE_TO_LOCK_ROW', message: 'locked' }] } : null)
  const job = fakeJob(org), result = await runRestore(job, backup)
  assert.equal(result.tone, 'warn')
  assert.deepEqual(result.numbers, [['Inserted', 4], ['Failed', 1], ['Not tried', 0], ['In the backup', 5]])
  assert.equal(result.restore.lines[0].reason, 'Rating is missing')
})

test('restore: Stop keeps exact numbers', async () => {
  const org = sampleOrg()
  org.rows.data.Contact = Array.from({ length: 1000 }, (_, i) => ({ Id: id('003', i + 1), LastName: `C${i}` }))
  const { backup } = await backupOf(org, ['Contact'])
  org.rows.data.Contact = []
  const stop = new AbortController()
  org.onInsert = () => { if (org.rows.data.Contact.length === 300) stop.abort() }
  const result = await runRestore(fakeJob(org, { signal: stop.signal }), backup)
  assert.equal(org.rows.data.Contact.length, 400)
  assert.deepEqual(result.numbers, [['Inserted', 400], ['Failed', 0], ['Not tried', 600], ['In the backup', 1000]])
  assert.match(result.title, /stopped/)
})

test('restore: a login that ends in the middle does not lose the result', async () => {
  const org = sampleOrg(), { backup } = await backupOf(org, ['Contact'])
  const job = fakeJob(org)
  job.client.insert = async () => { throw Object.assign(new Error('Your Salesforce login has ended.'), { code: 'LOGIN_ENDED' }) }
  const result = await runRestore(job, backup)
  assert.equal(result.tone, 'bad')
  assert.deepEqual(result.numbers.slice(0, 2), [['Inserted', 0], ['Failed', 3]])
})

test('backup: paging, very many fields, one object without access', async () => {
  const org = sampleOrg({ pageSize: 2 })
  org.objects.Account.fields.push(...Array.from({ length: 900 }, (_, i) => ({ name: `Long_Field_Name_${i}__c`, type: 'string', createable: true, nillable: true })))
  org.rows.data.Account[3].Long_Field_Name_899__c = 'last one'
  const { result, backup } = await backupOf(org, ['Account', 'Secret__c'])
  assert.equal(result.tone, 'warn')
  const { headers, rows } = backup.tables.get('Account')
  assert.equal(rows.length, 5)
  assert.equal(rows.find(r => r[headers.indexOf('Name')] === 'Account 4')[headers.indexOf('Long_Field_Name_899__c')], 'last one')
  assert.ok(fieldGroups(headers).every(g => g[0] === 'Id' && g.join(',').length < 12_100))
})

test('a wrong ZIP gives a clear message', async () => {
  await assert.rejects(readBackup(new Uint8Array([1, 2, 3])), /not a ZIP/)
  const zip = new JSZip(); zip.file('a.txt', 'x')
  await assert.rejects(readBackup(await zip.generateAsync({ type: 'uint8array' })), /not a backup from this app/)
})

test('order: parents first, circles last', () => {
  const to = references => [{ field: 'x', references }]
  assert.deepEqual(sortByDependency(['C', 'B', 'A'], { C: to('B'), B: to('A') }), ['A', 'B', 'C'])
  assert.deepEqual(sortByDependency(['X', 'Y', 'A'], { X: to('Y'), Y: to('X') }).slice(0, 1), ['A'])
})

test('switch: loads the real state, also of workflow rules and custom objects', async () => {
  const { items, problems } = await loadAutomation(fakeJob(sampleOrg()))
  assert.deepEqual(problems, [])
  const find = n => items.find(i => i.name === n)
  assert.deepEqual([find('Old Alert').active, find('Old Alert').object], [true, 'Invoice__c'])
  assert.deepEqual([find('Account After').versionNumber, find('Account After').object], [1, 'Account'])
  assert.equal(find('InvoiceTrigger').active, false)
  assert.ok(find('pkg__Locked').locked)
})

test('switch: every type changes, and one failure does not stop the rest', async () => {
  const org = sampleOrg(), { items } = await loadAutomation(fakeJob(org))
  const changes = items.filter(i => !i.locked).map(i => ({ ...i, active: !i.active }))
  org.refuse = (type, r) => (r.id === id('03d', 1) ? 'Formula has an error' : null)
  const seen = new Map(), result = await deployChanges(fakeJob(org), { changes, onResult: (i, r) => seen.set(i, r), pollMs: 1 })
  assert.deepEqual(result.numbers, [['Changed', changes.length - 1], ['Failed', 1], ['Not done', 0]])
  assert.equal(seen.get(id('03d', 1)).error, 'Formula has an error')
  const now = (await loadAutomation(fakeJob(org))).items
  for (const c of changes) assert.equal(now.find(i => i.id === c.id).active, c.id === id('03d', 1) ? !c.active : c.active, c.name)
})

test('switch: failed tests change no trigger', async () => {
  const org = sampleOrg(); org.testsFail = true
  const errors = []
  const result = await deployChanges(fakeJob(org), { changes: [{ id: id('01q', 1), type: 'ApexTrigger', name: 'AccountTrigger', active: false }], onResult: (_, r) => errors.push(r.error), pollMs: 1 })
  assert.equal(result.tone, 'bad')
  assert.match(errors[0], /AccountTest: Assertion failed/)
})

test('switch: Stop during a trigger deployment asks Salesforce to cancel and reports it', async () => {
  const org = sampleOrg(), stop = new AbortController(), job = fakeJob(org, { signal: stop.signal })
  const start = job.client.startDeploy
  job.client.startDeploy = async t => { const r = await start(t); stop.abort(); return r }
  const result = await deployChanges(job, { changes: [{ id: id('01q', 1), type: 'ApexTrigger', name: 'AccountTrigger', active: false }], pollMs: 1 })
  assert.deepEqual(result.numbers, [['Changed', 0], ['Failed', 1], ['Not done', 0]])
  assert.equal((await fakeClient(org).tooling(`SELECT Status FROM ApexTrigger WHERE Id = '${id('01q', 1)}'`))[0].Status, 'Active')
})
