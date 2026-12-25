'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import ObjectPicker from '@/components/ui/ObjectPicker'
import JobPanel from '@/components/ui/JobPanel'
import OrgLabel from '@/components/OrgLabel'
import { Card, Check, Choice, DataTable, Empty, Field, Note, Tabs, ToolPage } from '@/components/ui/parts'
import { useOrg } from '@/components/OrgProvider'
import { useJob } from '@/hooks/useJob'
import { startLogin } from '@/lib/login'
import { count } from '@/lib/sf/util'
import { OrgClient } from '@/lib/sf/client'
import { saveFile } from '@/lib/files/download'
import { compareFile, compareOrgs } from '@/lib/tools/compare'

const short   = session => session.org?.name || session.instanceUrl.replace('https://', '')
const isField = o => !/__(share|history|feed|changeevent)$/i.test(o.name) && !/(Share|History|Feed|ChangeEvent)$/.test(o.name)

function SecondLogin({ onDone }) {
  const [key,     setKey]     = useState('')
  const [orgType, setOrgType] = useState('sandbox')
  const [domain,  setDomain]  = useState('')
  const [busy,    setBusy]    = useState(false)
  const [error,   setError]   = useState('')
  const login = useRef(null)

  useEffect(() => {
    try { setKey(localStorage.getItem('sfmeta_consumer_key_b') || localStorage.getItem('sfmeta_consumer_key') || '') } catch {}
    return () => login.current?.close()
  }, [])

  async function connect(e) {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      login.current = startLogin({ consumerKey: key, orgType, domain, slot: 'b' })
      await login.current.done
      try { localStorage.setItem('sfmeta_consumer_key_b', key.trim()) } catch {}
      await onDone()
    } catch (err) { setError(err.message) }
    setBusy(false)
  }

  return (
    <form onSubmit={connect} className="stack-col">
      <Choice label="Org type" value={orgType} onChange={setOrgType} disabled={busy} options={[{ value: 'production', title: 'Production' }, { value: 'sandbox', title: 'Sandbox' }, { value: 'custom', title: 'My Domain' }]} />
      {orgType === 'custom' && <Field label="My Domain address">{id => <input id={id} value={domain} onChange={e => setDomain(e.target.value)} placeholder="mycompany.my.salesforce.com" autoCapitalize="none" spellCheck={false} disabled={busy} />}</Field>}
      <Field label="Consumer Key" hint="Often the same key works for both orgs. If not, set up the app in the second org too, as in the setup guide.">{id => <input id={id} value={key} onChange={e => setKey(e.target.value)} autoComplete="off" spellCheck={false} disabled={busy} />}</Field>
      <button className="btn primary" disabled={busy || !key.trim()}>{busy ? <><span className="spinner" aria-hidden /> Waiting for Salesforce…</> : 'Log in to the second org'}</button>
      {error && <Note tone="bad">{error}</Note>}
    </form>
  )
}

