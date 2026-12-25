/**
 * A small pretend Salesforce for the automatic tests. It understands simple SOQL and refuses
 * unknown fields, like the real one, so a wrong field name in a tool makes a test fail.
 */

const words = text => text.split(/[\s,]+/).filter(Boolean)

/** Setup objects and the fields that the Salesforce documentation lists for them (the ones we need). */
const SCHEMA = {
  data: {
    User: 'Id Name Username Email IsActive LastLoginDate', Group: 'Id Name',
    RecordType: 'Id Name DeveloperName NamespacePrefix SobjectType IsActive Description',
    Report: 'Id Name FolderName Format Description LastRunDate',
    ContentDocument: 'Id Title FileExtension FileType ContentSize CreatedDate LastModifiedDate OwnerId Description IsArchived',
    ContentVersion: 'Id ContentDocumentId VersionNumber IsLatest FileExtension ContentSize FirstPublishLocationId Origin CreatedDate LastModifiedDate',
    ContentDocumentLink: 'Id ContentDocumentId LinkedEntityId LinkedEntity.Type',
    Attachment: 'Id Name ParentId Parent.Type Parent.Name ContentType BodyLength IsPrivate Description OwnerId Owner.Name CreatedById CreatedDate LastModifiedById LastModifiedDate',
    EmailTemplate: 'Id Name Subject HtmlValue Body',
    FlowDefinitionView: 'Id ApiName Label ActiveVersionId LatestVersionId ProcessType TriggerType RecordTriggerType TriggerOrder NamespacePrefix IsActive TriggerObjectOrEvent.QualifiedApiName',
    DuplicateRule: 'Id DeveloperName MasterLabel IsActive SobjectType', AssignmentRule: 'Id Name Active SobjectType',
    ProcessDefinition: 'Id Name DeveloperName State TableEnumOrId Type',
    SetupAuditTrail: 'Id Action CreatedDate CreatedById CreatedBy.Name CreatedBy.Username Section Display DelegateUser ResponsibleNamespacePrefix',
    PermissionSetAssignment: 'Id AssigneeId Assignee.IsActive PermissionSetId PermissionSetGroupId IsActive',
    ObjectPermissions: 'Id ParentId Parent.Id Parent.Label Parent.Name Parent.IsOwnedByProfile Parent.Profile.Name Parent.Type SobjectType PermissionsRead PermissionsCreate PermissionsEdit PermissionsDelete PermissionsViewAllRecords PermissionsModifyAllRecords PermissionsViewAllFields',
    FieldPermissions: 'Id ParentId Parent.Id Parent.Label Parent.Name Parent.IsOwnedByProfile Parent.Profile.Name Parent.Type SobjectType Field PermissionsRead PermissionsEdit',
    Organization: 'Id Name IsSandbox OrganizationType',
  },
  tooling: {
    EntityDefinition: 'DurableId QualifiedApiName Label',
    FieldDefinition: 'QualifiedApiName Description IsFieldHistoryTracked IsIndexed SecurityClassification ComplianceGroup BusinessStatus BusinessOwnerId EntityDefinition.QualifiedApiName',
    CustomField: 'Id DeveloperName NamespacePrefix TableEnumOrId', GlobalValueSet: 'Id MasterLabel DeveloperName',
    ValidationRule: 'Id Active ValidationName NamespacePrefix ErrorMessage EntityDefinitionId EntityDefinition.QualifiedApiName',
    WorkflowRule: 'Id Name NamespacePrefix TableEnumOrId ManageableState', // no "Active" here, only in the Metadata
    FlowDefinition: 'Id DeveloperName NamespacePrefix MasterLabel ActiveVersionId LatestVersionId',
    Flow: 'Id MasterLabel VersionNumber ProcessType Status ApiVersion DefinitionId',
    ApexTrigger: 'Id Name NamespacePrefix TableEnumOrId Status Body ApiVersion IsValid EntityDefinitionId UsageBeforeInsert UsageAfterInsert UsageBeforeUpdate UsageAfterUpdate UsageBeforeDelete UsageAfterDelete UsageAfterUndelete',
    ApexClass: 'Id Name NamespacePrefix ApiVersion Status IsValid Body', ApexPage: 'Id Name NamespacePrefix ApiVersion Markup', ApexComponent: 'Id Name NamespacePrefix ApiVersion Markup',
    LightningComponentBundle: 'Id DeveloperName NamespacePrefix ApiVersion', AuraDefinitionBundle: 'Id DeveloperName NamespacePrefix ApiVersion',
    ApexOrgWideCoverage: 'Id PercentCovered', ApexCodeCoverageAggregate: 'Id ApexClassOrTriggerId ApexClassOrTrigger.Name NumLinesCovered NumLinesUncovered',
    Layout: 'Id Name TableEnumOrId', RecordType: 'Id Name SobjectType', WebLink: 'Id Name Url EntityDefinition.QualifiedApiName',
    FlexiPage: 'Id MasterLabel DeveloperName NamespacePrefix Type Description LastModifiedDate EntityDefinitionId',
    MetadataComponentDependency: 'MetadataComponentName MetadataComponentType RefMetadataComponentId',
  },
}
for (const part of Object.values(SCHEMA)) for (const k of Object.keys(part)) part[k] = new Set(words(part[k]).map(f => f.toLowerCase()))

