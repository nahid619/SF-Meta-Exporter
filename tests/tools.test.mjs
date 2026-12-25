import assert from 'node:assert/strict'
import test from 'node:test'
import JSZip from 'jszip'
import XLSX from 'xlsx-js-style'
import { fakeClient, fakeJob } from './fakeOrg.mjs'
import { id, sampleOrg } from './sampleOrg.mjs'
import { parseCsv } from '../lib/files/csv.js'

/** Excel file → { sheet name: rows of texts } */
const sheets = file => { const book = XLSX.read(file.data, { type: 'array' }); return Object.fromEntries(book.SheetNames.map(n => [n, XLSX.utils.sheet_to_json(book.Sheets[n], { header: 1, defval: '' })])) }
const row = (list, ...parts) => list.find(r => parts.every(p => r.includes(p)))
const names = async file => Object.keys((await JSZip.loadAsync(file.data)).files).sort()

test('picklists: inactive values, global value sets, custom objects', async () => {
  const { exportPicklists } = await import('../lib/tools/picklist.js')
  const job = fakeJob(sampleOrg())
  const result = await exportPicklists(job, { objects: ['Account', 'Invoice__c'], layout: 'single', csv: false })
  const rows = sheets(job.files[0])['Picklist Data']
  assert.ok(row(rows, 'Rating__c', 'Cold', 'Inactive'))
  assert.ok(row(rows, 'Region__c', 'ঢাকা', 'Active'))
  assert.ok(row(rows, 'Region__c', 'Old', 'Inactive'))
  assert.equal(result.tone, 'good')

  const csv = fakeJob(sampleOrg())
  await exportPicklists(csv, { objects: ['Account'], layout: 'tabs', csv: true })
  assert.match(csv.files[0].name, /\.(csv|zip)$/)
})

test('fields: description, history, usage and page setup, also for custom objects', async () => {
  const { exportMetadata } = await import('../lib/tools/metadata.js')
  const job = fakeJob(sampleOrg())
  const result = await exportMetadata(job, { objects: ['Account', 'Invoice__c'], layout: 'tabs', csv: false, descriptions: true, classification: true, usage: true, pages: true })
  const book = sheets(job.files[0]), head = book.Account[2]
  const cell = (sheet, field, column) => row(book[sheet], field)[head.indexOf(column)]
  assert.equal(cell('Account', 'Name', 'Track History'), 'Yes')
  assert.equal(cell('Account', 'Rating__c', 'Track History'), '')
  assert.equal(cell('Account', 'Rating__c', 'Description'), 'How important')
  assert.equal(cell('Account', 'Rating__c', 'Data Owner'), 'নাহিদ হাসান')
  assert.equal(cell('Account', 'Rating__c', 'Compliance'), 'GDPR, HIPAA')
  const usage = cell('Account', 'Rating__c', 'Field Usage')
  for (const place of ['Validation Rules', 'Lightning Components', 'Email Templates', 'Record Types']) assert.match(usage, new RegExp(place))
  assert.match(cell('Account', 'Industry', 'Field Usage'), /Apex Triggers\n- AccountTrigger/)
  assert.match(cell('Account', 'Industry', 'Field Usage'), /Flows\n- Account After/)
  assert.doesNotMatch(cell('Account', 'Industry', 'Field Usage'), /Validation Rules/) // only a text in quotes
  assert.match(cell('Invoice__c', 'Amount__c', 'Field Usage'), /Apex Classes[\s\S]*Page Layouts[\s\S]*Validation Rules[\s\S]*Workflows/)
  assert.match(cell('Invoice__c', 'Account__c', 'Data Type'), /Master-Detail/)
  assert.ok(row(book['Layout Fields'], 'Invoice__c', 'Amount__c', 'Required'))
  assert.ok(row(book['Lightning Pages'], 'Invoice Page'))
  assert.ok(row(book['Record Types'], 'Customer', 'Active'))
  assert.equal(result.tone, 'good')
})

test('fields: formulas count as usage, and unasked columns are left out', async () => {
  const { exportMetadata } = await import('../lib/tools/metadata.js')
  const org = sampleOrg(), options = { objects: ['Account'], layout: 'tabs', csv: false, descriptions: false, classification: false, usage: false, pages: false }
  org.objects.Account.fields.push({ ...org.objects.Account.fields[1], name: 'Score__c', label: 'Score', type: 'double', calculated: true, calculatedFormula: 'AnnualRevenue / 2 & "Name"' })
  const plain = fakeJob(org)
  await exportMetadata(plain, options)
  const head = sheets(plain.files[0]).Account[2]
  assert.ok(!head.includes('Track History') && !head.includes('Field Usage') && head.includes('Help Text'))
  const job = fakeJob(org)
  await exportMetadata(job, { ...options, usage: true })
  const rows = sheets(job.files[0]).Account, at = rows[2].indexOf('Field Usage')
  assert.match(row(rows, 'AnnualRevenue')[at], /Formulas and Other Fields\n- Score__c/)
})