export default function ComparePage() {
  const { session } = useOrg()
  const [second,  setSecond]  = useState(undefined) // undefined = being checked, null = not logged in
  const [objects, setObjects] = useState([])
  const [options, setOptions] = useState({ picklists: true, automation: true })
  const [data,    setData]    = useState(null) // { rows, same, problems, nameA, nameB }
  const [state,   setState]   = useState('all')
  const [kind,    setKind]    = useState('')
  const [search,  setSearch]  = useState('')
  const job = useJob()

  async function readSecond() {
    const found = await fetch('/api/auth/session', { headers: { 'x-org': 'b' }, cache: 'no-store' }).then(r => r.json()).catch(() => ({}))
    setSecond(found.authenticated ? found : null)
  }
  useEffect(() => {
    readSecond()
    const ended = e => { if (e.detail.slot === 'b') setSecond(null) }
    window.addEventListener('sfmeta:login-ended', ended)
    return () => window.removeEventListener('sfmeta:login-ended', ended)
  }, [])

  async function disconnect() {
    await fetch('/api/auth/logout', { method: 'POST', headers: { 'x-org': 'b' } }).catch(() => {})
    setSecond(null); setData(null); job.reset()
  }

  const sameOrg = second && second.instanceUrl === session.instanceUrl
  const start = () => job.run(async j => {
    setData(null)
    const other  = new OrgClient({ instanceUrl: second.instanceUrl, slot: 'b', signal: j.signal, onRetry: text => j.log('warn', text) })
    const result = await compareOrgs(j, { objects, second: other, ...options })
    const names  = short(session) === short(second) ? [session, second].map(s => s.instanceUrl.replace('https://', '')) : [short(session), short(second)]
    setData({ ...result, nameA: names[0], nameB: names[1] })
    return {
      tone:    result.problems.length ? 'warn' : 'good',
      title:   result.rows.length ? `${count(result.rows.length, 'difference')} found` : 'No differences found',
      numbers: [['Objects', objects.length], ['The same', result.same.length], ['Differences', result.rows.length]],
      notes:   result.problems.slice(0, 8),
    }
  })

  const kinds   = useMemo(() => [...new Set((data?.rows || []).map(r => r.kind))], [data])
  const visible = useMemo(() => {
    const words = search.toLowerCase().trim()
    return (data?.rows || []).filter(r => (state === 'all' || r.state === state) && (!kind || r.kind === kind) && (!words || `${r.object} ${r.name}`.toLowerCase().includes(words)))
  }, [data, state, kind, search])
  const total = s => (data?.rows || []).filter(r => r.state === s).length

  return (
    <ToolPage id="compare" wide>
      <div className="orgs">
        <Card title="First org">
          <div className="org-box"><OrgLabel org={session.org} /><div><strong>{short(session)}</strong><small>{session.instanceUrl.replace('https://', '')}</small></div></div>
        </Card>
        <Card title="Second org" actions={second && <button type="button" className="btn small" disabled={job.running} onClick={disconnect}>Log out of this org</button>}>
          {second === undefined && <div className="loading"><span className="spinner" aria-hidden /> Checking…</div>}
          {second === null && <SecondLogin onDone={readSecond} />}
          {second && <div className="org-box"><OrgLabel org={second.org} /><div><strong>{short(second)}</strong><small>{second.instanceUrl.replace('https://', '')}</small></div></div>}
          {sameOrg && <Note tone="warn">This is the same org as the first one. Log out here and log in to another org.</Note>}
        </Card>
      </div>

      {second && !sameOrg && (
        <div className="two">
          <ObjectPicker title="Choose objects" selected={objects} onChange={setObjects} disabled={job.running} filter={isField} note="The list comes from the first org." />
          <div className="stack-col">
            <Card title="What to compare" note="Fields and record types are always compared.">
              <div className="checks">
                <Check checked={options.picklists}  onChange={v => setOptions(o => ({ ...o, picklists: v }))}  disabled={job.running} title="Picklist values" />
                <Check checked={options.automation} onChange={v => setOptions(o => ({ ...o, automation: v }))} disabled={job.running} title="Validation rules, triggers and flows" text="Slower when an object has many rules" />
              </div>
              <button type="button" className="btn primary" disabled={!objects.length || job.running} onClick={start}>Compare {objects.length ? count(objects.length, 'object') : ''}</button>
              {!objects.length && <p className="hint">Choose at least one object first.</p>}
            </Card>
            <JobPanel job={job} />
          </div>
        </div>
      )}

      {data?.rows.length > 0 && (
        <Card title="Differences" actions={<button type="button" className="btn small" disabled={!visible.length} onClick={async () => saveFile(await compareFile(visible, data.nameA, data.nameB))}>Save as Excel</button>}>
          <Tabs label="Show" value={state} onChange={setState} options={[
            { value: 'all', title: 'All', count: data.rows.length }, { value: 'onlyA', title: `Only in ${data.nameA}`, count: total('onlyA') },
            { value: 'onlyB', title: `Only in ${data.nameB}`, count: total('onlyB') }, { value: 'different', title: 'Different', count: total('different') },
          ]} />
          <div className="fields">
            <Field label="Type">{id => <select id={id} value={kind} onChange={e => setKind(e.target.value)}><option value="">All types</option>{kinds.map(k => <option key={k}>{k}</option>)}</select>}</Field>
            <Field label="Name">{id => <input id={id} type="search" value={search} onChange={e => setSearch(e.target.value)} autoCapitalize="none" autoComplete="off" />}</Field>
          </div>
          {visible.length
            ? <DataTable key={[state, kind, search].join('|')} label="Differences" headers={['Object', 'Type', 'Name', 'What', data.nameA, data.nameB]} rows={visible.map(r => [r.object, r.kind, r.name, r.what || 'Exists', r.a || (r.state === 'onlyB' ? 'Not there' : '(empty)'), r.b || (r.state === 'onlyA' ? 'Not there' : '(empty)')])}
                render={(value, c) => (c > 3 && String(value).length > 160 ? <details><summary>{String(value).slice(0, 120)}…</summary><pre>{value}</pre></details> : undefined)} />
            : <Empty title="Nothing found" />}
        </Card>
      )}
    </ToolPage>
  )
}
