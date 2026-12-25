'use client'

import { useState } from 'react'
import ObjectPicker from '@/components/ui/ObjectPicker'
import JobPanel from '@/components/ui/JobPanel'
import { Card, Choice, ToolPage } from '@/components/ui/parts'
import { useJob } from '@/hooks/useJob'
import { exportPicklists } from '@/lib/tools/picklist'

export default function PicklistPage() {
  const [objects, setObjects] = useState([])
  const [layout,  setLayout]  = useState('single')
  const [format,  setFormat]  = useState('excel')
  const job = useJob()

  return (
    <ToolPage id="picklist">
      <div className="two">
        <ObjectPicker selected={objects} onChange={setObjects} disabled={job.running} />
        <div className="stack-col">
          <Card title="2. Choose the file">
            <Choice label="Format" value={format} onChange={setFormat} disabled={job.running} options={[
              { value: 'excel', title: 'Excel', text: 'With colours, filters and a summary' }, { value: 'csv', title: 'CSV', text: 'Plain text. Bangla opens correctly in Excel' },
            ]} />
            <Choice label="Layout" value={layout} onChange={setLayout} disabled={job.running} options={[
              { value: 'single', title: 'Everything in one list' },
              { value: 'tabs',   title: format === 'csv' ? 'One file per object, in a ZIP' : 'One sheet per object' },
              ...(format === 'excel' ? [{ value: 'files', title: 'One file per object, in a ZIP' }] : []),
            ]} />
            <button type="button" className="btn primary" disabled={!objects.length || job.running} onClick={() => job.run(j => exportPicklists(j, { objects, layout, csv: format === 'csv' }))}>Export picklists</button>
            {!objects.length && <p className="hint">Choose at least one object first.</p>}
          </Card>
          <JobPanel job={job} />
        </div>
      </div>
    </ToolPage>
  )
}
