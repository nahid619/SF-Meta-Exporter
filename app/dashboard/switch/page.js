'use client'

import { useMemo, useState } from 'react'
import JobPanel from '@/components/ui/JobPanel'
import ConfirmDialog from '@/components/ConfirmDialog'
import { Card, Empty, Field, Note, Tabs, ToolPage } from '@/components/ui/parts'
import { useOrg } from '@/components/OrgProvider'
import { useJob } from '@/hooks/useJob'
import { count } from '@/lib/sf/util'
import { deployChanges, loadAutomation, TYPES } from '@/lib/tools/switch'
import { clearUndo, getUndo, saveUndo } from '@/lib/undo'

const STEP = 200

function ChangeList({ changes, onRemove }) {
  return (
    <ul className="changes">
      {changes.map(c => (
        <li key={c.id}>
          <span className={`pill ${c.active ? 'good' : 'off'}`}>{c.active ? 'Turn on' : 'Turn off'}</span>
          <span><strong>{c.name}</strong><small>{TYPES[c.type].one}{c.object && ` · ${c.object}`}</small></span>
          {onRemove && <button type="button" className="btn small" onClick={() => onRemove(c.id)} aria-label={`Take ${c.name} off the list`}>Remove</button>}
        </li>
      ))}
    </ul>
  )
}

