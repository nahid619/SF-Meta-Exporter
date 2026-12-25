'use client'

import { useState } from 'react'
import ObjectPicker from '@/components/ui/ObjectPicker'
import JobPanel from '@/components/ui/JobPanel'
import { Card, Field, ToolPage } from '@/components/ui/parts'
import { useJob } from '@/hooks/useJob'
import { downloadAttachments } from '@/lib/tools/attachments'

export default function AttachmentPage() {
  const [objects, setObjects] = useState([])
  const [atOnce,  setAtOnce]  = useState(5)
  const job = useJob()

  return (
    <ToolPage id="attachment">
      <div className="two">
        <ObjectPicker selected={objects} onChange={setObjects} disabled={job.running} note="You get the attachments of these objects." />
        <div className="stack-col">
          <Card title="2. Download">
            <Field label="Downloads at the same time" hint="More is faster, but uses more memory.">{id => (
              <select id={id} value={atOnce} disabled={job.running} onChange={e => setAtOnce(Number(e.target.value))}>{[1, 3, 5, 8, 10].map(n => <option key={n}>{n}</option>)}</select>
            )}</Field>
            <button type="button" className="btn primary" disabled={!objects.length || job.running} onClick={() => job.run(j => downloadAttachments(j, { objects, atOnce }), { busyText: 'Attachments are still being downloaded.' })}>Download attachments</button>
            {!objects.length && <p className="hint">Choose at least one object first.</p>}
          </Card>
          <JobPanel job={job} />
        </div>
      </div>
    </ToolPage>
  )
}
