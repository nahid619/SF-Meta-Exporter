'use client'

import { useEffect, useId, useMemo, useState } from 'react'
import Icon from './Icon'
import { toolById } from '@/lib/menu'

/** Title, one line of text, and what to know about the tool. */
export function ToolPage({ id, wide, children }) {
  const tool = toolById(id)
  useEffect(() => { document.title = `${tool.name} · SF Meta Exporter` }, [tool.name])
  return (
    <div className={`page ${wide ? 'wide' : ''}`}>
      <header className="page-head">
        <h1>{tool.name}</h1>
        <p>{tool.short}</p>
        <details className="about">
          <summary>What you get, and the limits</summary>
          <ul>{tool.about.map(line => <li key={line}>{line}</li>)}</ul>
        </details>
      </header>
      {children}
    </div>
  )
}

export function Card({ title, note, actions, children, className = '' }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <div className="card-head">
          {title && <h2>{title}</h2>}
          {actions}
        </div>
      )}
      {note && <p className="card-note">{note}</p>}
      {children}
    </section>
  )
}

/** Choose one: { value, title, text } */
export function Choice({ label, value, onChange, options, disabled }) {
  const name = useId()
  return (
    <fieldset className="choice" disabled={disabled}>
      <legend>{label}</legend>
      {options.map(o => (
        <label key={o.value} className={value === o.value ? 'on' : ''}>
          <input type="radio" name={name} checked={value === o.value} onChange={() => onChange(o.value)} />
          <span><strong>{o.title}</strong>{o.text && <small>{o.text}</small>}</span>
        </label>
      ))}
    </fieldset>
  )
}

export function Check({ checked, onChange, title, text, disabled }) {
  return (
    <label className={`check ${disabled ? 'off' : ''}`}>
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} disabled={disabled} />
      <span><strong>{title}</strong>{text && <small>{text}</small>}</span>
    </label>
  )
}

export function Field({ label, hint, children }) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {hint && <small>{hint}</small>}
    </div>
  )
}

export function SearchBox({ label, value, onChange, placeholder }) {
  return (
    <div className="search">
      <Icon name="search" size={18} />
      <input type="search" aria-label={label} placeholder={placeholder || label} value={value} onChange={e => onChange(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} />
    </div>
  )
}

export function Tabs({ label, value, onChange, options }) {
  return (
    <div className="tabs" role="group" aria-label={label}>
      {options.map(o => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.title}{o.count != null && <span className="tab-count">{o.count.toLocaleString()}</span>}
        </button>
      ))}
    </div>
  )
}

/** tone: 'info' | 'good' | 'warn' | 'bad' */
export function Note({ tone = 'info', title, children, actions }) {
  return (
    <div className={`note ${tone}`} role={tone === 'bad' ? 'alert' : undefined}>
      <Icon name={tone === 'good' ? 'check' : tone === 'info' ? 'info' : 'warn'} size={20} />
      <div>
        {title && <strong>{title}</strong>}
        {children && <div>{children}</div>}
        {actions && <div className="note-actions">{actions}</div>}
      </div>
    </div>
  )
}

export function Empty({ title, children }) {
  return <div className="empty"><strong>{title}</strong>{children && <p>{children}</p>}</div>
}

const cellText = value => (value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value))

/**
 * A table with sorting. Long tables show a part first.
 * On a phone each line becomes a small card, except with `keepColumns`.
 */
export function DataTable({ label, headers, rows, step = 200, keepColumns = false, sortable = true, render }) {
  const [sort,  setSort]  = useState(null) // { c, up }
  const [shown, setShown] = useState(step)
  const sorted = useMemo(() => {
    if (!sort) return rows
    const compare = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare
    return [...rows].sort((a, b) => {
      const x = a[sort.c], y = b[sort.c]
      if (x == null || x === '') return y == null || y === '' ? 0 : 1 // empty cells always last
      if (y == null || y === '') return -1
      return (typeof x === 'number' && typeof y === 'number' ? x - y : compare(cellText(x), cellText(y))) * (sort.up ? 1 : -1)
    })
  }, [rows, sort])

  return (
    <div className={`data-table ${keepColumns ? '' : 'stack'}`}>
      <div className="table-scroll" tabIndex={0} role="region" aria-label={label}>
        <table>
          <thead>
            <tr>
              {headers.map((h, c) => (
                <th key={h + c} aria-sort={sort?.c === c ? (sort.up ? 'ascending' : 'descending') : undefined}>
                  {sortable
                    ? <button type="button" onClick={() => setSort(s => (s?.c === c ? (s.up ? { c, up: false } : null) : { c, up: true }))}>{h}<span aria-hidden>{sort?.c === c ? (sort.up ? ' ↑' : ' ↓') : ''}</span></button>
                    : h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.slice(0, shown).map((row, r) => (
              <tr key={r}>{headers.map((h, c) => {
                const text = cellText(row[c])
                return <td key={c} data-label={h} title={keepColumns && text.length > 40 ? text : undefined} className={text ? undefined : 'blank'}>{render?.(row[c], c, row) ?? text}</td>
              })}</tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > shown && (
        <div className="table-more">
          Showing {shown.toLocaleString()} of {rows.length.toLocaleString()}
          <button type="button" className="btn small" onClick={() => setShown(n => n + step * 5)}>Show more</button>
        </div>
      )}
    </div>
  )
}
