'use client'

import { useMemo, useState } from 'react'
import JobPanel from '@/components/ui/JobPanel'
import { Card, DataTable, Empty, Field, Note, SearchBox, ToolPage } from '@/components/ui/parts'
import { useJob } from '@/hooks/useJob'
import { count } from '@/lib/sf/util'
import { automationFile, listAutomation, stateText } from '@/lib/tools/automation'
import { saveFile } from '@/lib/files/download'
import { useOrg } from '@/components/OrgProvider'

export default function AutomationPage() {
  const { session } = useOrg()
  const [data,   setData]   = useState(null)
  const [object, setObject] = useState('')
  const [type,   setType]   = useState('')
  const [state,  setState]  = useState('')
  const [search, setSearch] = useState('')
  const job = useJob()

  const load = () => job.run(async j => {
    setData(null)
    setData(await listAutomation(j))
    return { tone: 'good', title: 'Loaded', numbers: [], notes: [] }
  })

  const objects = useMemo(() => [...new Set((data?.items || []).map(i => i.object).filter(Boolean))], [data])
  const types   = useMemo(() => [...new Set((data?.items || []).map(i => i.type))].sort(), [data])
  const visible = useMemo(() => {
    const words = search.toLowerCase().trim()
    return (data?.items || []).filter(i =>
      (!object || i.object === object) && (!type || i.type === type) && (!state || stateText(i.active) === state) && (!words || i.name.toLowerCase().includes(words)))
  }, [data, object, type, state, search])
  const old = (data?.items || []).filter(i => i.old && i.active).length

  return (
    <ToolPage id="automation" wide>
      {!data && !job.running && <Card title="Load the list" note="This only reads. It can take a minute in a large org."><button type="button" className="btn primary" onClick={load}>Show my automation</button></Card>}
      <JobPanel job={job} hideWhenDone />
      {data && (
        <>
          {data.problems.map(p => <Note key={p} tone="warn">{p}</Note>)}
          {old > 0 && <Note tone="warn" title={`${count(old, 'active item')} of an old kind`}>Workflow rules and Process Builder still run, but Salesforce ended their support in December 2025. Move them to flows.</Note>}
          <Card title={count(visible.length, 'item')} actions={
            <div className="card-actions">
              <button type="button" className="btn small" disabled={job.running} onClick={load}>Reload</button>
              <button type="button" className="btn small" disabled={!visible.length} onClick={async () => saveFile(await automationFile(visible, session.org?.name || session.instanceUrl.replace('https://', '')))}>Save as Excel</button>
            </div>
          }>
            <SearchBox label="Search by name" value={search} onChange={setSearch} />
            <div className="fields three">
              <Field label="Object">{id => <select id={id} value={object} onChange={e => setObject(e.target.value)}><option value="">All objects</option>{objects.map(o => <option key={o}>{o}</option>)}</select>}</Field>
              <Field label="Type">{id => <select id={id} value={type} onChange={e => setType(e.target.value)}><option value="">All types</option>{types.map(t => <option key={t}>{t}</option>)}</select>}</Field>
              <Field label="State">{id => <select id={id} value={state} onChange={e => setState(e.target.value)}><option value="">On and off</option><option>On</option><option>Off</option></select>}</Field>
            </div>
            {visible.length
              ? <DataTable key={[object, type, state, search].join('|')} label="Automation" headers={['Object', 'Type', 'Name', 'State', 'When it runs']} rows={visible.map(i => [i.object || '(no object)', i.type, i.name, stateText(i.active), i.when])}
                  render={(value, c) => (c === 3 ? <span className={`pill ${value === 'On' ? 'good' : 'off'}`}>{value}</span> : undefined)} />
              : <Empty title="Nothing found" />}
            {object && <p className="hint">The order of the lines is the order in which Salesforce runs them when a record is saved.</p>}
          </Card>
        </>
      )}
    </ToolPage>
  )
}
