'use client'

import { useEffect, useRef } from 'react'
import Icon from './Icon'
import { DataTable, Note } from './parts'

const MARKS = {
  waiting: ['', 'Waiting', ''], running: ['', 'Working…', '…'], done: ['good', 'Done', '✓'],
  partly: ['warn', 'Partly', '!'], failed: ['bad', 'Failed', '✕'], stopped: ['warn', 'Not finished', '–'],
}

function RestoreLines({ lines }) {
  return (
    <ul className="restore-lines">
      {lines.map(l => {
        const [tone, word, mark] = MARKS[l.status]
        return (
          <li key={l.name}>
            <span className={`mark ${tone}`} aria-hidden>{mark}</span>
            <div>
              <div className="restore-line"><strong>{l.name}</strong><span className={`mark ${tone}`}>{word}</span></div>
              <div>{l.inserted.toLocaleString()} of {l.rows.toLocaleString()} inserted{l.failed > 0 && `, ${l.failed.toLocaleString()} failed`}</div>
              {l.reason && <div className="bad-text">{l.reason}</div>}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/** Progress, Cancel, result, files and details of a job. Shows nothing before the first start. */
export default function JobPanel({ job, stopLabel = 'Cancel', stopNote, stoppedText = 'Nothing was finished.', hideWhenDone = false, children }) {
  const box = useRef(null)
  // The result is often below the edge of the screen, so bring it into view
  useEffect(() => { if (job.status !== 'idle' && job.status !== 'stopping') box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [job.status])

  // Large jobs run while people work in another tab, so the tab title shows the progress
  const mark = job.running ? `${Math.round(job.percent)}% ` : job.status === 'done' ? '✓ ' : ['failed', 'stopped'].includes(job.status) ? '! ' : ''
  useEffect(() => {
    if (!mark) return
    const title = document.title.replace(/^(\d+% |✓ |! )/, '')
    const seen  = () => { document.title = title }
    if (!job.running && document.hasFocus()) { seen(); return }
    document.title = mark + title
    if (!job.running) window.addEventListener('focus', seen, { once: true })
    return () => window.removeEventListener('focus', seen)
  }, [mark, job.running])

  if (job.status === 'idle' || (hideWhenDone && job.status === 'done')) return null
  const { result, view, files, logs } = job
  const stopped = job.status === 'stopped' && !result

  return (
    <section ref={box} className="card job" aria-label="Progress and result">
      {job.running && (
        <>
          <div className="job-line">
            <span className="spinner" aria-hidden />
            <div className="job-text">
              <strong role="status">{job.status === 'stopping' ? 'Stopping…' : job.text || 'Starting…'}</strong>
              {job.left && job.status === 'running' && <small>{job.left}</small>}
              {job.status === 'stopping' && stopNote && <small>{stopNote}</small>}
            </div>
            <button type="button" className="btn stop" onClick={job.cancel} disabled={job.status === 'stopping'}>{stopLabel}</button>
          </div>
          <div className="bar" role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(job.percent)}><div style={{ width: `${job.percent}%` }} /></div>
        </>
      )}

      {job.status === 'failed' && <Note tone="bad" title="This did not work">{job.error}</Note>}
      {stopped && <Note tone="warn" title="Stopped by you">{files.length ? 'The files that were ready are below.' : stoppedText}</Note>}

      {result && (
        <div className={`result ${result.tone}`} role="status">
          <h2>{result.title}</h2>
          {result.numbers?.length > 0 && (
            <dl>{result.numbers.map(([label, value]) => (
              <div key={label}><dt>{label}</dt><dd>{typeof value === 'number' ? value.toLocaleString() : value}</dd></div>
            ))}</dl>
          )}
          {result.notes?.map(n => <p key={n}>{n}</p>)}
        </div>
      )}

      {files.length > 0 && (
        <div className="files">
          {files.map(f => (
            <a key={f.url} href={f.url} download={f.name} className="file">
              <Icon name="down" />
              <span><strong>{f.name}</strong><small>{f.note ? `${f.note} · ` : ''}Click if the download did not start</small></span>
            </a>
          ))}
        </div>
      )}

      {view.restore && <RestoreLines lines={view.restore.lines} />}
      {view.table && <DataTable label="Result per object" headers={view.table.headers} rows={view.table.rows} sortable={false} />}
      {children}

      {logs.length > 0 && (
        <details className="log">
          <summary>Details ({logs.length.toLocaleString()}){logs.some(l => l.kind === 'error') && <span className="bad-text"> · with errors</span>}</summary>
          <ol>{logs.slice(-500).map((l, i) => <li key={i} className={l.kind}><time>{l.time}</time>{l.text}</li>)}</ol>
        </details>
      )}
    </section>
  )
}
