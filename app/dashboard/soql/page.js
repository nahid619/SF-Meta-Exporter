'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import SoqlEditor from '@/components/SoqlEditor'
import { Card, DataTable, Empty, Note, ToolPage } from '@/components/ui/parts'
import { useObjects, useOrg } from '@/components/OrgProvider'
import { count, timestamp } from '@/lib/sf/util'
import { flatten, formatSoql, tableColumns } from '@/lib/tools/soql'
import { toCsv } from '@/lib/files/csv'
import { EXCEL_TYPE, toExcel } from '@/lib/files/excel'
import { saveFile } from '@/lib/files/download'

const SAMPLES = [
  ['Accounts', 'SELECT Id, Name, AccountNumber, Industry, AnnualRevenue, Owner.Name\nFROM Account\nLIMIT 50'],
  ['Open opportunities', 'SELECT Id, Name, Account.Name, Amount, CloseDate, StageName\nFROM Opportunity\nWHERE IsClosed = false\nORDER BY CloseDate ASC\nLIMIT 100'],
  ['Active users', 'SELECT Id, Name, Email, Username, Profile.Name, LastLoginDate\nFROM User\nWHERE IsActive = true\nORDER BY LastLoginDate DESC NULLS LAST\nLIMIT 50'],
  ['Recent cases', 'SELECT Id, CaseNumber, Subject, Status, Priority, Account.Name, CreatedDate\nFROM Case\nWHERE CreatedDate = LAST_90_DAYS\nORDER BY CreatedDate DESC\nLIMIT 100'],
  ['Accounts per industry', 'SELECT Industry, COUNT(Id) total\nFROM Account\nGROUP BY Industry\nORDER BY COUNT(Id) DESC'],
  ['Custom objects', "SELECT QualifiedApiName, Label\nFROM EntityDefinition\nWHERE IsCustomizable = true AND QualifiedApiName LIKE '%\\_\\_c'\nORDER BY QualifiedApiName\nLIMIT 200"],
]
const HISTORY_KEY = 'sfmeta_soql_history'

function readHistory() {
  try { const list = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); return Array.isArray(list) ? list.filter(q => typeof q === 'string') : [] } catch { return [] }
}

