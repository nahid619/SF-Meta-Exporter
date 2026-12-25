'use client'

import { Component } from 'react'
import { Note } from '@/components/ui/parts'

/** When the page of one tool breaks, the menu stays, so the other tools still work. */
export default class ToolBoundary extends Component {
  state = { error: null }

  static getDerivedStateFromError(error) {
    if (String(error?.digest).startsWith('NEXT_')) throw error // a redirect of Next.js, not a problem
    return { error }
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="page">
        <Note tone="bad" title="This page stopped working" actions={<>
          <button type="button" className="btn small" onClick={() => this.setState({ error: null })}>Try again</button>
          <button type="button" className="btn small" onClick={() => window.location.reload()}>Reload the page</button>
        </>}>
          <p>{error.message || 'Unknown error'}</p>
          <p>Changes that Salesforce already confirmed are saved there.</p>
        </Note>
      </div>
    )
  }
}
