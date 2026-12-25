'use client'

import { useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { loader } from '@monaco-editor/react'
import { useTheme } from '@/components/ThemeButton'

const Monaco = dynamic(() => import('@monaco-editor/react'), { ssr: false, loading: () => <div className="loading"><span className="spinner" aria-hidden /> Loading the editor…</div> })

const WORDS = [
  'SELECT', 'FROM', 'WHERE', 'AND', 'OR', 'NOT', 'IN', 'NOT IN', 'LIKE', 'INCLUDES', 'EXCLUDES', 'ORDER BY', 'GROUP BY', 'LIMIT', 'OFFSET', 'HAVING',
  'WITH USER_MODE', 'WITH SECURITY_ENFORCED', 'ASC', 'DESC', 'NULLS FIRST', 'NULLS LAST', 'NULL', 'TRUE', 'FALSE', 'FIELDS(STANDARD)', 'FIELDS(CUSTOM)',
  'COUNT()', 'COUNT(Id)', 'COUNT_DISTINCT()', 'SUM()', 'AVG()', 'MIN()', 'MAX()', 'TODAY', 'YESTERDAY', 'TOMORROW', 'LAST_WEEK', 'THIS_WEEK', 'NEXT_WEEK',
  'LAST_MONTH', 'THIS_MONTH', 'NEXT_MONTH', 'THIS_QUARTER', 'LAST_QUARTER', 'NEXT_QUARTER', 'THIS_YEAR', 'LAST_YEAR', 'NEXT_YEAR', 'LAST_90_DAYS',
  'NEXT_90_DAYS', 'LAST_N_DAYS:30', 'NEXT_N_DAYS:30', 'TYPEOF', 'WHEN', 'THEN', 'ELSE', 'END', 'FORMAT()', 'toLabel()',
]

function setup(monaco) {
  if (monaco.languages.getLanguages().some(l => l.id === 'soql')) return
  monaco.languages.register({ id: 'soql' })
  monaco.languages.setMonarchTokensProvider('soql', {
    ignoreCase: true,
    tokenizer: { root: [
      [/\b(today|yesterday|tomorrow|(last|this|next)_(week|month|quarter|year|fiscal_quarter|fiscal_year)|(last|next)_90_days|(last|next)_n_\w+:\d+)\b/, 'constant.language'],
      [/\b(count|count_distinct|sum|avg|min|max|format|tolabel|fields|convertcurrency)(?=\s*\()/, 'keyword.function'],
      [/\b(select|from|where|and|or|not|in|like|includes|excludes|order\s+by|group\s+by|having|limit|offset|asc|desc|nulls\s+first|nulls\s+last|null|true|false|with|security_enforced|user_mode|typeof|when|then|else|end|using|scope|for|view|all\s+rows)\b/, 'keyword'],
      [/'([^'\\]|\\.)*'/, 'string'],
      [/\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2}))?/, 'string.date'],
      [/\b\d+(\.\d+)?\b/, 'number'],
      [/[<>=!]+/, 'operator'],
      [/[A-Za-z_][\w.]*/, 'identifier'],
      [/[()[\]]/, 'delimiter.bracket'],
      [/,/, 'delimiter'],
    ] },
  })
  const theme = (name, base, words, colors) => monaco.editor.defineTheme(name, {
    base, inherit: true, colors, rules: Object.entries(words).map(([token, foreground]) => ({ token, foreground, ...(token === 'keyword' ? { fontStyle: 'bold' } : {}) })),
  })
  theme('soql-dark', 'vs-dark', {
    keyword: '93B6FF', 'keyword.function': 'E5E2A6', 'constant.language': '5FD9BF', string: 'F0B08F', 'string.date': '5FD9BF', number: 'BCD8AE',
    identifier: 'E3ECF9', operator: 'D4DAE6', delimiter: 'A0B0CA', 'delimiter.bracket': 'FFD866',
  }, {
    'editor.background': '#0d1628', 'editor.foreground': '#f2f6fd', 'editor.lineHighlightBackground': '#15213a', 'editorCursor.foreground': '#7aa2ff', 'editor.selectionBackground': '#2f62ea66',
    'editorLineNumber.foreground': '#7f92b3', 'editorLineNumber.activeForeground': '#c9d4e6', 'editorSuggestWidget.background': '#15213a', 'editorSuggestWidget.border': '#344768', 'editorSuggestWidget.selectedBackground': '#24407f',
  })
  theme('soql-light', 'vs', {
    keyword: '1F4FC9', 'keyword.function': '7A5200', 'constant.language': '06694A', string: 'A23B12', 'string.date': '06694A', number: '2F6B1F',
    identifier: '111B30', operator: '38465F', delimiter: '55647F', 'delimiter.bracket': '7038D6',
  }, { 'editor.background': '#ffffff', 'editor.lineHighlightBackground': '#eef2f9', 'editorLineNumber.foreground': '#66758f' })
}

