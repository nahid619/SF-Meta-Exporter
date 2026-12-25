'use client'

import { useEffect, useId, useRef, useState } from 'react'
import OrgLabel, { needsCare } from '@/components/OrgLabel'

/**
 * ConfirmDialog — shown before anything is written to Salesforce.
 *
 * It asks the server which org is connected right now, because another tab may have
 * logged in to a different org since this page was opened. In production (or when
 * the org type cannot be checked) the person also has to type a word.
 *
 * Props:
 *   title         string
 *   confirmLabel  string          — text on the button that starts the work
 *   typeWord      string          — word to type in production, e.g. 'RESTORE'
 *   expectedInstanceUrl string?   — refuse when the connected org is not this one
 *   onConfirm     (session) => void
 *   onCancel      () => void
 *   children      what is going to happen, in plain words
 */
export default function ConfirmDialog({ title, confirmLabel, typeWord, expectedInstanceUrl, onConfirm, onCancel, children }) {
  const [session, setSession] = useState(null)
  const [problem, setProblem] = useState(null)
  const [typed,   setTyped]   = useState('')
  const boxRef  = useRef(null)
  const titleId = useId()
  const inputId = useId()

  useEffect(() => {
    let alive = true
    fetch('/api/auth/session', { cache: 'no-store' })
      .then(r => r.json())
      .then(data => {
        if (!alive) return
        if (!data.authenticated) setProblem('You are not logged in any more. Log in again first.')
        else if (expectedInstanceUrl && data.instanceUrl !== expectedInstanceUrl) {
          setProblem('You are now connected to a different org. Close this box, reload the page and check the org.')
        } else setSession(data)
      })
      .catch(() => alive && setProblem('Could not check which org is connected. Try again.'))
    return () => { alive = false }
  }, [expectedInstanceUrl])

  // Focus stays inside the box; Escape closes it; focus goes back afterwards.
  useEffect(() => {
    const before = document.activeElement
    boxRef.current?.focus()
    return () => before?.focus?.()
  }, [])

  function handleKeyDown(e) {
    if (e.key === 'Escape') { e.stopPropagation(); onCancel(); return }
    if (e.key !== 'Tab') return
    const items = [...boxRef.current.querySelectorAll('button:not(:disabled), input')]
    const first = items[0], last = items[items.length - 1]
    if (e.shiftKey && (document.activeElement === first || document.activeElement === boxRef.current)) { e.preventDefault(); last?.focus() }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus() }
  }

  const careful = session && needsCare(session.org)
  const ready   = session && (!careful || typed.trim().toUpperCase() === typeWord)

  return (
    <div className="dialog-backdrop" onMouseDown={e => e.target === e.currentTarget && onCancel()}>
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} ref={boxRef} onKeyDown={handleKeyDown}>
        <h2 id={titleId} className="dialog-title">{title}</h2>

        {problem && <div className="form-error" style={{ marginTop: 0 }} role="alert">{problem}</div>}
        {!problem && !session && (
          <div className="dialog-wait"><div className="spinner" /> Checking which org is connected…</div>
        )}

        {session && (
          <>
            <div className={`dialog-org ${careful ? 'danger' : ''}`}>
              <OrgLabel org={session.org} />
              <div>
                {session.org?.name && <strong>{session.org.name}</strong>}
                <span>{session.instanceUrl.replace('https://', '')}</span>
              </div>
            </div>

            <div className="dialog-body">{children}</div>

            {careful && (
              <div className="dialog-type">
                <label htmlFor={inputId}>
                  {session.org?.kind === 'production'
                    ? <>This is a <strong>production</strong> org with real data. Type <strong>{typeWord}</strong> to continue.</>
                    : <>We could not check if this is production. Type <strong>{typeWord}</strong> to continue.</>}
                </label>
                <input id={inputId} className="field-input" value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
              </div>
            )}
          </>
        )}

        <div className="dialog-actions">
          <button type="button" className="btn-plain" onClick={onCancel}>Go back</button>
          <button type="button" className={careful ? 'btn-danger' : 'btn-primary'} disabled={!ready} onClick={() => onConfirm(session)}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