export default function SoqlPage() {
  const { client } = useOrg()
  const { list: objects } = useObjects()
  const [query,   setQuery]   = useState('SELECT Id, Name\nFROM Account\nLIMIT 10')
  const [replaced, setReplaced] = useState(0)
  const [history, setHistory] = useState([])
  const [result,  setResult]  = useState(null) // { soql, rows, total, next, ms }
  const [busy,    setBusy]    = useState('')   // '' | 'run' | 'more' | 'excel' | 'csv'
  const [error,   setError]   = useState('')
  const running = useRef(null)

  useEffect(() => { setHistory(readHistory()); return () => running.current?.abort() }, [])

  const columns = useMemo(() => (result?.rows.length ? tableColumns(result.soql, result.rows) : []), [result])
  const table   = useMemo(() => (result?.rows || []).map(row => columns.map(c => row[c])), [result, columns])

  /** One action at a time, with a Stop button. */
  async function act(name, work) {
    if (running.current) return
    const own = running.current = new AbortController()
    setBusy(name); setError('')
    try { await work(client.with({ signal: own.signal })) }
    catch (err) { if (err?.name !== 'AbortError') setError(err.message) }
    finally { running.current = null; setBusy('') }
  }

  const start = () => act('run', async org => {
    const soql = query.trim()
    setResult(null)
    const began = performance.now()
    const page  = await org.queryPage(soql)
    client.usage = org.usage
    setResult({ soql, rows: page.records.map(r => flatten(r)), total: page.totalSize, next: page.nextRecordsUrl || '', ms: performance.now() - began })
    const next = [soql, ...readHistory().filter(q => q !== soql)].slice(0, 20)
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(next)) } catch {}
    setHistory(next)
  })

  /** Load the pages that are missing. all = to the end */
  async function loadRest(org, all) {
    let { rows, next } = result
    rows = [...rows]
    try {
      while (next) {
        const page = await org.queryPage(null, { next })
        for (const r of page.records) rows.push(flatten(r))
        next = page.nextRecordsUrl || ''
        if (!all) break
        setResult(r => ({ ...r, loaded: rows.length }))
      }
    } finally {
      setResult(r => ({ ...r, rows, next, loaded: undefined }))
    }
    return rows
  }

  const save = kind => act(kind, async org => {
    const rows    = result.next ? await loadRest(org, true) : result.rows
    const headers = tableColumns(result.soql, rows)
    const lines   = rows.map(row => headers.map(c => row[c]))
    const name    = `soql_export_${timestamp()}`
    if (kind === 'csv') saveFile({ name: `${name}.csv`, data: toCsv(headers, lines, { excel: true }), type: 'text/csv' })
    else saveFile({ name: `${name}.xlsx`, type: EXCEL_TYPE, data: await toExcel([{ name: 'Query Result', headers, rows: lines }], { summary: [['Query', result.soql], ['Rows', rows.length], ['Date', new Date().toLocaleString()]] }) })
  })

  const replace = text => { setQuery(text); setReplaced(n => n + 1) }
  const onlyCount = result && !result.rows.length && result.total > 0
  const usage     = client.usage

  return (
    <ToolPage id="soql" wide>
      <Card title="Query" actions={
        <div className="card-actions">
          <select aria-label="Take an example" value="" onChange={e => replace(SAMPLES[e.target.value][1])}>
            <option value="" disabled>Examples</option>{SAMPLES.map(([label], i) => <option key={label} value={i}>{label}</option>)}
          </select>
          {history.length > 0 && (
            <select aria-label="Take an earlier query" value="" onChange={e => replace(history[e.target.value])}>
              <option value="" disabled>History ({history.length})</option>{history.map((q, i) => <option key={q} value={i}>{q.replace(/\s+/g, ' ').slice(0, 90)}</option>)}
            </select>
          )}
          <button type="button" className="btn small" onClick={() => replace(formatSoql(query))}>Format</button>
        </div>
      }>
        <SoqlEditor value={query} replaced={replaced} onChange={setQuery} onRun={start} objects={objects} client={client} />
        <div className="row">
          <button type="button" className="btn primary" disabled={!!busy || !query.trim()} onClick={start}>{busy === 'run' ? <><span className="spinner" aria-hidden /> Running…</> : 'Run query'}</button>
          {busy && <button type="button" className="btn stop" onClick={() => running.current?.abort()}>Stop</button>}
          <span className="hint only-wide">Ctrl + Enter also runs it. Drag the corner to make the editor larger.</span>
        </div>
      </Card>

      {error && <Note tone="bad" title="Salesforce did not accept this">{error}</Note>}

      {!result && !error && !busy && <Empty title="No result yet">Write a query, or take one of the examples.</Empty>}

      {result && (
        <Card title={onlyCount ? 'Result' : count(result.total, 'record')} actions={result.rows.length > 0 && (
          <div className="card-actions">
            <button type="button" className="btn small" disabled={!!busy} onClick={() => save('excel')}>{busy === 'excel' ? 'Preparing…' : 'Save as Excel'}</button>
            <button type="button" className="btn small" disabled={!!busy} onClick={() => save('csv')}>{busy === 'csv' ? 'Preparing…' : 'Save as CSV'}</button>
          </div>
        )} note={`${(result.ms / 1000).toFixed(1)} seconds${usage ? ` · ${usage.used.toLocaleString()} of ${usage.total.toLocaleString()} API requests used today` : ''}`}>
          {onlyCount && <p className="big-number">{result.total.toLocaleString()}</p>}
          {!result.rows.length && !onlyCount && <Empty title="No records found">The query is correct, but nothing matches it.</Empty>}
          {result.next && (
            <Note actions={<>
              <button type="button" className="btn small" disabled={!!busy} onClick={() => act('more', org => loadRest(org, false))}>Load the next 2,000</button>
              <button type="button" className="btn small" disabled={!!busy} onClick={() => act('more', org => loadRest(org, true))}>Load all</button>
            </>}>
              {(result.loaded || result.rows.length).toLocaleString()} of {result.total.toLocaleString()} records are loaded. Saving loads the rest by itself.
            </Note>
          )}
          {columns.length > 0 && <DataTable key={result.soql} label="Query result" headers={columns} rows={table} keepColumns />}
        </Card>
      )}
    </ToolPage>
  )
}