export class Refused extends Error {
  constructor(message, status = 400, code = 'INVALID_FIELD') { super(message); Object.assign(this, { status, code }) }
}

const get = (record, path) => path.split('.').reduce((r, key) => {
  if (r == null) return null
  const found = Object.keys(r).find(k => k.toLowerCase() === key.toLowerCase())
  return found ? r[found] : null
}, record)

const TOKENS = /'(?:[^'\\]|\\.)*'|[<>!]=|[<>=(),]|[\w.:+-]+/g
const literal = t => t[0] === "'" ? { text: t.slice(1, -1).replace(/\\(.)/g, (_, c) => (c === '%' || c === '_' ? `\\${c}` : c)) } : t === 'true' ? true : t === 'false' ? false : t.toLowerCase() === 'null' ? null : isNaN(t) ? { text: t } : Number(t)
const plain = v => (v && typeof v === 'object' ? v.text : v)
const same = (a, b) => (typeof a === 'string' && typeof b === 'string' ? a.toLowerCase() === b.toLowerCase() : (a ?? null) === b)

export class FakeOrg {
  constructor({ url = 'https://acme.my.salesforce.com', name = 'Acme Ltd', sandbox = false, pageSize = 2000 } = {}) {
    Object.assign(this, { url, name, sandbox, pageSize })
    this.objects  = {}        // name → { label, prefix, custom, createable, fields }
    this.rows     = { data: { Organization: [{ Name: name, IsSandbox: sandbox, OrganizationType: 'Enterprise Edition' }] }, tooling: {} }
    this.metadata = {}        // Id → Metadata of a Tooling record
    this.files    = {}        // Id → content
    this.reports  = {}
    this.cursors  = new Map()
    this.queries  = []
    this.deploys  = new Map()
    this.next     = 0
    this.refuse   = () => null // (object, record) → error message
    this.onInsert = null
  }

  object(name, { label = name, prefix = '', custom = /__c$/.test(name), createable = true, fields, rows = [] }) {
    this.objects[name] = { name, label, prefix, custom, createable, fields: fields.map(f => ({
      label: f.name, type: 'string', length: 80, createable: true, updateable: true, nillable: true, defaultedOnCreate: false, picklistValues: [], referenceTo: [], permissionable: true, ...f,
    })) }
    this.rows.data[name] = rows
    if (custom) (this.rows.tooling.EntityDefinition ??= []).push({ DurableId: `01I${String(Object.keys(this.objects).length).padStart(12, '0')}`, QualifiedApiName: name })
    return this
  }

  describe(name) {
    if (!this.objects[name]) throw new Refused('The requested resource does not exist', 404, 'NOT_FOUND')
    return this.objects[name]
  }

