'use client'

import { useMemo, useState } from 'react'
import JobPanel from '@/components/ui/JobPanel'
import { Card, DataTable, Empty, Field, Note, SearchBox, ToolPage } from '@/components/ui/parts'
import { useOrg } from '@/components/OrgProvider'
import { useJob } from '@/hooks/useJob'
import { count } from '@/lib/sf/util'
import { saveFile } from '@/lib/files/download'
import { loadSetupChanges, setupChangesFile } from '@/lib/tools/audit'

const DAYS = [[1, 'Last 24 hours'], [7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days'], [180, 'Everything (180 days)']]
const names = (items, key) => [...new Set(items.map(i => i[key]))].sort((a, b) => a.localeCompare(b))

export default function ChangesPage() {
  const { session } = useOrg()
  const [days,    setDays]    = useState(30)
  const [data,    setData]    = useState(null)
  const [who,     setWho]     = useState('')
  const [section, setSection] = useState('')
  const [search,  setSearch]  = useState('')
  const job = useJob()

  const load = () => job.run(async j => {
    setData(null); setWho(''); setSection('')
    setData(await loadSetupChanges(j, { days }))
    return { tone: 'good', title: 'Loaded', numbers: [], notes: [] }
  })
  const items   = data?.items || []
  const visible = useMemo(() => {
    const words = search.toLowerCase().trim()
    return (data?.items || []).filter(i => (!who || i.who === who) && (!section || i.section === section) && (!words || i.what.toLowerCase().includes(words)))
  }, [data, who, section, search])

  return (
    <ToolPage id="changes" wide>
      <Card title="Which time?">
        <div className="row">
          <Field label="Time">{id => <select id={id} value={days} onChange={e => setDays(Number(e.target.value))} disabled={job.running}>{DAYS.map(([n, text]) => <option key={n} value={n}>{text}</option>)}</select>}</Field>
          <button type="button" className="btn primary" disabled={job.running} onClick={load}>Show changes</button>
        </div>
      </Card>
      <JobPanel job={job} hideWhenDone />
      {data && (
        <Card title={count(visible.length, 'change')} actions={<button type="button" className="btn small" disabled={!visible.length} onClick={async () => saveFile(await setupChangesFile(visible, session.org?.name || session.instanceUrl.replace('https://', '')))}>Save as Excel</button>}>
          {data.cut && <Note tone="warn">There are more changes than this page can load. Choose a shorter time to see all of them.</Note>}
          <SearchBox label="Search in the changes" value={search} onChange={setSearch} />
          <div className="fields">
            <Field label="Person">{id => <select id={id} value={who} onChange={e => setWho(e.target.value)}><option value="">Everybody</option>{names(items, 'who').map(n => <option key={n}>{n}</option>)}</select>}</Field>
            <Field label="Part of Setup">{id => <select id={id} value={section} onChange={e => setSection(e.target.value)}><option value="">All parts</option>{names(items, 'section').map(n => <option key={n}>{n}</option>)}</select>}</Field>
          </div>
          {visible.length
            ? <DataTable key={[who, section, search].join('|')} label="Setup changes" headers={['Date', 'Who', 'Part of Setup', 'What changed']} rows={visible.map(i => [i.date, i.by ? `${i.who} (login as: ${i.by})` : i.who, i.section, i.what])}
                render={(value, c) => (c === 0 ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : undefined)} />
            : <Empty title="Nothing found">{!items.length && 'Nobody changed anything in Setup in this time.'}</Empty>}
        </Card>
      )}
    </ToolPage>
  )
}
