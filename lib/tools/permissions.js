import { count, inList, isFatal, timestamp, yes } from '../sf/util.js'
import { EXCEL_TYPE, toExcel } from '../files/excel.js'

const PARENT = 'Parent.Id, Parent.Label, Parent.Name, Parent.IsOwnedByProfile, Parent.Profile.Name, Parent.Type'

function holder(parent, users) {
  const isProfile = parent.IsOwnedByProfile
  const isGroup   = parent.Type === 'Group'
  return {
    id:    parent.Id,
    kind:  isProfile ? 'Profile' : isGroup ? 'Permission Set Group' : 'Permission Set',
    name:  isProfile ? parent.Profile?.Name || parent.Name : parent.Label || parent.Name,
    users: users.get(parent.Id) || 0,
  }
}

/**
 * Who can see and change what.
 * @param {{ objects: string[], fields: boolean, onlyUsed: boolean }} options
 *   onlyUsed: leave out profiles and permission sets that no active user has
 */
export async function exportPermissions(job, { objects, fields: withFields, onlyUsed }) {
  const { client } = job
  job.progress(2, 'Counting users')
  const users = new Map()
  let usersKnown = true
  try {
    // A profile is stored as a hidden permission set, so this one question covers both.
    for (const r of await client.query('SELECT PermissionSetId, COUNT(Id) n FROM PermissionSetAssignment WHERE Assignee.IsActive = true GROUP BY PermissionSetId')) users.set(r.PermissionSetId, r.n)
  } catch (err) {
    if (isFatal(err)) throw err
    usersKnown = false
    job.log('warn', `The number of users could not be read (${err.message})`)
  }
  const keep = h => !onlyUsed || !usersKnown || h.users > 0

  job.progress(8, 'Reading object permissions')
  const objectQuery = extra => client.query(
    `SELECT ${PARENT}, SobjectType, PermissionsRead, PermissionsCreate, PermissionsEdit, PermissionsDelete, PermissionsViewAllRecords, PermissionsModifyAllRecords${extra} ` +
    `FROM ObjectPermissions WHERE SobjectType IN ${inList(objects)} ORDER BY SobjectType`)
  let viewAll = true
  const found = await objectQuery(', PermissionsViewAllFields').catch(err => {
    if (isFatal(err)) throw err
    viewAll = false // an org without "View All Fields"
    return objectQuery('')
  })
  const objectRows = found
    .map(r => ({ r, h: holder(r.Parent, users) })).filter(({ h }) => keep(h))
    .sort((a, b) => a.r.SobjectType.localeCompare(b.r.SobjectType) || a.h.kind.localeCompare(b.h.kind) || a.h.name.localeCompare(b.h.name))
  job.log('success', `Object permissions: ${objectRows.length}`)

  const sheets = [{
    name: 'Object Permissions', title: 'Who can use these objects', note: 'Profiles, permission sets and permission set groups',
    headers: ['Object', 'Type', 'Name', ...(usersKnown ? ['Active Users'] : []), 'Read', 'Create', 'Edit', 'Delete', 'View All', 'Modify All', ...(viewAll ? ['View All Fields'] : [])],
    rows: objectRows.map(({ r, h }) => [
      r.SobjectType, h.kind, h.name, ...(usersKnown ? [h.users] : []), yes(r.PermissionsRead), yes(r.PermissionsCreate), yes(r.PermissionsEdit), yes(r.PermissionsDelete),
      yes(r.PermissionsViewAllRecords), yes(r.PermissionsModifyAllRecords), ...(viewAll ? [yes(r.PermissionsViewAllFields)] : []),
    ]),
  }]

  let failed = 0, fieldCount = 0
  const strong = objectRows.filter(({ r }) => r.PermissionsModifyAllRecords).length
  for (const [i, object] of (withFields ? objects : []).entries()) {
    job.progress(15 + (i / objects.length) * 75, `Field permissions of ${object}`)
    try {
      const [describe, list] = await Promise.all([
        client.describe(object),
        client.query(`SELECT ${PARENT}, Field, PermissionsRead, PermissionsEdit FROM FieldPermissions WHERE SobjectType = '${object}'`),
      ])
      const holders = new Map(), cells = new Map()
      for (const r of list) {
        const h = holder(r.Parent, users)
        if (!keep(h)) continue
        holders.set(h.id, h)
        cells.set(`${r.Field.split('.').pop().toLowerCase()}|${h.id}`, r.PermissionsEdit ? 'Edit' : r.PermissionsRead ? 'Read' : '')
      }
      const columns  = [...holders.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name))
      const hasRules = new Set(list.map(r => r.Field.split('.').pop().toLowerCase()))
      const rows = describe.fields.map(f => {
        const key = f.name.toLowerCase()
        const fixed = !f.permissionable && !hasRules.has(key)
        return [f.label, f.name, fixed ? 'No field permission: follows the object' : '', ...columns.map(h => cells.get(`${key}|${h.id}`) || '')]
      })
      fieldCount += rows.length
      sheets.push({
        name: object, title: `Fields of ${object}: who can read or edit them`, note: 'Edit = can read and change · Read = can only read · empty = no access',
        headers: ['Field Label', 'Field', 'Note', ...columns.map(h => `${h.name} (${h.kind})`)], rows,
      })
      job.log('success', `${object}: ${count(rows.length, 'field')}, ${count(columns.length, 'profile or permission set', 'profiles and permission sets')}`)
    } catch (err) {
      if (isFatal(err)) throw err
      failed++
      job.log('error', `${object}: ${err.message}`)
    }
  }

  job.progress(94, 'Making the file')
  const summary = [
    ['Permissions export', job.org], ['Date', new Date().toLocaleString()], ['Objects', objects.join(', ')],
    ['Good to know', 'A user gets everything from the profile and all permission sets together.'],
    ['Good to know', 'Sharing rules and record access are not in this file. A muting permission set in a group can take rights away; the group line already shows the result.'],
  ]
  job.file({ name: `permissions_export_${timestamp()}.xlsx`, data: await toExcel(sheets, { summary }), type: EXCEL_TYPE })
  return {
    tone:    failed ? 'warn' : 'good',
    title:   failed ? `Finished, but ${count(failed, 'object')} failed` : 'Your permissions list is ready',
    numbers: [['Objects', objects.length], ['Profiles and sets', new Set(objectRows.map(x => x.h.id)).size], ...(withFields ? [['Fields', fieldCount]] : []), ['Can modify all', strong]],
    notes:   [
      strong > 0 && '"Can modify all" counts the profiles and permission sets that can change and delete every record of an object. Keep this number small.',
      'Sharing rules are not included. They decide which records a user sees.',
    ].filter(Boolean),
  }
}