test('files: old versions, long Bangla names, manifest, filters', async () => {
  const { downloadFiles, fileConditions } = await import('../lib/tools/files.js')
  const job = fakeJob(sampleOrg())
  const result = await downloadFiles(job, { objects: [], latestOnly: false, atOnce: 3, filters: {} })
  const list = await names(job.files[0])
  assert.equal(list.filter(n => n.endsWith('.pdf')).length, 3)
  assert.ok(list.every(n => new TextEncoder().encode(n).length < 200))
  assert.deepEqual(result.numbers[0], ['Downloaded', 3])
  const one = fakeJob(sampleOrg())
  await downloadFiles(one, { objects: ['Account'], latestOnly: true, atOnce: 1, filters: { file_extension: '.pdf' } })
  assert.equal((await names(one.files[0])).filter(n => n.endsWith('.pdf')).length, 1)
  assert.deepEqual(fileConditions({ title: "50%_o'k" }), ["Title LIKE '%50\\%\\_o\\'k%'"])
})

test('attachments: two files with the same name both arrive', async () => {
  const { downloadAttachments } = await import('../lib/tools/attachments.js')
  const org = sampleOrg(), job = fakeJob(org)
  await downloadAttachments(job, { objects: ['Account'], atOnce: 2 })
  assert.equal((await names(job.files[0])).filter(n => n.endsWith('.pdf')).length, 2)
  delete org.files[id('00P', 1)]
  const result = await downloadAttachments(fakeJob(org), { objects: ['Account'], atOnce: 2 })
  assert.equal(result.tone, 'warn')
  assert.deepEqual(result.numbers[1], ['Failed', 1])
})

test('reports: same names, groups in CSV, cut reports, joined reports', async () => {
  const { exportReports, listReports } = await import('../lib/tools/reports.js')
  const org = sampleOrg(), reports = await listReports(fakeClient(org))
  const job = fakeJob(org), result = await exportReports(job, { reports, format: 'csv' })
  const zip = await JSZip.loadAsync(job.files[0].data), list = Object.keys(zip.files).filter(n => n.endsWith('.csv'))
  assert.equal(list.length, 2)
  const summary = parseCsv(await zip.file(list.find(n => !/\(2\)/.test(n))).async('string'))
  assert.deepEqual(summary, [['Stage', 'Name', 'Amount'], ['Won', 'Deal, A', '10'], ['Lost', 'Deal B', '5']])
  assert.equal(result.tone, 'warn')
  assert.ok(job.logs.some(([kind, text]) => kind === 'error' && /Joined reports/.test(text)))
  assert.ok(job.logs.some(([, text]) => /not complete/.test(text)))
  const excel = fakeJob(org)
  await exportReports(excel, { reports, format: 'excel' })
  assert.equal((await names(excel.files[0])).filter(n => n.endsWith('.xlsx')).length, 3)
})

test('permissions: objects, fields, users', async () => {
  const { exportPermissions } = await import('../lib/tools/permissions.js')
  const job = fakeJob(sampleOrg()), result = await exportPermissions(job, { objects: ['Account', 'Contact'], fields: true, onlyUsed: false })
  const book = sheets(job.files[0])
  assert.equal(row(book['Object Permissions'], 'Profile', 'System Administrator')[3], 2)
  assert.ok(row(book['Object Permissions'], 'Permission Set Group', 'Sales Group'))
  const head = book.Account[2], rating = row(book.Account, 'Rating__c')
  assert.equal(rating[head.indexOf('System Administrator (Profile)')], 'Edit')
  assert.equal(rating[head.indexOf('Sales (Permission Set)')], 'Read')
  assert.deepEqual(result.numbers.at(-1), ['Can modify all', 1])
  const used = fakeJob(sampleOrg())
  await exportPermissions(used, { objects: ['Account'], fields: false, onlyUsed: true })
  assert.equal(row(sheets(used.files[0])['Object Permissions'], 'Sales'), undefined)
})

test('automation list: right object, order and state', async () => {
  const { automationFile, listAutomation } = await import('../lib/tools/automation.js')
  const { items, problems } = await listAutomation(fakeJob(sampleOrg()))
  assert.deepEqual(problems, [])
  const account = items.filter(i => i.object === 'Account').map(i => i.type)
  assert.deepEqual(account, ['Apex trigger', 'Validation rule', 'Duplicate rule', 'Apex trigger', 'Apex trigger', 'Flow'])
  const find = name => items.find(i => i.name === name)
  assert.equal(find('Old Alert').object, 'Invoice__c')
  assert.equal(find('Old Alert').active, true)
  assert.equal(find('Old Process').object, 'Contact')
  assert.equal(find('Approve invoice').object, 'Invoice__c')
  assert.match(find('Account After').when, /After save, when created or updated, order 10/)
  assert.ok((await automationFile(items, 'Acme')).data.length > 1000)
})

