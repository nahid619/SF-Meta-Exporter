'use client'

import { useState } from 'react'
import Icon from '@/components/ui/Icon'
import JobPanel from '@/components/ui/JobPanel'
import { Card, DataTable, ToolPage } from '@/components/ui/parts'
import { useOrg } from '@/components/OrgProvider'
import { useJob } from '@/hooks/useJob'
import { saveFile } from '@/lib/files/download'
import { checkBrokenApex, checkHealth, healthFile } from '@/lib/tools/health'

const WORDS = { good: 'Good', warn: 'Look at this', bad: 'Needs work', info: 'Not known' }

function Result({ check }) {
  return (
    <section className={`health ${check.tone}`}>
      <Icon name={check.tone === 'good' ? 'check' : check.tone === 'info' ? 'info' : 'warn'} size={24} />
      <div>
        <div className="health-head"><h2>{check.title}</h2><span className={`pill ${check.tone === 'info' ? 'off' : check.tone}`}>{WORDS[check.tone]}</span></div>
        <p>{check.text}</p>
        {check.rows?.length > 0 && <details><summary>Show the list ({check.rows.length.toLocaleString()})</summary><DataTable label={check.title} headers={check.headers} rows={check.rows} step={50} /></details>}
      </div>
    </section>
  )
}

export default function HealthPage() {
  const { session } = useOrg()
  const [checks, setChecks] = useState(null)
  const [apex,   setApex]   = useState(null)
  const job     = useJob()
  const compile = useJob()
  const okApex  = parseFloat(session.apiVersion) >= 68
  const all     = [...(checks || []), ...(apex ? [apex] : [])]

  return (
    <ToolPage id="health">
      <Card title="Check my org" actions={checks && <button type="button" className="btn small" onClick={async () => saveFile(await healthFile(all, session.org?.name || session.instanceUrl.replace('https://', '')))}>Save as Excel</button>}>
        <button type="button" className={`btn ${checks ? '' : 'primary'}`} disabled={job.running} onClick={() => job.run(async j => {
          setChecks(null)
          setChecks(await checkHealth(j))
          return { tone: 'good', title: 'Checked', numbers: [], notes: [] }
        })}>{checks ? 'Check again' : 'Start the check'}</button>
      </Card>
      <JobPanel job={job} hideWhenDone />
      {(checks || job.view.checks || []).map(c => <Result key={c.title} check={c} />)}

      <Card title="Find broken Apex" note={okApex
        ? 'Salesforce compiles the classes and triggers that it marked as not valid and says which ones have errors. This can take some minutes. You need the "Author Apex" permission.'
        : `Your org uses API ${session.apiVersion}. This check needs 68.0 or newer.`}>
        <button type="button" className="btn" disabled={!okApex || compile.running} onClick={() => compile.run(async j => {
          setApex(null)
          setApex(await checkBrokenApex(j))
          return { tone: 'good', title: 'Checked', numbers: [], notes: [] }
        })}>Compile now</button>
      </Card>
      <JobPanel job={compile} hideWhenDone />
      {apex && <Result check={apex} />}
    </ToolPage>
  )
}
