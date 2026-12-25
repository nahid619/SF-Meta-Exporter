import { FakeOrg } from './fakeOrg.mjs'

const id = (prefix, n) => `${prefix}${String(n).padStart(12, '0')}AAA`
const ref = (name, to, more) => ({ name, type: 'reference', referenceTo: [].concat(to), relationshipName: name.replace(/Id$/, ''), ...more })
const values = (...list) => list.map(v => ({ label: v, value: v, active: true }))

/** An org with a bit of everything, also the things that used to go wrong. */
export function sampleOrg(options = {}) {
  const org = new FakeOrg(options)
  const accounts = 5, U1 = id('005', 1), U2 = id('005', 2)

  org.object('User', { prefix: '005', createable: false, fields: [{ name: 'Id', type: 'id', createable: false }, { name: 'Name' }, { name: 'Username' }], rows: [
    { Id: U1, Name: 'নাহিদ হাসান', Username: 'nahid@acme.test', IsActive: true }, { Id: U2, Name: 'Old User', Username: 'old@acme.test', IsActive: false },
  ] })
  org.object('Account', { label: 'Account', prefix: '001', fields: [
    { name: 'Id', type: 'id', createable: false, updateable: false }, { name: 'Name', label: 'Account Name', nillable: false, length: 255, nameField: true },
    { name: 'Industry', type: 'picklist', picklistValues: values('Banking', 'Media') }, { name: 'Rating__c', label: 'Rating', type: 'picklist', custom: true, picklistValues: values('Hot') },
    { name: 'Region__c', label: 'Region', type: 'picklist', custom: true, picklistValues: values('Dhaka') },
    { name: 'AnnualRevenue', type: 'currency', precision: 18, scale: 0 }, { name: 'IsActive__c', type: 'boolean', nillable: false },
    ref('ParentId', 'Account'), ref('OwnerId', 'User', { nillable: false, defaultedOnCreate: true }), ref('RecordTypeId', 'RecordType'), ref('Main_Contact__c', 'Contact'),
    { name: 'BillingAddress', type: 'address', createable: false }, { name: 'Notes__c', type: 'textarea', length: 32000 },
  ], rows: Array.from({ length: accounts }, (_, i) => ({
    Id: id('001', i + 1), Name: i === 1 ? 'রহিম ট্রেডার্স, "ঢাকা"' : `Account ${i + 1}`, Industry: 'Banking', AnnualRevenue: 1000 * i, IsActive__c: i % 2 === 0,
    ParentId: i === 0 ? id('001', 3) : null, OwnerId: i === 4 ? U2 : U1, RecordTypeId: id('012', 1), Main_Contact__c: i === 0 ? id('003', 1) : null, Notes__c: i === 0 ? 'line 1\nline 2' : null,
  })) })
  org.object('Contact', { prefix: '003', fields: [
    { name: 'Id', type: 'id', createable: false }, { name: 'LastName', nillable: false }, ref('AccountId', 'Account'), ref('ReportsToId', 'Contact'), ref('OwnerId', 'User', { nillable: false, defaultedOnCreate: true }),
  ], rows: [1, 2, 3].map(n => ({ Id: id('003', n), LastName: `Contact ${n}`, AccountId: id('001', n), ReportsToId: n === 1 ? id('003', 3) : null, OwnerId: U1 })) })
  org.object('Invoice__c', { label: 'Invoice', prefix: 'a01', fields: [
    { name: 'Id', type: 'id', createable: false }, { name: 'Name' }, { name: 'Amount__c', label: 'Amount', type: 'currency', precision: 16, scale: 2, custom: true }, ref('Account__c', 'Account', { custom: true, relationshipOrder: 0, nillable: false }),
  ], rows: [{ Id: id('a01', 1), Name: 'INV-1', Amount__c: 12.5, Account__c: id('001', 1) }] })
  const invoice = org.rows.tooling.EntityDefinition[0].DurableId // custom objects are stored as an Id

  org.rows.data.RecordType = [{ Id: id('012', 1), Name: 'Customer', DeveloperName: 'Customer', SobjectType: 'Account', IsActive: true, Description: 'Buys from us' }]

  Object.assign(org.rows.tooling, {
    FieldDefinition: [
      { QualifiedApiName: 'Name', EntityDefinition: { QualifiedApiName: 'Account' }, Description: null, IsFieldHistoryTracked: true, IsIndexed: true },
      { QualifiedApiName: 'Rating__c', EntityDefinition: { QualifiedApiName: 'Account' }, Description: 'How important', IsFieldHistoryTracked: false, SecurityClassification: 'Internal', ComplianceGroup: 'GDPR;HIPAA', BusinessStatus: 'Active', BusinessOwnerId: U1 },
      { QualifiedApiName: 'Amount__c', EntityDefinition: { QualifiedApiName: 'Invoice__c' }, Description: 'Total with tax', IsFieldHistoryTracked: true },
    ],
    CustomField: [
      { Id: id('00N', 1), DeveloperName: 'Rating', TableEnumOrId: 'Account' }, { Id: id('00N', 2), DeveloperName: 'Region', TableEnumOrId: 'Account' }, { Id: id('00N', 3), DeveloperName: 'Amount', TableEnumOrId: invoice },
    ],
    GlobalValueSet: [{ Id: id('0Nt', 1), MasterLabel: 'Regions', FullName: 'Regions' }],
    ValidationRule: [
      { Id: id('03d', 1), Active: true, ValidationName: 'Name_Needed', EntityDefinition: { QualifiedApiName: 'Account' }, ErrorMessage: 'Add a rating' },
      { Id: id('03d', 2), Active: false, ValidationName: 'Amount_Positive', EntityDefinition: { QualifiedApiName: 'Invoice__c' }, ErrorMessage: 'Too low' },
    ],
    WorkflowRule: [{ Id: id('01Q', 1), Name: 'Old Alert', TableEnumOrId: invoice }],
    FlowDefinition: [
      { Id: id('300', 1), DeveloperName: 'Account_After', MasterLabel: 'Account After', ActiveVersionId: id('301', 1), LatestVersionId: id('301', 2) },
      { Id: id('300', 2), DeveloperName: 'Old_Process', MasterLabel: 'Old Process', ActiveVersionId: id('301', 3), LatestVersionId: id('301', 3) },
    ],
    Flow: [
      { Id: id('301', 1), DefinitionId: id('300', 1), MasterLabel: 'Account After', VersionNumber: 1, ProcessType: 'AutoLaunchedFlow', Status: 'Active', ApiVersion: 60 },
      { Id: id('301', 2), DefinitionId: id('300', 1), MasterLabel: 'Account After', VersionNumber: 2, ProcessType: 'AutoLaunchedFlow', Status: 'Draft', ApiVersion: 68 },
      { Id: id('301', 3), DefinitionId: id('300', 2), MasterLabel: 'Old Process', VersionNumber: 1, ProcessType: 'Workflow', Status: 'Active', ApiVersion: 45 },
    ],
    ApexTrigger: [
      { Id: id('01q', 1), Name: 'AccountTrigger', TableEnumOrId: 'Account', Status: 'Active', ApiVersion: 38, Body: 'trigger AccountTrigger on Account (before insert) { for (Account a : Trigger.new) a.Industry = null; }', UsageBeforeInsert: true, UsageAfterUpdate: true },
      { Id: id('01q', 2), Name: 'AccountTwo', TableEnumOrId: 'Account', Status: 'Active', ApiVersion: 60, Body: 'trigger', UsageAfterInsert: true },
      { Id: id('01q', 3), Name: 'InvoiceTrigger', TableEnumOrId: invoice, Status: 'Inactive', ApiVersion: 60, Body: 'x', UsageAfterInsert: true },
      { Id: id('01q', 4), Name: 'Locked', NamespacePrefix: 'pkg', TableEnumOrId: 'Contact', Status: 'Active', ApiVersion: 60, Body: '(hidden)', UsageAfterInsert: true },
    ],
    ApexClass: [{ Id: id('01p', 1), Name: 'Billing', ApiVersion: 68, Body: 'Invoice__c.Amount__c.getDescribe();' }], ApexPage: [], ApexComponent: [], LightningComponentBundle: [], AuraDefinitionBundle: [],
    ApexOrgWideCoverage: [{ PercentCovered: 81 }],
    ApexCodeCoverageAggregate: [{ ApexClassOrTrigger: { Name: 'Billing' }, NumLinesCovered: 1, NumLinesUncovered: 9 }, { ApexClassOrTrigger: { Name: 'AccountTrigger' }, NumLinesCovered: 9, NumLinesUncovered: 1 }],
    Layout: [{ Id: id('00h', 1), Name: 'Invoice Layout', TableEnumOrId: invoice }], RecordType: [{ Id: id('012', 1), Name: 'Customer', SobjectType: 'Account' }], WebLink: [],
    FlexiPage: [{ Id: id('0M0', 1), MasterLabel: 'Invoice Page', DeveloperName: 'Invoice_Page', Type: 'RecordPage', EntityDefinitionId: invoice, LastModifiedDate: '2026-01-01T00:00:00.000+0000' }],
    MetadataComponentDependency: [{ MetadataComponentName: 'Rating Card', MetadataComponentType: 'LightningComponentBundle', RefMetadataComponentId: id('00N', 1) }],
  })
  Object.assign(org.metadata, {
    [id('00N', 1)]: { valueSet: { valueSetDefinition: { value: [{ valueName: 'Hot', label: 'Hot', isActive: null }, { valueName: 'Cold', label: 'Cold', isActive: false }] } } },
    [id('00N', 2)]: { valueSet: { valueSetName: 'Regions' } }, [id('00N', 3)]: {},
    [id('0Nt', 1)]: { customValue: [{ valueName: 'Dhaka', label: 'ঢাকা' }, { valueName: 'Old', label: 'Old', isActive: false }] },
    [id('03d', 1)]: { active: true, errorConditionFormula: 'ISBLANK(TEXT(Rating__c)) && Name <> "Industry"', errorDisplayField: 'Rating__c' },
    [id('03d', 2)]: { active: false, errorConditionFormula: 'Amount__c <= 0' },
    [id('01Q', 1)]: { active: true, triggerType: 'onAllChanges', criteriaItems: [{ field: 'Invoice__c.Amount__c' }] },
    [id('301', 1)]: { start: { object: 'Account' }, decisions: [{ conditions: [{ leftValueReference: '$Record.Industry' }] }] },
    [id('301', 3)]: { processMetadataValues: [{ name: 'ObjectType', value: { stringValue: 'Contact' } }] },
    [id('00h', 1)]: { layoutSections: [{ label: 'Info', layoutColumns: [{ layoutItems: [{ field: 'Amount__c', behavior: 'Required' }, { emptySpace: true }] }] }], relatedLists: [{}] },
    [id('012', 1)]: { picklistValues: [{ picklist: 'Rating__c' }] },
  })

  const holder = (n, more) => ({ Id: id('0PS', n), Label: `Set ${n}`, Name: `Set_${n}`, IsOwnedByProfile: false, Type: 'Regular', Profile: null, ...more })
  const admin = holder(1, { IsOwnedByProfile: true, Type: 'Profile', Profile: { Name: 'System Administrator' } }), sales = holder(2, { Label: 'Sales' }), group = holder(3, { Label: 'Sales Group', Type: 'Group' })
  const objectPermission = (Parent, SobjectType, all) => ({ Parent, ParentId: Parent.Id, SobjectType, PermissionsRead: true, PermissionsCreate: all, PermissionsEdit: all, PermissionsDelete: all, PermissionsViewAllRecords: all, PermissionsModifyAllRecords: all })
  Object.assign(org.rows.data, {
    ObjectPermissions: [objectPermission(admin, 'Account', true), objectPermission(sales, 'Account', false), objectPermission(group, 'Contact', false)],
    FieldPermissions: [
      { Parent: admin, SobjectType: 'Account', Field: 'Account.Rating__c', PermissionsRead: true, PermissionsEdit: true }, { Parent: sales, SobjectType: 'Account', Field: 'Account.Rating__c', PermissionsRead: true, PermissionsEdit: false },
    ],
    PermissionSetAssignment: [{ PermissionSetId: admin.Id, Assignee: { IsActive: true } }, { PermissionSetId: admin.Id, Assignee: { IsActive: true } }, { PermissionSetId: sales.Id, Assignee: { IsActive: false } }],
    FlowDefinitionView: [
      { ApiName: 'Account_After', Label: 'Account After', ActiveVersionId: id('301', 1), LatestVersionId: id('301', 2), ProcessType: 'AutoLaunchedFlow', TriggerType: 'RecordAfterSave', RecordTriggerType: 'CreateAndUpdate', TriggerOrder: 10, TriggerObjectOrEvent: { QualifiedApiName: 'Account' } },
      { ApiName: 'Old_Process', Label: 'Old Process', ActiveVersionId: id('301', 3), LatestVersionId: id('301', 3), ProcessType: 'Workflow' },
      { ApiName: 'Screen', Label: 'Screen', ActiveVersionId: null, LatestVersionId: id('301', 3), ProcessType: 'Flow' },
    ],
    DuplicateRule: [{ MasterLabel: 'Same name', IsActive: true, SobjectType: 'Account' }], AssignmentRule: [{ Name: 'Standard', Active: true, SobjectType: 'Lead' }],
    ProcessDefinition: [{ Name: 'Approve invoice', State: 'Active', TableEnumOrId: invoice, Type: 'Approval' }],
    EmailTemplate: [{ Name: 'Hello', Subject: 'Hi', Body: 'Rating: {!Account.Rating__c}' }],
    SetupAuditTrail: [1, 40].map(days => ({ Id: id('0Ym', days), CreatedDate: new Date(Date.now() - days * 864e5).toISOString(), CreatedBy: { Name: 'Nahid', Username: 'nahid@acme.test' }, Section: 'Manage Users', Display: `Changed profile ${days}` })),
    Report: [{ Id: id('00O', 1), Name: 'Pipeline', FolderName: 'Sales', Format: 'Summary' }, { Id: id('00O', 2), Name: 'Pipeline', FolderName: 'Sales', Format: 'Tabular' }, { Id: id('00O', 3), Name: 'Both', FolderName: null, Format: 'MultiBlock' }],
    ContentDocument: [1, 2].map(n => ({ Id: id('069', n), Title: n === 1 ? 'বাংলা নাম '.repeat(40) : 'Offer', FileExtension: 'pdf', FileType: 'PDF', ContentSize: 5, CreatedDate: '2026-01-01T00:00:00Z', LastModifiedDate: '2026-01-01T00:00:00Z', OwnerId: U1, IsArchived: false })),
    ContentVersion: [[1, 1, 2, true], [2, 1, 1, false], [3, 2, 1, true]].map(([n, d, v, latest]) => ({ Id: id('068', n), ContentDocumentId: id('069', d), VersionNumber: String(v), IsLatest: latest, FileExtension: 'pdf', ContentSize: 5 })),
    ContentDocumentLink: [{ ContentDocumentId: id('069', 1), LinkedEntityId: id('001', 1), LinkedEntity: { Type: 'Account' } }],
    Attachment: [1, 2].map(n => ({ Id: id('00P', n), Name: 'Invoice.pdf', ParentId: id('001', 1), Parent: { Type: 'Account', Name: 'Account 1' }, ContentType: 'application/pdf', BodyLength: 5, CreatedDate: '2026-01-01T00:00:00Z' })),
  })
  for (const v of [...org.rows.data.ContentVersion, ...org.rows.data.Attachment]) org.files[v.Id] = new TextEncoder().encode('hello')

  const cell = (label, value = label) => ({ label, value })
  org.reports[id('00O', 1)] = {
    allData: true, hasDetailRows: true, reportMetadata: { reportFormat: 'SUMMARY', groupingsDown: [{ name: 'STAGE' }], groupingsAcross: [], detailColumns: ['NAME', 'AMOUNT'], aggregates: ['RowCount'] },
    reportExtendedMetadata: { detailColumnInfo: { NAME: { label: 'Name', dataType: 'string' }, AMOUNT: { label: 'Amount', dataType: 'currency' } }, groupingColumnInfo: { STAGE: { label: 'Stage' } }, aggregateColumnInfo: { RowCount: { label: 'Record Count', dataType: 'int' } } },
    groupingsDown: { groupings: [{ key: '0', label: 'Won', groupings: [] }, { key: '1', label: 'Lost', groupings: [] }] }, groupingsAcross: { groupings: [] },
    factMap: { '0!T': { rows: [{ dataCells: [cell('Deal, A'), cell('$10', { amount: 10, currency: 'USD' })] }] }, '1!T': { rows: [{ dataCells: [cell('Deal B'), cell('$5', { amount: 5 })] }] }, 'T!T': { rows: [] } },
  }
  org.reports[id('00O', 2)] = { ...org.reports[id('00O', 1)], allData: false, reportMetadata: { reportFormat: 'TABULAR', groupingsDown: [], groupingsAcross: [], detailColumns: ['NAME'] }, factMap: { 'T!T': { rows: [{ dataCells: [cell('One')] }] } } }
  org.reports[id('00O', 3)] = { reportMetadata: { reportFormat: 'MULTI_BLOCK' } }

  org.limits = { DataStorageMB: { Max: 100, Remaining: 5 }, FileStorageMB: { Max: 100, Remaining: 90 }, DailyApiRequests: { Max: 15000, Remaining: 14000 } }
  org.compile = { status: 'PARTIAL_FAILURE', results: [{ name: 'Good', success: true, problems: [], warnings: [{ line: 1, message: 'old' }] }, { name: 'Broken', namespace: null, success: false, problems: [{ line: 7, column: 2, message: 'Unknown variable' }] }] }
  org.types = [{ name: 'CustomObject', inFolder: false, children: ['CustomField', 'ValidationRule'] }, { name: 'ApexClass', inFolder: false, children: [] }, { name: 'Report', inFolder: true, children: [] }, { name: 'Flow', inFolder: false, children: [] }]
  org.items = {
    ApexClass: [{ fullName: 'Billing', state: 'unmanaged', namespace: '' }, { fullName: 'pkg__Hidden', state: 'installed', namespace: 'pkg' }],
    ReportFolder: ['Sales', 'A&B', 'C', 'D'].map(fullName => ({ fullName, state: '' })), 'Report/Sales': [{ fullName: 'Sales/Pipeline' }], 'Report/D': [{ fullName: 'D/Last' }],
    CustomObject: [{ fullName: 'Account' }, { fullName: 'Invoice__c' }], CustomField: [{ fullName: 'Account.Rating__c' }], Flow: [{ fullName: 'Account_After' }],
  }
  return org
}
export { id }
