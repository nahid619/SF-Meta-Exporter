'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useOrg } from '@/components/OrgProvider'
import { setBusy } from '@/lib/busy'
import { download, makeUrl } from '@/lib/files/download'

const EMPTY   = { status: 'idle', percent: 0, text: '', left: '', logs: [], files: [], view: {}, result: null, error: '' }
const MAX_LOG = 2000

function timeLeft({ started, share } = {}) {
  const spent = Date.now() - started
  if (!(share > 0.02) || share >= 1 || spent < 4000) return ''
  const seconds = Math.round((spent / share) * (1 - share) / 1000)
  return seconds < 60 ? 'less than a minute left' : `about ${Math.round(seconds / 60)} min left`
}

/**
 * Runs one job of a tool and keeps everything the screen shows about it.
 *
 * status: 'idle' | 'running' | 'stopping' | 'done' | 'stopped' | 'failed'
 * work(job) gets the interface that all files in lib/tools use.
 */
export function useJob() {
  const { client, session } = useOrg()
  const [state, setState] = useState(EMPTY)
  const controller = useRef(null)
  const alive      = useRef(true)
  const urls       = useRef([])

  const forgetFiles = useCallback(() => { urls.current.forEach(u => URL.revokeObjectURL(u)); urls.current = [] }, [])

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      controller.current?.abort()
      setBusy(null)
      forgetFiles()
    }
  }, [forgetFiles])

  const run = useCallback(async (work, { busyText = 'A job is still running.' } = {}) => {
    if (controller.current) return null
    const own = controller.current = new AbortController()
    forgetFiles()
    setBusy(busyText)
    setState({ ...EMPTY, status: 'running' })

    // Many small updates are collected, so the page stays quick
    let waiting = {}, logs = [], timer = null
    const flush = () => {
      timer = null
      if (!alive.current) return
      const update = waiting
      waiting = {}
      setState(s => ({ ...s, ...update, view: { ...s.view, ...update.view }, logs: logs.slice(-MAX_LOG) }))
    }
    const later = update => {
      waiting = { ...waiting, ...update, view: { ...waiting.view, ...update.view } }
      timer ??= setTimeout(flush, 100)
    }
    const log = (kind, text) => { logs = [...logs.slice(-MAX_LOG), { kind, text, time: new Date().toLocaleTimeString() }]; later({}) }
    const files = []

    const job = {
      client:   client.with({ signal: own.signal, onRetry: text => log('warn', text) }),
      signal:   own.signal,
      org:      session.org?.name || session.instanceUrl.replace('https://', ''),
      log,
      progress: (percent, text, time) => later({ percent: Math.max(0, Math.min(100, percent)), text, left: timeLeft(time) }),
      show:     view => later({ view }),
      file:     file => {
        if (!alive.current) return
        const url = makeUrl(file)
        urls.current.push(url)
        files.push({ name: file.name, note: file.note, url })
        download(url, file.name)
        later({ files: [...files] })
      },
    }

    // Keep a phone's screen on: when it sleeps, the job stops
    const awake = await navigator.wakeLock?.request('screen').catch(() => null)
    let result = null, end
    try {
      result = await work(job)
      end = { status: own.signal.aborted ? 'stopped' : 'done', percent: 100, result }
    } catch (err) {
      if (err?.name === 'AbortError') { log('warn', 'Stopped by you'); end = { status: 'stopped' } }
      else { log('error', err.message); end = { status: 'failed', error: err.message || 'Something went wrong.' } }
    } finally {
      awake?.release().catch(() => {})
      if (controller.current === own) { controller.current = null; setBusy(null) }
    }
    clearTimeout(timer)
    waiting = { ...waiting, ...end, left: '' }
    flush()
    return end.status === 'failed' ? null : result
  }, [client, session, forgetFiles])

  const cancel = useCallback(() => {
    controller.current?.abort()
    setState(s => (s.status === 'running' ? { ...s, status: 'stopping' } : s))
  }, [])

  const reset = useCallback(() => { if (!controller.current) { forgetFiles(); setState(EMPTY) } }, [forgetFiles])

  return useMemo(() => ({ ...state, running: ['running', 'stopping'].includes(state.status), run, cancel, reset }), [state, run, cancel, reset])
}