  parse(soql, tooling) {
    const all  = soql.match(TOKENS)
    const low  = all.map(t => t.toLowerCase())
    let depth = 0
    const at = word => { depth = 0; for (let i = 0; i < low.length; i++) { if (low[i] === '(') depth++; else if (low[i] === ')') depth--; else if (!depth && low[i] === word) return i } return -1 }
    const from = at('from'), object = all[from + 1]
    const rows = this.rows[tooling ? 'tooling' : 'data'][object]
    const schema = SCHEMA[tooling ? 'tooling' : 'data'][object] || (!tooling && this.objects[object] && new Set(this.objects[object].fields.map(f => f.name.toLowerCase())))
    if (!schema) throw new Refused(`sObject type '${object}' is not supported.`, 400, 'INVALID_TYPE')
    const check = path => {
      const ok = schema.has(path.toLowerCase()) || (this.objects[object] && path.includes('.')) || path.toLowerCase() === 'id'
      if (!ok) throw new Refused(`No such column '${path}' on entity '${object}'.`)
      return path
    }
    // SELECT
    const fields = []
    for (let i = 1; i < from; i++) {
      if (all[i] === ',') continue
      if (low[i] === 'count') { const close = low.indexOf(')', i); fields.push({ count: true, field: close > i + 2 ? all[i + 2] : null, as: all[close + 1] !== ',' && close + 1 < from ? all[close + 1] : 'expr0' }); i = close + (all[close + 1] !== ',' && close + 1 < from ? 1 : 0) }
      else fields.push({ field: check(all[i]) })
    }
    // WHERE
    const ends  = ['order', 'group', 'limit'].map(at).filter(i => i > 0)
    const where = at('where')
    let test = () => true
    if (where > 0) {
      const t = all.slice(where + 1, Math.min(all.length, ...ends))
      let i = 0
      const or  = () => { let left = and(); while (t[i]?.toLowerCase() === 'or')  { i++; const a = left, b = and(); left = r => a(r) || b(r) } return left }
      const and = () => { let left = one(); while (t[i]?.toLowerCase() === 'and') { i++; const a = left, b = one(); left = r => a(r) && b(r) } return left }
      const one = () => {
        if (t[i] === '(') { i++; const inner = or(); i++; return inner }
        const path = check(t[i++]), op = t[i++].toLowerCase()
        if (op === 'in') {
          i++
          if (t[i].toLowerCase() === 'select') {
            const start = i; for (let d = 1; d;) { i++; if (t[i] === '(') d++; if (t[i] === ')') d-- }
            const inner = this.select(t.slice(start, i).join(' '), tooling).map(r => r.Id); i++
            return r => inner.includes(get(r, path))
          }
          const list = new Set(); while (t[i] !== ')') { if (t[i] !== ',') list.add(String(plain(literal(t[i])))); i++ } i++
          return r => list.has(String(get(r, path))) || list.has(String(get(r, path)).slice(0, 15))
        }
        const value = literal(t[i++])
        if (op === 'like') {
          const re = new RegExp(`^${value.text.replace(/\\([%_])|[.*+?^${}()|[\]\\]|%|_/g, (m, e) => (e ? e : m === '%' ? '.*' : m === '_' ? '.' : `\\${m}`))}$`, 'is')
          return r => re.test(get(r, path) ?? '')
        }
        const v = plain(value)
        return r => { const x = get(r, path); return op === '=' ? same(x, v) : op === '!=' ? !same(x, v) : x != null && (op === '>=' ? x >= v : op === '<=' ? x <= v : op === '>' ? x > v : x < v) }
      }
      test = or()
      if (i < t.length) throw new Refused(`unexpected token: ${t[i]}`, 400, 'MALFORMED_QUERY')
    }
    return { object, rows: rows || [], fields, test, limit: at('limit') > 0 ? +all[at('limit') + 1] : Infinity, group: at('group') > 0 ? all[at('group') + 2] : null }
  }

