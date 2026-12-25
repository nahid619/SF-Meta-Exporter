/** Every tool of the app, in one place: menu, dashboard, login page and page titles all read this. */
export const GROUPS = [
  {
    title: 'Export',
    hue: 'var(--hue-export)',
    tools: [
      {
        id: 'picklist', icon: 'list', name: 'Picklists', short: 'All picklist fields and their values.',
        about: ['You get every picklist field of the chosen objects, with active and inactive values.', 'Inactive values need the "View Setup and Configuration" permission. Without it you only get the active ones, and the app tells you.'],
      },
      {
        id: 'metadata', icon: 'fields', name: 'Fields and Metadata', short: 'Fields, layouts, record types and where fields are used.',
        about: ['You get one line per field: type, length, formula, required, Track History and more.', 'Where a field is used is a guide, not a proof. The file lists what was checked. "Nothing found" does not mean that a field is safe to delete.'],
      },
      {
        id: 'reports', icon: 'chart', name: 'Reports', short: 'Many reports at once, as Excel or CSV.',
        about: ['Excel files look like the export from Salesforce. CSV files have one line per row, with the groups in front.', 'Salesforce gives at most 2,000 rows per report here. The app tells you when a report was cut.'],
      },
      {
        id: 'permissions', icon: 'key', name: 'Permissions', short: 'Who can read and change what.',
        about: ['You get the object permissions of all profiles, permission sets and permission set groups. If you want, also the permissions of each field.', 'Sharing rules and role access are not included. They decide which records a user sees.'],
      },
    ],
  },
  {
    title: 'Data',
    hue: 'var(--hue-data)',
    tools: [
      {
        id: 'soql', icon: 'code', name: 'SOQL Runner', short: 'Run a query, sort the result, save it.',
        about: ['Every query that Salesforce accepts works here. Only reading is possible.', 'The export always has all rows, also the ones that are not on the screen yet.'],
      },
      {
        id: 'files', icon: 'folder', name: 'Files', short: 'Download Salesforce Files as a ZIP.',
        about: ['You get the files that are linked to the chosen objects, or all files that you can see.', 'More than 400 MB is split into several ZIPs. Keep this tab open until it is finished.'],
      },
      {
        id: 'attachment', icon: 'clip', name: 'Attachments', short: 'Download the old Attachments.',
        about: ['Attachments are the older kind of files in Salesforce. Newer orgs mostly use Files.', 'More than 400 MB is split into several ZIPs. Keep this tab open until it is finished.'],
      },
      {
        id: 'backup', icon: 'save', name: 'Backup and Restore', short: 'Save records, and put them back.',
        about: ['A backup has the records of the chosen objects that you can see. It has no files and no settings.', 'A restore always makes new records. It never changes or deletes existing ones. The preview shows what will happen first.'],
      },
    ],
  },
  {
    title: 'Automation',
    hue: 'var(--hue-automation)',
    tools: [
      {
        id: 'automation', icon: 'flow', name: 'Automation List', short: 'Everything that runs by itself, per object.',
        about: ['You see flows, triggers, validation rules, workflow rules and more, in the order in which Salesforce runs them.', 'Two items of the same kind, like two triggers on one object, have no fixed order. Escalation and entitlement rules are not in the list.'],
      },
      {
        id: 'switch', icon: 'power', name: 'SF Switch', short: 'Turn rules, flows and triggers on or off.',
        about: ['You choose first. Nothing changes until you confirm the list of changes.', 'Apex triggers are changed with a deployment. In production Salesforce runs your tests first, so this can take several minutes and fails when a test fails.', 'Items from installed packages cannot always be changed.'],
      },
    ],
  },
  {
    title: 'Org',
    hue: 'var(--hue-org)',
    tools: [
      {
        id: 'health', icon: 'heart', name: 'Org Health', short: 'Old versions, test coverage, limits.',
        about: ['The checks only read. Nothing in your org is changed.', 'The test coverage comes from the last time your tests ran. Items of installed packages are not counted.'],
      },
      {
        id: 'changes', icon: 'clock', name: 'Setup Changes', short: 'Who changed what in Setup.',
        about: ['Salesforce keeps these changes for about 180 days.', 'You need permission to see the Setup Audit Trail.'],
      },
      {
        id: 'package-xml', icon: 'box', name: 'package.xml Maker', short: 'Choose items, get the file for a deployment.',
        about: ['Choose a type on the left, then its items. The file is made while you choose.', '"All of this type" writes a star. Salesforce does not accept a star for reports, dashboards, documents and email templates, and it leaves out standard objects.'],
      },
      {
        id: 'compare', icon: 'compare', name: 'Compare Orgs', short: 'The differences between two orgs.',
        about: ['You log in to a second org on this page. Your first login stays as it is.', 'Compared are fields, picklist values, record types, validation rules, triggers and record-triggered flows. For flows only the name, state and trigger are compared, not the steps inside.', 'Both users need the same permissions. A field that one user cannot see looks like a missing field.'],
      },
    ],
  },
]

export const TOOLS = GROUPS.flatMap(g => g.tools)
export const toolById = id => TOOLS.find(t => t.id === id)