/** Suggest objects after FROM, otherwise the fields of the object and SOQL words. */
function suggest(monaco, objects, client) {
  return monaco.languages.registerCompletionItemProvider('soql', {
    triggerCharacters: [' ', '\n', ',', '('],
    provideCompletionItems: async (model, position) => {
      const word   = model.getWordUntilPosition(position)
      const range  = { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber, startColumn: word.startColumn, endColumn: word.endColumn }
      const kinds  = monaco.languages.CompletionItemKind
      const before = model.getValueInRange({ startLineNumber: 1, startColumn: 1, endLineNumber: position.lineNumber, endColumn: position.column })
      if (/\bFROM\s+\w*$/i.test(before)) return { suggestions: objects.current.map(o => ({ label: o.name, kind: kinds.Class, insertText: o.name, range, detail: o.label })) }

      const object = model.getValue().replace(/\([^()]*\)/g, '').match(/\bFROM\s+(\w+)/i)?.[1]
      const known  = object && objects.current.find(o => o.name.toLowerCase() === object.toLowerCase())
      const fields = known ? (await client.describe(known.name).catch(() => ({ fields: [] }))).fields : []
      return { suggestions: [
        ...fields.map(f => ({ label: f.name, kind: kinds.Field, insertText: f.name, range, detail: `${f.label} (${f.type})`, documentation: f.referenceTo?.length ? `Points to ${f.referenceTo.join(', ')}` : undefined, sortText: `0${f.name}` })),
        ...WORDS.map(w => ({ label: w, kind: kinds.Keyword, insertText: w, range, sortText: `1${w}` })),
      ] }
    },
  })
}

/**
 * `replaced` is a number that goes up when the page puts another text into the editor.
 *
 * The coloured editor on a computer; a plain text box on phones, or when the editor cannot be loaded.
 */
export default function SoqlEditor({ value, replaced, onChange, onRun, objects, client }) {
  const theme = useTheme()
  const [mode, setMode] = useState('wait') // 'wait' | 'editor' | 'plain'
  const run      = useRef(onRun)
  const list     = useRef(objects)
  const provider = useRef(null)
  const editor   = useRef(null)
  run.current  = onRun
  list.current = objects

  useEffect(() => {
    if (window.matchMedia('(max-width: 800px), (pointer: coarse)').matches) { setMode('plain'); return }
    let alive = true
    const tooLong = setTimeout(() => alive && setMode(m => (m === 'wait' ? 'plain' : m)), 10_000)
    loader.init().then(() => alive && setMode(m => (m === 'wait' ? 'editor' : m)), () => alive && setMode('plain'))
    return () => { alive = false; clearTimeout(tooLong); provider.current?.dispose() }
  }, [])

  // The editor keeps its own text. It is only replaced when the page asks for it (an example,
  // Format). Sending every letter back would lose letters while typing fast.
  useEffect(() => { if (editor.current && editor.current.getValue() !== value) editor.current.setValue(value) }, [replaced]) // eslint-disable-line react-hooks/exhaustive-deps

  if (mode === 'wait') return <div className="soql-editor"><div className="loading"><span className="spinner" aria-hidden /> Loading the editor…</div></div>
  if (mode === 'plain') return (
    <textarea className="soql-plain" aria-label="SOQL query" value={value} spellCheck={false} autoCapitalize="none" autoCorrect="off"
      onChange={e => onChange(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); run.current() } }} />
  )
  return (
    <div className="soql-editor">
      <Monaco
        language="soql" theme={`soql-${theme}`} defaultValue={value} onChange={v => onChange(v || '')} beforeMount={setup}
        onMount={(instance, monaco) => {
          editor.current = instance
          provider.current?.dispose()
          provider.current = suggest(monaco, list, client)
          instance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => run.current())
        }}
        options={{
          ariaLabel: 'SOQL query', minimap: { enabled: false }, fontSize: 16, fontFamily: "'JetBrains Mono Variable', 'Courier New', monospace", wordWrap: 'on', tabSize: 2, automaticLayout: true,
          scrollBeyondLastLine: false, padding: { top: 14, bottom: 14 }, contextmenu: false, quickSuggestions: { other: true, comments: false, strings: false }, fixedOverflowWidgets: true, tabFocusMode: false,
        }}
      />
    </div>
  )
}