  select(soql, tooling = false) {
    const q = this.parse(soql, tooling)
    let rows = q.rows.filter(q.test)
    if (q.group) {
      const groups = new Map()
      for (const r of rows) { const k = get(r, q.group); groups.set(k, (groups.get(k) || 0) + 1) }
      return [...groups].map(([k, n]) => Object.fromEntries(q.fields.map(f => [f.count ? f.as : f.field, f.count ? n : k])))
    }
    if (q.fields.length === 1 && q.fields[0].count && !q.fields[0].field) return Object.assign([], { total: rows.length })
    rows = rows.slice(0, q.limit)
    if (q.object === 'MetadataComponentDependency') rows = rows.slice(0, 2000)
    return rows.map(row => {
      const out = { attributes: { type: q.object } }
      for (const { field } of q.fields) {
        const parts = field.split('.')
        let from = row, to = out
        for (const p of parts.slice(0, -1)) {
          from = from == null ? null : get(from, p)
          if (from == null) { to[p] = to[p] ?? null; to = null; break }
          to = to[p] ??= { attributes: {} }
        }
        if (to) to[parts.at(-1)] = get(from, parts.at(-1)) ?? null
      }
      return out
    })
  }

  /** One page, like /query and /query/01g…-2000 */
  page(soql, tooling, cursor) {
    let all, from = 0
    if (cursor) { [all, from] = this.cursors.get(cursor) || []; if (!all) throw new Refused('invalid query locator', 400, 'INVALID_QUERY_LOCATOR') }
    else { this.queries.push(soql); all = this.select(soql, tooling) }
    const to = from + this.pageSize, done = to >= all.length
    let next
    if (!done) { next = `01gFAKE${++this.next}-${to}`; this.cursors.set(next, [all, to]) }
    return { totalSize: all.total ?? all.length, done, records: all.slice(from, to), ...(next ? { nextRecordsUrl: `/services/data/v68.0/${tooling ? 'tooling/' : ''}query/${next}` } : {}) }
  }

  record(type, id) {
    const row = (this.rows.tooling[type] || []).find(r => r.Id === id)
    if (!row) throw new Refused('The requested resource does not exist', 404, 'NOT_FOUND')
    return { ...row, Metadata: this.metadata[id] ?? null }
  }

  insert(object, records) {
    const { fields, prefix } = this.describe(object)
    return records.map(({ attributes, ...record }) => {
      const fail = (statusCode, message) => ({ success: false, errors: [{ statusCode, message }] })
      for (const key of Object.keys(record)) if (!fields.find(f => f.name === key && f.createable)) return fail('INVALID_FIELD_FOR_INSERT_UPDATE', `Unable to create/update fields: ${key}`)
      const missing = fields.filter(f => f.createable && !f.nillable && !f.defaultedOnCreate && f.type !== 'boolean' && record[f.name] == null).map(f => f.name)
      if (missing.length) return fail('REQUIRED_FIELD_MISSING', `Required fields are missing: [${missing}]`)
      const problem = this.badLink(fields, record) || this.refuse(object, record)
      if (problem) return typeof problem === 'string' ? fail('CUSTOM', problem) : problem
      const id = `${prefix || 'a00'}NEW${String(++this.next).padStart(9, '0')}AAA`
      this.rows.data[object].push({ Id: id, ...record })
      this.onInsert?.(object, record)
      return { id, success: true, errors: [] }
    })
  }

  update(object, records) {
    const { fields } = this.describe(object)
    return records.map(({ attributes, id, ...record }) => {
      const row = this.rows.data[object].find(r => r.Id === id)
      const problem = !row ? 'invalid cross reference id' : this.badLink(fields, record)
      if (problem) return { id, success: false, errors: [{ message: problem }] }
      Object.assign(row, record)
      return { id, success: true, errors: [] }
    })
  }

  badLink(fields, record) {
    for (const f of fields) {
      if (f.type !== 'reference' || !record[f.name]) continue
      if (!Object.values(this.rows.data).some(rows => rows.some(r => r.Id === record[f.name]))) return `invalid cross reference id: ${record[f.name]}`
    }
    return ''
  }
}

const code = err => Object.assign(err, { code: err.code || 'ERROR' })

