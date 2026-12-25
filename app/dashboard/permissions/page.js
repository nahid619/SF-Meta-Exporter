'use client'

import { useState } from 'react'
import ObjectPicker from '@/components/ui/ObjectPicker'
import JobPanel from '@/components/ui/JobPanel'
import { Card, Check, ToolPage } from '@/components/ui/parts'
import { useJob } from '@/hooks/useJob'
import { exportPermissions } from '@/lib/tools/permissions'

export default function PermissionsPage() {
  const [objects,  setObjects]  = useState([])
  const [fields,   setFields]   = useState(true)
  const [onlyUsed, setOnlyUsed] = useState(false)
  const job = useJob()

  return (
    <ToolPage id="permissions">
      <div className="two">
        <ObjectPicker selected={objects} onChange={setObjects} disabled={job.running} />
        <div className="stack-col">
          <Card title="2. Choose what you need">
            <div className="checks">
              <Check checked={fields}   onChange={setFields}   disabled={job.running} title="Permissions of each field" text="One sheet per object: a line per field, a column per profile and permission set" />
              <Check checked={onlyUsed} onChange={setOnlyUsed} disabled={job.running} title="Only the ones in use" text="Leaves out profiles and permission sets without an active user" />
            </div>
            <button type="button" className="btn primary" disabled={!objects.length || job.running} onClick={() => job.run(j => exportPermissions(j, { objects, fields, onlyUsed }))}>Export permissions to Excel</button>
            {!objects.length && <p className="hint">Choose at least one object first.</p>}
          </Card>
          <JobPanel job={job} />
        </div>
      </div>
    </ToolPage>
  )
}
