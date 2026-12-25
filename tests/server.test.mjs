import assert from 'node:assert/strict'
import test from 'node:test'
import JSZip from 'jszip'
import { buildTriggerZip } from '../lib/server/triggerDeploy.js'
import { toLoginUrl, isSalesforceUrl } from '../lib/salesforce/domain.js'

test('trigger deployment: code unchanged, only the status differs', async () => {
  const body = 'trigger T on Account (before insert) { /* নোট & < > */ }'
  const zip  = await JSZip.loadAsync(await buildTriggerZip([
    { record: { Name: 'T', Body: body, ApiVersion: 60, Metadata: { apiVersion: 60, packageVersions: [{ majorNumber: 1, minorNumber: 2, namespace: 'pkg' }] } }, active: false },
    { record: { Name: 'U', Body: 'x', ApiVersion: 59, Metadata: null }, active: true },
  ], '68.0'))
  const read = name => zip.file(name).async('string')
  assert.equal(await read('triggers/T.trigger'), body)
  assert.match(await read('triggers/T.trigger-meta.xml'), /<apiVersion>60\.0<[\s\S]*<namespace>pkg<[\s\S]*<status>Inactive</)
  assert.match(await read('triggers/U.trigger-meta.xml'), /<apiVersion>59\.0<[\s\S]*<status>Active</)
  assert.match(await read('package.xml'), /<members>T<\/members>\s*<members>U<\/members>\s*<name>ApexTrigger<[\s\S]*<version>68\.0</)
})

test('only real Salesforce addresses are accepted', () => {
  assert.ok(isSalesforceUrl('https://acme.my.salesforce.com'))
  assert.ok(!isSalesforceUrl('https://evil.example/.salesforce.com') && !isSalesforceUrl('http://acme.my.salesforce.com'))
  assert.ok(!toLoginUrl('evil.example/.salesforce.com'))
  assert.equal(toLoginUrl('acme.my.salesforce.com'), 'https://acme.my.salesforce.com')
})
