'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import JobPanel from '@/components/ui/JobPanel'
import { Card, Check, Empty, Field, Note, SearchBox, ToolPage } from '@/components/ui/parts'
import { useOrg } from '@/components/OrgProvider'
import { useJob } from '@/hooks/useJob'
import { count } from '@/lib/sf/util'
import { saveFile } from '@/lib/files/download'
import { chosenText, COMMON_TYPES, loadItems, loadTypes, packageXml } from '@/lib/tools/packageXml'

const STEP = 500

export default function PackageXmlPage() {
  const { client, session } = useOrg()
  const [types,   setTypes]   = useState(null)
  const [error,   setError]   = useState('')
  const [type,    setType]    = useState('')
  const [items,   setItems]   = useState(() => new Map()) // type → its items
  const [chosen,  setChosen]  = useState(() => new Map()) // type → Set of names, or of '*'
  const [search,  setSearch]  = useState('')
  const [managed, setManaged] = useState(false)
  const [shown,   setShown]   = useState(STEP)
  const [copied,  setCopied]  = useState(false)
  const [problems, setProblems] = useState([])
  const job  = useJob()
  const area = useRef(null)

  const load = useCallback(() => { setError(''); loadTypes(client).then(setTypes, err => setError(err.message)) }, [client])
  useEffect(load, [load])

  async function open(name) {
    setType(name); setSearch(''); setShown(STEP); setProblems([])
    if (!name || items.has(name)) return
    await job.run(async j => {
      const found = await loadItems(j, types.find(t => t.name === name))
      setItems(old => new Map(old).set(name, found.items))
      setProblems(found.problems)
      return { tone: 'good', title: 'Loaded', numbers: [], notes: [] }
    })
  }

  const current = items.get(type)
  const mine    = chosen.get(type) || new Set()
  const star    = mine.has('*')
  const noStar  = types?.find(t => t.name === type)?.inFolder
  const visible = useMemo(() => {
    const words = search.toLowerCase().trim()
    return (items.get(type) || []).filter(i => (managed || !i.managed) && (!words || i.name.toLowerCase().includes(words)))
  }, [items, type, managed, search])
  const change  = names => setChosen(old => new Map(old).set(type, new Set(names)))
  const xml     = useMemo(() => packageXml(chosen, session.apiVersion), [chosen, session.apiVersion])
  const total   = [...chosen.values()].reduce((n, s) => n + s.size, 0)
  const common  = COMMON_TYPES.filter(n => types?.some(t => t.name === n))

  async function copy() {
    try { await navigator.clipboard.writeText(xml) } catch { area.current?.select(); document.execCommand('copy') }
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <ToolPage id="package-xml">
      {error && <Note tone="bad" title="The types could not be loaded" actions={<button type="button" className="btn small" onClick={load}>Try again</button>}>{error}</Note>}
      <div className="two">
        <Card title="1. Choose items" className="picker">
          <Field label="Type">{id => (
            <select id={id} value={type} disabled={!types || job.running} onChange={e => open(e.target.value)}>
              <option value="">{types ? 'Choose a type' : 'Loading…'}</option>
              <optgroup label="Often used">{common.map(n => <option key={n}>{n}</option>)}</optgroup>
              <optgroup label="All types">{types?.filter(t => !common.includes(t.name)).map(t => <option key={t.name}>{t.name}</option>)}</optgroup>
            </select>
          )}</Field>
          <JobPanel job={job} hideWhenDone />
          {!type && !job.running && <Empty title="No type chosen yet">For example ApexClass, CustomField or Flow.</Empty>}
          {current && (
            <>
              {problems.length > 0 && <Note tone="warn" title="Some folders could not be read">{problems.join(' · ')}</Note>}
              {!noStar && <Check checked={star} onChange={on => change(on ? ['*'] : [])} title={`All of this type (*)`} text="Also items that are added later. Without items of installed packages" />}
              {!star && (
                <>
                  <SearchBox label="Search items" value={search} onChange={v => { setSearch(v); setShown(STEP) }} />
                  <Check checked={managed} onChange={setManaged} title="Show items of installed packages" />
                  <div className="picker-actions">
                    <button type="button" className="btn small" disabled={!visible.length} onClick={() => change([...mine, ...visible.map(i => i.name)])}>Add all {visible.length.toLocaleString()} shown</button>
                    <button type="button" className="btn small" disabled={!mine.size} onClick={() => change([])}>Clear {type}</button>
                  </div>
                  <div className="picker-list" role="group" aria-label="Items">
                    {visible.slice(0, shown).map(i => (
                      <label key={i.name} className={mine.has(i.name) ? 'on' : ''}>
                        <input type="checkbox" checked={mine.has(i.name)} onChange={() => change(mine.has(i.name) ? [...mine].filter(n => n !== i.name) : [...mine, i.name])} />
                        <span><strong>{i.name}</strong>{i.changed && !i.changed.startsWith('1970') && <small>Changed {new Date(i.changed).toLocaleDateString()}{i.by && ` by ${i.by}`}</small>}</span>
                      </label>
                    ))}
                    {visible.length > shown && <button type="button" className="btn small" onClick={() => setShown(n => n + STEP)}>Show more ({(visible.length - shown).toLocaleString()} left)</button>}
                    {!visible.length && <Empty title="Nothing found">{current.length > 0 && !managed && 'Items of installed packages are hidden.'}</Empty>}
                  </div>
                </>
              )}
            </>
          )}
        </Card>
        <div className="stack-col">
          <Card title="2. Your package.xml" note={chosenText(chosen)}>
            {total > 0 && (
              <div className="tags">{[...chosen].filter(([, s]) => s.size).map(([name, s]) => (
                <button key={name} type="button" onClick={() => open(name)}>{name} <span>{s.has('*') ? '*' : s.size}</span></button>
              ))}</div>
            )}
            <textarea ref={area} className="xml" readOnly value={xml} aria-label="package.xml" rows={16} />
            <div className="row">
              <button type="button" className="btn primary" disabled={!total} onClick={() => saveFile({ name: 'package.xml', data: xml, type: 'application/xml' })}>Download package.xml</button>
              <button type="button" className="btn" disabled={!total} onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
              <button type="button" className="btn" disabled={!total} onClick={() => setChosen(new Map())}>Clear all</button>
            </div>
            {total > 10_000 && <Note tone="warn">Salesforce takes at most 10,000 files in one go. You have {count(total, 'item')}.</Note>}
          </Card>
        </div>
      </div>
    </ToolPage>
  )
}
