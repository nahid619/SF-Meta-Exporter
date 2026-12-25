'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import JobPanel from '@/components/ui/JobPanel'
import { Card, Choice, Empty, Field, Note, SearchBox, ToolPage } from '@/components/ui/parts'
import { useOrg } from '@/components/OrgProvider'
import { useJob } from '@/hooks/useJob'
import { exportReports, listReports, ROW_LIMIT } from '@/lib/tools/reports'

const FORMATS = { Tabular: 'Tabular', Summary: 'Summary', Matrix: 'Matrix', MultiBlock: 'Joined' }

export default function ReportsPage() {
  const { client } = useOrg()
  const [reports, setReports] = useState(null)
  const [error,   setError]   = useState('')
  const [search,  setSearch]  = useState('')
  const [folder,  setFolder]  = useState('')
  const [chosen,  setChosen]  = useState(() => new Set())
  const [format,  setFormat]  = useState('excel')
  const job = useJob()

  const load = useCallback(() => {
    setError(''); setReports(null)
    listReports(client).then(setReports, err => setError(err.message))
  }, [client])
  useEffect(load, [load])

  const folders = useMemo(() => [...new Set((reports || []).map(r => r.folder))].sort((a, b) => a.localeCompare(b)), [reports])
  const visible = useMemo(() => {
    const words = search.toLowerCase().trim()
    return (reports || []).filter(r => (!folder || r.folder === folder) && (!words || r.name.toLowerCase().includes(words)))
  }, [reports, search, folder])
  const toggle = id => setChosen(old => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next })
  const joined = format === 'csv' && (reports || []).some(r => chosen.has(r.id) && r.format === 'MultiBlock')

  return (
    <ToolPage id="reports">
      <div className="two">
        <Card title="1. Choose reports" className="picker" actions={<span className="picker-count" role="status">{chosen.size ? `${chosen.size} chosen` : 'None chosen'}</span>}>
          <SearchBox label="Search reports" value={search} onChange={setSearch} />
          <Field label="Folder">{id => (
            <select id={id} value={folder} onChange={e => setFolder(e.target.value)}><option value="">All folders</option>{folders.map(f => <option key={f}>{f}</option>)}</select>
          )}</Field>
          <div className="picker-actions">
            <button type="button" className="btn small" disabled={job.running || !visible.length} onClick={() => setChosen(old => new Set([...old, ...visible.map(r => r.id)]))}>Add all {visible.length.toLocaleString()} shown</button>
            <button type="button" className="btn small" disabled={job.running || !chosen.size} onClick={() => setChosen(new Set())}>Clear</button>
          </div>
          {error && <Note tone="bad" title="The reports could not be loaded" actions={<button type="button" className="btn small" onClick={load}>Try again</button>}>{error}</Note>}
          {!error && (
            <div className="picker-list" role="group" aria-label="Reports">
              {!reports && <div className="loading"><span className="spinner" aria-hidden /> Loading your reports…</div>}
              {visible.map(r => (
                <label key={r.id} className={chosen.has(r.id) ? 'on' : ''}>
                  <input type="checkbox" checked={chosen.has(r.id)} onChange={() => toggle(r.id)} disabled={job.running} />
                  <span><strong>{r.name}</strong><small>{r.folder} · {FORMATS[r.format] || r.format}</small></span>
                </label>
              ))}
              {reports && !visible.length && <Empty title={reports.length ? 'No report found' : 'There are no reports that you can see'} />}
            </div>
          )}
        </Card>
        <div className="stack-col">
          <Card title="2. Choose the file">
            <Choice label="Format" value={format} onChange={setFormat} disabled={job.running} options={[
              { value: 'excel', title: 'Excel', text: 'Looks like the export from Salesforce' },
              { value: 'csv',   title: 'CSV',   text: 'Plain rows, good for other programs' },
            ]} />
            <Note>Salesforce gives at most {ROW_LIMIT.toLocaleString()} rows per report. For more rows, add a filter to the report or use the SOQL Runner.</Note>
            {joined && <Note tone="warn">Joined reports cannot be saved as CSV. They will be listed as failed. Use Excel for them.</Note>}
            <button type="button" className="btn primary" disabled={!chosen.size || job.running} onClick={() => job.run(j => exportReports(j, { reports: reports.filter(r => chosen.has(r.id)), format }))}>Export {chosen.size || ''} {chosen.size === 1 ? 'report' : 'reports'}</button>
          </Card>
          <JobPanel job={job} />
        </div>
      </div>
    </ToolPage>
  )
}