export default function SwitchPage() {
  const { session } = useOrg()
  const [items,    setItems]    = useState(null)
  const [problems, setProblems] = useState([])
  const [wanted,   setWanted]   = useState(() => new Map()) // id → true/false, only real changes
  const [results,  setResults]  = useState(() => new Map()) // id → { ok, error }
  const [type,     setType]     = useState('ValidationRule')
  const [object,   setObject]   = useState('')
  const [search,   setSearch]   = useState('')
  const [shown,    setShown]    = useState(STEP)
  const [confirm,  setConfirm]  = useState(null) // the changes to confirm
  const [undo,     setUndo]     = useState(null)
  const loading = useJob()
  const job     = useJob()
  const busy    = loading.running || job.running

  async function load() {
    setItems(null); setWanted(new Map()); setResults(new Map()); job.reset()
    await loading.run(async j => {
      const found = await loadAutomation(j)
      setItems(found.items)
      setProblems(found.problems)
      setUndo(getUndo(session.instanceUrl))
      return { tone: 'good', title: 'Loaded', numbers: [], notes: [] }
    })
  }

  const ofType  = useMemo(() => (items || []).filter(i => i.type === type), [items, type])
  const objects = useMemo(() => [...new Set(ofType.map(i => i.object).filter(Boolean))].sort(), [ofType])
  const visible = useMemo(() => {
    const words = search.toLowerCase().trim()
    return ofType.filter(i => (!object || i.object === object) && (!words || i.name.toLowerCase().includes(words) || i.object.toLowerCase().includes(words)))
  }, [ofType, object, search])
  const changes = useMemo(() => (items || []).filter(i => wanted.has(i.id)).map(i => ({ ...i, active: wanted.get(i.id) })), [items, wanted])

  const change = (list, active) => setWanted(old => {
    const next = new Map(old)
    for (const i of list) { if (i.locked) continue; if (i.active === active) next.delete(i.id); else next.set(i.id, active) }
    return next
  })

  /** Only what is really different now can be undone. */
  function prepareUndo() {
    const now  = new Map(items.map(i => [i.id, i]))
    const list = undo.items.filter(u => now.has(u.id) && now.get(u.id).active !== u.active)
    if (list.length) setConfirm({ list, isUndo: true })
    else { clearUndo(session.instanceUrl); setUndo(null) }
  }

  async function start() {
    const { list, isUndo } = confirm
    const before = new Map(items.map(i => [i.id, i]))
    const done = []
    setConfirm(null)
    setResults(new Map())
    await job.run(j => deployChanges(j, {
      changes: list,
      onResult: (id, result) => {
        setResults(old => new Map(old).set(id, result))
        if (!result.ok) return
        const target = list.find(c => c.id === id)
        done.push(before.get(id))
        setItems(old => old.map(i => (i.id === id ? { ...i, active: target.active } : i)))
        setWanted(old => { const next = new Map(old); next.delete(id); return next })
        // Saved after each item, so a closed tab does not lose the undo
        if (!isUndo) setUndo(saveUndo(session.instanceUrl, done.map(({ id, type, name, object, active, versionNumber }) => ({ id, type, name, object, active, versionNumber }))))
      },
    }), { busyText: 'Changes are still being made in Salesforce.' })
    if (isUndo && done.length === list.length) { clearUndo(session.instanceUrl); setUndo(null) }
  }

  const failed   = (items || []).filter(i => results.get(i.id)?.ok === false)
  const triggers = confirm?.list.some(c => c.type === 'ApexTrigger')

  return (
    <ToolPage id="switch">
      {!items && !loading.running && loading.status !== 'failed' && (
        <Card title="Load your automation" note="This only reads. It can take a minute in a large org."><button type="button" className="btn primary" onClick={load}>Load rules, flows and triggers</button></Card>
      )}
      <JobPanel job={loading} hideWhenDone />
      {(loading.status === 'failed' || (loading.status === 'stopped' && !items)) && <button type="button" className="btn" onClick={load}>Try again</button>}

      {items && (
        <>
          {problems.map(p => <Note key={p} tone="warn">{p}</Note>)}
          {undo && !job.running && (
            <Note title="You can undo the last change" actions={<button type="button" className="btn small" onClick={prepareUndo}>Undo {count(undo.items.length, 'item')}</button>}>
              Made in this browser on {new Date(undo.date).toLocaleString()}.
            </Note>
          )}

          <Card title="1. Choose what to change" actions={<button type="button" className="btn small" disabled={busy} onClick={load}>Reload</button>}>
            <Tabs label="Type" value={type} onChange={t => { setType(t); setObject(''); setShown(STEP) }} options={Object.entries(TYPES).map(([value, t]) => ({ value, title: t.many, count: items.filter(i => i.type === value).length }))} />
            {type === 'WorkflowRule' && <Note tone="warn">Salesforce ended the support for workflow rules in December 2025. They still run. Plan to move them to flows.</Note>}
            {type === 'ApexTrigger' && <Note>Triggers are changed with a deployment. In production Salesforce runs all your own tests first. That can take several minutes.</Note>}
            <div className="fields">
              <Field label="Object">{id => (
                <select id={id} value={object} onChange={e => { setObject(e.target.value); setShown(STEP) }}><option value="">All objects</option>{objects.map(o => <option key={o}>{o}</option>)}</select>
              )}</Field>
              <Field label="Name">{id => <input id={id} type="search" value={search} onChange={e => { setSearch(e.target.value); setShown(STEP) }} autoCapitalize="none" autoComplete="off" />}</Field>
            </div>
            <div className="picker-actions">
              <button type="button" className="btn small" disabled={busy || !visible.length} onClick={() => change(visible, false)}>Turn all {visible.length.toLocaleString()} off</button>
              <button type="button" className="btn small" disabled={busy || !visible.length} onClick={() => change(visible, true)}>Turn all {visible.length.toLocaleString()} on</button>
            </div>
            <ul className="switches">
              {visible.slice(0, shown).map(i => {
                const on = wanted.has(i.id) ? wanted.get(i.id) : i.active
                const result = results.get(i.id)
                return (
                  <li key={i.id} className={wanted.has(i.id) ? 'changed' : ''}>
                    <span>
                      <strong>{i.name}</strong>
                      <small>{[i.object, i.info].filter(Boolean).join(' · ')}</small>
                      {i.locked && <small>Cannot be changed here: {i.locked.charAt(0).toLowerCase() + i.locked.slice(1)}.</small>}
                      {result?.ok === false && <small className="bad-text">{result.error}</small>}
                    </span>
                    <button type="button" role="switch" aria-checked={on} aria-label={i.name} className="switch" disabled={busy || !!i.locked} onClick={() => change([i], !on)}><span>{on ? 'On' : 'Off'}</span></button>
                  </li>
                )
              })}
            </ul>
            {visible.length > shown && <button type="button" className="btn small" onClick={() => setShown(n => n + STEP * 2)}>Show more ({(visible.length - shown).toLocaleString()} left)</button>}
            {!visible.length && <Empty title={ofType.length ? 'Nothing found' : `There are no ${TYPES[type].many.toLowerCase()}`} />}
          </Card>

          {changes.length > 0 && !job.running && (
            <section className="card sticky-card" aria-label="Your changes">
              <div className="card-head">
                <div><h2>2. {count(changes.length, 'change')} chosen</h2><p>Nothing has changed in Salesforce yet.</p></div>
                <div className="card-actions">
                  <button type="button" className="btn" onClick={() => setWanted(new Map())}>Clear</button>
                  <button type="button" className="btn primary" onClick={() => setConfirm({ list: changes })}>Check and change</button>
                </div>
              </div>
              <details className="log"><summary>Show the list</summary>
                <ChangeList changes={changes} onRemove={id => setWanted(old => { const next = new Map(old); next.delete(id); return next })} />
              </details>
            </section>
          )}

          <JobPanel job={job} stopLabel="Stop" stopNote="The change that is on its way is finished first.">
            {failed.length > 0 && !job.running && (
              <ul className="changes">{failed.map(i => <li key={i.id}><span className="pill bad">Failed</span><span><strong>{i.name}</strong><small className="bad-text">{results.get(i.id).error}</small></span></li>)}</ul>
            )}
          </JobPanel>
        </>
      )}

      {confirm && (
        <ConfirmDialog title={confirm.isUndo ? 'Undo the last change?' : `Make ${count(confirm.list.length, 'change')}?`} confirmLabel={confirm.isUndo ? 'Undo now' : 'Change now'} typeWord="DEPLOY" expectedInstanceUrl={session.instanceUrl} onCancel={() => setConfirm(null)} onConfirm={start}>
          <p>This changes your org at once, for all users.</p>
          <ChangeList changes={confirm.list} />
          {triggers && <p>Salesforce may run your Apex tests for the triggers. When a test fails, no trigger is changed.</p>}
        </ConfirmDialog>
      )}
    </ToolPage>
  )
}