/** The same methods as OrgClient (lib/sf/client.js), but answered by the pretend org. */
export function fakeClient(org, { signal } = {}) {
  const step = async work => { signal?.throwIfAborted(); await null; try { return structuredClone(await work()) } catch (err) { throw code(err) } }
  const client = {
    instanceUrl: org.url,
    with: options => fakeClient(org, { signal, ...options }),
    queryPage: (soql, { tooling, next } = {}) => step(() => {
      if (soql?.length > 15_000) throw new Refused('This query is too long for Salesforce.', 400, 'QUERY_TOO_LONG')
      return org.page(soql, tooling ?? /\/tooling\//.test(next || ''), next?.split('/').pop())
    }),
    async query(soql, { tooling = false, onPage } = {}) {
      const records = []
      let page = await client.queryPage(soql, { tooling })
      for (;;) {
        records.push(...page.records); onPage?.(records.length, page.totalSize)
        if (!page.nextRecordsUrl) return records
        page = await client.queryPage(null, { next: page.nextRecordsUrl })
      }
    },
    tooling:  (soql, o) => client.query(soql, { ...o, tooling: true }),
    record:   (type, id) => step(() => org.record(type, id)),
    describe: name => step(() => org.describe(name)),
    objects:  () => step(() => Object.values(org.objects).map(({ name, label, custom, createable, prefix }) => ({ name, label, custom, createable, prefix }))),
    file:     (kind, id) => step(() => { if (!org.files[id]) throw new Refused('The file is gone', 404); return org.files[id] }),
    limits:   () => step(() => org.limits),
    compile:  () => step(() => org.compile),
    reportExcel: id => step(() => new Uint8Array([80, 75, 3, 4, id.length])),
    reportJson:  id => step(() => org.reports[id]),
    insert:   (object, records) => step(() => org.insert(object, records)),
    update:   (object, records) => step(() => org.update(object, records)),
    metadataTypes: () => step(() => org.types),
    metadataList:  queries => step(() => queries.flatMap(q => org.items[q.folder ? `${q.type}/${q.folder}` : q.type] || [])),
    switchItem: ({ type, id, active, versionNumber }) => step(() => {
      const problem = org.refuse(type, { id, active })
      if (problem) throw new Refused(problem)
      if (type === 'FlowDefinition') {
        const d = org.rows.tooling.FlowDefinition.find(r => r.Id === id)
        d.ActiveVersionId = active ? org.rows.tooling.Flow.find(f => f.DefinitionId === id && f.VersionNumber === versionNumber).Id : null
      } else {
        org.metadata[id] = { ...org.metadata[id], active }
        const row = org.rows.tooling[type].find(r => r.Id === id)
        if ('Active' in row) row.Active = active
      }
      return { success: true }
    }),
    startDeploy:  triggers => step(() => { const id = `0Af${String(++org.next).padStart(12, "0")}AAA`; org.deploys.set(id, { triggers, polls: 0 }); return { id } }),
    cancelDeploy: id => step(() => { org.deploys.get(id).canceled = true; return {} }),
    deployState:  id => step(() => {
      const d = org.deploys.get(id)
      if (++d.polls < 2 && !d.canceled) return { done: false, status: 'InProgress', testsRun: 1, testsAll: 4, problems: [] }
      if (d.canceled) return { done: true, success: false, status: 'Canceled', problems: [] }
      if (org.testsFail) return { done: true, success: false, status: 'Failed', problems: [{ name: 'AccountTest', problem: 'Assertion failed' }] }
      for (const t of d.triggers) org.rows.tooling.ApexTrigger.find(r => r.Id === t.id).Status = t.active ? 'Active' : 'Inactive'
      return { done: true, success: true, status: 'Succeeded', problems: [] }
    }),
  }
  return client
}

/** A job like the one hooks/useJob.js makes. `files` collects what would be downloaded. */
export function fakeJob(org, { signal = new AbortController().signal } = {}) {
  const job = {
    client: fakeClient(org, { signal }), org: org.name, signal, files: [], logs: [], views: [], percents: [],
    progress: (percent, text) => job.percents.push([percent, text]),
    log:  (kind, text) => job.logs.push([kind, text]),
    show: view => job.views.push(structuredClone(view)),
    file: file => job.files.push(file),
  }
  return job
}