test('org health', async () => {
  const { checkBrokenApex, checkHealth, healthFile } = await import('../lib/tools/health.js')
  const org = sampleOrg(), all = Object.fromEntries((await checkHealth(fakeJob(org))).map(r => [r.title, r]))
  assert.equal(all['Old API versions'].tone, 'bad')
  assert.deepEqual(all['Old API versions'].rows.map(r => r[2]), [38, 45])
  assert.equal(all['Test coverage'].tone, 'warn')
  assert.deepEqual(all['Test coverage'].rows, [['Billing', 10, 9]])
  assert.deepEqual(all['Several triggers on one object'].rows.map(r => r.slice(0, 2)), [['Account', 2]])
  assert.equal(all['Old automation'].rows.length, 2)
  assert.equal(all['Storage and API use'].tone, 'bad')
  const apex = await checkBrokenApex(fakeJob(org))
  assert.deepEqual(apex.rows, [['Broken', 7, 'Unknown variable']])
  assert.ok((await healthFile([...Object.values(all), apex], 'Acme')).data.length > 1000)
  org.compile = { status: 'OK', results: [] }
  assert.equal((await checkBrokenApex(fakeJob(org))).tone, 'good')
})

test('setup changes: only the chosen days', async () => {
  const { loadSetupChanges } = await import('../lib/tools/audit.js')
  assert.equal((await loadSetupChanges(fakeJob(sampleOrg()), { days: 7 })).items.length, 1)
  assert.equal((await loadSetupChanges(fakeJob(sampleOrg()), { days: 180 })).items.length, 2)
})

test('package.xml: folders, installed packages, special characters', async () => {
  const { loadItems, loadTypes, packageXml } = await import('../lib/tools/packageXml.js')
  const job = fakeJob(sampleOrg()), types = await loadTypes(job.client)
  assert.ok(types.some(t => t.name === 'CustomField'))
  const reports = await loadItems(job, types.find(t => t.name === 'Report'))
  assert.deepEqual(reports.items.map(i => i.name), ['A&B', 'C', 'D', 'D/Last', 'Sales', 'Sales/Pipeline'])
  assert.deepEqual((await loadItems(job, types.find(t => t.name === 'ApexClass'))).items.map(i => i.managed), [false, true])
  const xml = packageXml(new Map([['Report', new Set(['A&B'])], ['ApexClass', new Set(['*'])], ['Flow', new Set()]]), '68.0')
  assert.match(xml, /<members>A&amp;B<\/members>/)
  assert.ok(xml.indexOf('ApexClass') < xml.indexOf('Report') && !xml.includes('Flow'))
  assert.match(xml, /<version>68\.0<\/version>\n<\/Package>/)
})

test('compare: finds what is different and nothing else', async () => {
  const { compareFile, compareOrgs } = await import('../lib/tools/compare.js')
  const second = sampleOrg({ url: 'https://acme--dev.sandbox.my.salesforce.com', name: 'Acme Dev', sandbox: true })
  const run = () => compareOrgs(fakeJob(sampleOrg()), { objects: ['Account', 'Contact', 'Invoice__c'], second: fakeClient(second), picklists: true, automation: true })
  assert.deepEqual((await run()).rows, [])

  second.objects.Account.fields = second.objects.Account.fields.filter(f => f.name !== 'Notes__c')
  second.objects.Account.fields.find(f => f.name === 'Industry').picklistValues.push({ value: 'Farming', label: 'Farming', active: true })
  second.metadata[id('03d', 1)].errorConditionFormula = 'false'
  second.rows.tooling.ApexTrigger[2].Status = 'Active'
  second.rows.data.FlowDefinitionView[0].ActiveVersionId = null
  delete second.objects.Contact
  const { rows } = await run()
  const has = (...parts) => assert.ok(rows.some(r => parts.every(p => Object.values(r).includes(p))), parts.join(' '))
  has('Account', 'Field', 'Notes__c', 'onlyA')
  has('Account', 'Picklist value', 'Industry: Farming', 'onlyB')
  has('Account', 'Validation rule', 'Name_Needed', 'different', 'Formula')
  has('Invoice__c', 'Apex trigger', 'InvoiceTrigger', 'Active')
  has('Account', 'Record-triggered flow', 'Account_After', 'Active')
  has('Contact', 'Object', 'onlyA')
  assert.equal(rows.length, 6)
  assert.ok((await compareFile(rows, 'A', 'B')).data.length > 1000)
})
