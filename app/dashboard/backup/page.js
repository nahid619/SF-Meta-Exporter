'use client'

import { useState } from 'react'
import ObjectPicker from '@/components/ui/ObjectPicker'
import JobPanel from '@/components/ui/JobPanel'
import ConfirmDialog from '@/components/ConfirmDialog'
import { Card, Check, Note, Tabs, ToolPage } from '@/components/ui/parts'
import { useOrg } from '@/components/OrgProvider'
import { useJob } from '@/hooks/useJob'
import { count } from '@/lib/sf/util'
import { makeBackup } from '@/lib/tools/backup'
import { checkRestore, readBackup, runRestore } from '@/lib/tools/restore'

function Backup({ job }) {
  const [objects, setObjects] = useState([])
  return (
    <div className="two">
      <ObjectPicker selected={objects} onChange={setObjects} disabled={job.running} note="Choose parents and children together, for example Account and Contact. Then a restore can connect them again." />
      <div className="stack-col">
        <Card title="2. Make the backup">
          <p>You get one ZIP with a CSV file per object.</p>
          <button type="button" className="btn primary" disabled={!objects.length || job.running} onClick={() => job.run(j => makeBackup(j, { objects }), { busyText: 'The backup is still running.' })}>Start backup</button>
          {!objects.length && <p className="hint">Choose at least one object first.</p>}
        </Card>
        <JobPanel job={job} />
      </div>
    </div>
  )
}

/** What the preview found for one object. */
function PreviewLine({ line, emptyLinks }) {
  const tone = line.problem ? 'bad' : line.required.length || line.links.some(l => l.missing) || line.skipped.length ? 'warn' : 'good'
  return (
    <li className={tone}>
      <div className="restore-line"><strong>{line.name}</strong><span>{line.problem ? 'Cannot be restored' : count(line.rows, 'record')}</span></div>
      {line.problem && <p className="bad-text">{line.problem}</p>}
      {line.required.map(r => <p key={r.field}><strong>{r.field}</strong> is required here, but empty in {count(r.empty, 'record')}. {r.empty === 1 ? 'It' : 'They'} will probably fail.</p>)}
      {line.links.map(l => (
        <p key={l.field}><strong>{l.field}</strong>: {[
          l.matched && `${count(l.matched, 'link')} found by name`,
          l.missing && `${count(l.missing, 'link')} to records that are not here${l.canBeEmpty && emptyLinks ? ' (will be left empty)' : ' (these records will fail)'}`,
        ].filter(Boolean).join(', ')}.</p>
      ))}
      {line.skipped.length > 0 && <p>These fields do not exist here and are left out: {line.skipped.join(', ')}.</p>}
    </li>
  )
}

function Restore({ job }) {
  const { session } = useOrg()
  const [file,    setFile]    = useState(null)
  const [backup,  setBackup]  = useState(null) // { metadata, tables, missing }
  const [plan,    setPlan]    = useState(null)
  const [empty,   setEmpty]   = useState(true)
  const [confirm, setConfirm] = useState(false)
  const checking = useJob()

  async function choose(next) {
    if (!next) return
    setFile(next); setBackup(null); setPlan(null); job.reset()
    await checking.run(async j => {
      j.progress(1, 'Reading the ZIP')
      const read = await readBackup(await next.arrayBuffer())
      setBackup(read)
      setPlan(await checkRestore(j, read))
      return { tone: 'good', title: 'Checked', numbers: [], notes: [] }
    }, { busyText: 'The backup is still being checked.' })
  }

  const all    = plan ? plan.objects.reduce((n, o) => n + (o.problem ? 0 : o.rows), 0) : 0
  const links  = plan?.objects.some(o => o.links.some(l => l.missing && l.canBeEmpty))
  const target = session.org?.name || session.instanceUrl.replace('https://', '')

  function start() {
    setConfirm(false)
    const usable = { ...backup, tables: new Map([...backup.tables].filter(([name]) => !plan.objects.find(o => o.name === name)?.problem)) }
    job.run(j => runRestore(j, { ...usable, plan, emptyMissingLinks: empty }), { busyText: 'The restore is still running.' })
  }

  return (
    <div className="stack-col narrow">
      <Card title="1. Choose the backup" note="Take the ZIP that this app made. It is read on your device first. Nothing is written yet.">
        <label className="drop" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (!job.running && !checking.running) choose(e.dataTransfer.files[0]) }}>
          <input type="file" accept=".zip,application/zip" disabled={job.running || checking.running} onChange={e => { choose(e.target.files[0]); e.target.value = '' }} />
          <strong>{file ? file.name : 'Choose a ZIP file'}</strong>
          <small>{file ? 'Click to take another one' : 'or drop it here'}</small>
        </label>
      </Card>
      <JobPanel job={checking} hideWhenDone stoppedText="The backup was not checked." />

      {plan && (
        <>
          <Card title="2. Look at the preview" note={`Backup from ${String(backup.metadata.org_instance || 'an unknown org').replace('https://', '')}${backup.metadata.created_at ? `, ${new Date(backup.metadata.created_at).toLocaleString()}` : ''}`}>
            {plan.stillThere > 0 && (
              <Note tone="bad" title="Records from this backup are still in this org">
                A restore always makes new records, so you would have them twice. Only go on if you want that.
              </Note>
            )}
            {backup.missing.length > 0 && <Note tone="warn">These files are missing in the ZIP: {backup.missing.join(', ')}.</Note>}
            <ul className="preview">{plan.objects.map(line => <PreviewLine key={line.name} line={line} emptyLinks={empty} />)}</ul>
            <p className="hint">Validation rules, triggers and flows run for every new record. They can refuse records or send emails, and the preview cannot see that. You can turn them off in SF Switch first.</p>
          </Card>
          <Card title="3. Restore">
            {links && <Check checked={empty} onChange={setEmpty} disabled={job.running} title="Leave a link empty when its record is not here" text="Without this, records with such a link fail" />}
            <button type="button" className="btn primary" disabled={!all || job.running || !!job.result} onClick={() => setConfirm(true)}>Restore {count(all, 'record')} into {target}</button>
            {job.result && <p className="hint">This backup was used just now. Another restore would make the inserted records twice. To do it anyway, choose the file again.</p>}
          </Card>
        </>
      )}

      <JobPanel job={job} stopLabel="Stop" stopNote="The group that is already on its way is finished first, so the numbers stay correct." />

      {confirm && (
        <ConfirmDialog title="Restore these records?" confirmLabel="Start restore" typeWord="RESTORE" expectedInstanceUrl={session.instanceUrl} onCancel={() => setConfirm(false)} onConfirm={start}>
          <ul>
            <li><strong>{count(all, 'new record')}</strong> will be made in this org.</li>
            <li>Existing records are not changed and not deleted.</li>
            {plan.stillThere > 0 && <li><strong>You will have records twice</strong>, because the old ones are still there.</li>}
            <li>This app cannot undo a restore.</li>
          </ul>
        </ConfirmDialog>
      )}
    </div>
  )
}

export default function BackupPage() {
  const [tab, setTab] = useState('backup')
  const backup  = useJob()
  const restore = useJob()
  return (
    <ToolPage id="backup">
      <Tabs label="Backup or restore" value={tab} onChange={setTab} options={[{ value: 'backup', title: 'Backup' }, { value: 'restore', title: 'Restore' }]} />
      {/* Both stay on the page, so changing the tab does not stop a job */}
      <div hidden={tab !== 'backup'}><Backup job={backup} /></div>
      <div hidden={tab !== 'restore'}><Restore job={restore} /></div>
    </ToolPage>
  )
}
