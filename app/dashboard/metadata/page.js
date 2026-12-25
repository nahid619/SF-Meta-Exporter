'use client'

import { useState } from 'react'
import ObjectPicker from '@/components/ui/ObjectPicker'
import JobPanel from '@/components/ui/JobPanel'
import { Card, Check, Choice, ToolPage } from '@/components/ui/parts'
import { useJob } from '@/hooks/useJob'
import { exportMetadata } from '@/lib/tools/metadata'

export default function MetadataPage() {
  const [objects, setObjects] = useState([])
  const [output,  setOutput]  = useState('tabs')
  const [extra,   setExtra]   = useState({ descriptions: true, classification: false, usage: false, pages: false })
  const job = useJob()
  const set = key => value => setExtra(e => ({ ...e, [key]: value }))
  const start = () => job.run(j => exportMetadata(j, { objects, layout: output === 'files' ? 'files' : 'tabs', csv: output === 'csv', ...extra }))

  return (
    <ToolPage id="metadata">
      <div className="two">
        <ObjectPicker selected={objects} onChange={setObjects} disabled={job.running} />
        <div className="stack-col">
          <Card title="2. Choose what to add" note="Type, length, formula, picklist values and help text are always there.">
            <div className="checks">
              <Check checked={extra.descriptions}   onChange={set('descriptions')}   disabled={job.running} title="Descriptions and Track History" text="What the field is for, and if its history is tracked" />
              <Check checked={extra.classification} onChange={set('classification')} disabled={job.running} title="Sensitivity, data owner and index" text="Five more columns, useful for privacy checks" />
              <Check checked={extra.pages}          onChange={set('pages')}          disabled={job.running} title="Page setup" text="Record types, page layouts with their fields, and Lightning pages" />
              <Check checked={extra.usage}          onChange={set('usage')}          disabled={job.running} title="Where each field is used" text="Slower. Looks into code, flows, rules, layouts and more" />
            </div>
          </Card>
          <Card title="3. Choose the file">
            <Choice label="Format" value={output} onChange={setOutput} disabled={job.running} options={[
              { value: 'tabs',  title: 'Excel', text: 'One sheet per object' },
              { value: 'files', title: 'Excel files in a ZIP', text: 'One file per object' },
              { value: 'csv',   title: 'CSV files in a ZIP', text: 'One file per object' },
            ]} />
            <button type="button" className="btn primary" disabled={!objects.length || job.running} onClick={start}>Export fields</button>
            {!objects.length && <p className="hint">Choose at least one object first.</p>}
          </Card>
          <JobPanel job={job} />
        </div>
      </div>
    </ToolPage>
  )
}
