'use client'

import { useState } from 'react'
import ObjectPicker from '@/components/ui/ObjectPicker'
import JobPanel from '@/components/ui/JobPanel'
import { Card, Check, Choice, Field, ToolPage } from '@/components/ui/parts'
import { useJob } from '@/hooks/useJob'
import { downloadFiles } from '@/lib/tools/files'

const EMPTY = { created_from: '', created_to: '', modified_from: '', modified_to: '', file_type: '', file_extension: '', title: '', is_archived: '' }

export default function FilesPage() {
  const [scope,   setScope]   = useState('objects')
  const [objects, setObjects] = useState([])
  const [filters, setFilters] = useState(EMPTY)
  const [latest,  setLatest]  = useState(true)
  const [atOnce,  setAtOnce]  = useState(5)
  const job = useJob()

  const used  = Object.values(filters).filter(Boolean).length
  const ready = scope === 'all' || objects.length > 0
  const input = (key, label, type = 'text', placeholder) => (
    <Field label={label}>{id => <input id={id} type={type} value={filters[key]} placeholder={placeholder} disabled={job.running} onChange={e => setFilters(f => ({ ...f, [key]: e.target.value }))} />}</Field>
  )

  return (
    <ToolPage id="files">
      <div className="two">
        <div className="stack-col">
          <Card title="1. Which files?">
            <Choice label="Take" value={scope} onChange={setScope} disabled={job.running} options={[
              { value: 'objects', title: 'Files of some objects', text: 'For example all files on Accounts' },
              { value: 'all',     title: 'All files I can see', text: 'This can be a lot. Use the filters' },
            ]} />
          </Card>
          {scope === 'objects' && <ObjectPicker title="Choose objects" selected={objects} onChange={setObjects} disabled={job.running} />}
        </div>
        <div className="stack-col">
          <Card title="2. Filters" actions={used > 0 && <button type="button" className="btn small" disabled={job.running} onClick={() => setFilters(EMPTY)}>Clear {used}</button>} note="All of these are optional.">
            <div className="fields">
              {input('created_from', 'Created from', 'date')}
              {input('created_to', 'Created to', 'date')}
              {input('modified_from', 'Changed from', 'date')}
              {input('modified_to', 'Changed to', 'date')}
              {input('title', 'Title contains', 'text', 'invoice')}
              {input('file_extension', 'File ending', 'text', 'pdf')}
              {input('file_type', 'File type contains', 'text', 'WORD')}
              <Field label="Archived">{id => (
                <select id={id} value={filters.is_archived} disabled={job.running} onChange={e => setFilters(f => ({ ...f, is_archived: e.target.value }))}>
                  <option value="">All files</option><option value="false">Not archived</option><option value="true">Archived only</option>
                </select>
              )}</Field>
            </div>
          </Card>
          <Card title="3. Download">
            <Check checked={latest} onChange={setLatest} disabled={job.running} title="Only the newest version" text="Turn this off to get all old versions too" />
            <Field label="Downloads at the same time" hint="More is faster, but uses more memory.">{id => (
              <select id={id} value={atOnce} disabled={job.running} onChange={e => setAtOnce(Number(e.target.value))}>{[1, 3, 5, 8, 10].map(n => <option key={n}>{n}</option>)}</select>
            )}</Field>
            <button type="button" className="btn primary" disabled={!ready || job.running} onClick={() => job.run(j => downloadFiles(j, { objects: scope === 'all' ? [] : objects, latestOnly: latest, atOnce, filters }), { busyText: 'Files are still being downloaded.' })}>Download files</button>
            {!ready && <p className="hint">Choose at least one object first.</p>}
          </Card>
          <JobPanel job={job} />
        </div>
      </div>
    </ToolPage>
  )
}
