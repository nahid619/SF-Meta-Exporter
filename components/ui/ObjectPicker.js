'use client'

import { useEffect, useMemo, useState } from 'react'
import { useObjects, useOrg } from '@/components/OrgProvider'
import { getLastObjects, saveLastObjects } from '@/lib/lastObjects'
import { Card, Empty, Note, SearchBox, Tabs } from './parts'

const COMMON = new Set([
  'Account', 'Contact', 'Lead', 'Opportunity', 'Case', 'Campaign', 'Task', 'Event', 'User', 'Product2', 'Pricebook2', 'PricebookEntry',
  'Quote', 'QuoteLineItem', 'Order', 'OrderItem', 'Contract', 'Asset', 'ServiceContract', 'Entitlement',
])

/**
 * Choose one or more objects.
 * @param {(object) => boolean} [filter]  leave objects out that make no sense for a tool
 */
export default function ObjectPicker({ selected, onChange, disabled, filter, title = '1. Choose objects', note }) {
  const { list: all, loading, error, reload } = useObjects()
  const { session } = useOrg()
  const [last,   setLast]   = useState([]) // what was chosen on an earlier page
  const [search, setSearch] = useState('')
  const [kind,   setKind]   = useState('all')

  const list    = useMemo(() => (filter ? all.filter(filter) : all), [all, filter])
  const chosen  = useMemo(() => new Set(selected), [selected])
  const visible = useMemo(() => {
    const words = search.toLowerCase().trim()
    return list.filter(o =>
      (kind === 'all' || (kind === 'chosen' ? chosen.has(o.name) : o.custom === (kind === 'custom'))) &&
      (!words || o.name.toLowerCase().includes(words) || o.label.toLowerCase().includes(words)))
  }, [list, search, kind, chosen])

  useEffect(() => { setLast(getLastObjects(session.instanceUrl)) }, [session.instanceUrl])
  useEffect(() => { if (selected.length) saveLastObjects(session.instanceUrl, selected) }, [selected, session.instanceUrl])
  const again = useMemo(() => list.filter(o => last.includes(o.name)).map(o => o.name), [list, last])

  const toggle = name => onChange(chosen.has(name) ? selected.filter(n => n !== name) : [...selected, name])
  const add    = names => onChange([...new Set([...selected, ...names])])

  return (
    <Card title={title} note={note} className="picker" actions={<span className="picker-count" role="status">{selected.length ? `${selected.length.toLocaleString()} chosen` : 'None chosen'}</span>}>
      <SearchBox label="Search objects" value={search} onChange={setSearch} />
      <Tabs label="Show" value={kind} onChange={setKind} options={[
        { value: 'all', title: 'All' }, { value: 'standard', title: 'Standard' }, { value: 'custom', title: 'Custom' }, { value: 'chosen', title: 'Chosen' },
      ]} />
      <div className="picker-actions">
        {again.length > 0 && !selected.length && <button type="button" className="btn small" disabled={disabled} onClick={() => onChange(again)}>Use last choice ({again.length.toLocaleString()})</button>}
        <button type="button" className="btn small" disabled={disabled || loading} onClick={() => add(list.filter(o => COMMON.has(o.name)).map(o => o.name))}>Add common</button>
        <button type="button" className="btn small" disabled={disabled || !visible.length} onClick={() => add(visible.map(o => o.name))}>Add all {visible.length.toLocaleString()} shown</button>
        <button type="button" className="btn small" disabled={disabled || !selected.length} onClick={() => onChange([])}>Clear</button>
      </div>

      {error && <Note tone="bad" title="The objects could not be loaded" actions={<button type="button" className="btn small" onClick={reload}>Try again</button>}>{error}</Note>}
      {loading && !error && <div className="picker-list"><div className="loading"><span className="spinner" aria-hidden /> Loading the objects of your org…</div></div>}
      {!loading && !error && (
        <div className="picker-list" role="group" aria-label="Objects">
          {visible.map(o => (
            <label key={o.name} className={chosen.has(o.name) ? 'on' : ''}>
              <input type="checkbox" checked={chosen.has(o.name)} onChange={() => toggle(o.name)} disabled={disabled} />
              <span><strong>{o.label}</strong><small>{o.name}</small></span>
            </label>
          ))}
          {!visible.length && <Empty title={kind === 'chosen' && !selected.length ? 'Nothing chosen yet' : 'No object found'}>{search && 'Try a shorter word.'}</Empty>}
        </div>
      )}
    </Card>
  )
}
