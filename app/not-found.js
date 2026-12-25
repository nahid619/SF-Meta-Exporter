import Link from 'next/link'

export const metadata = { title: 'Page not found · SF Meta Exporter' }

export default function NotFound() {
  return (
    <div className="callback-wrap bg-dots">
      <main className="callback-card">
        <h1 className="callback-title">This page does not exist</h1>
        <p className="callback-msg">The address may have changed. All tools are on the dashboard.</p>
        <Link href="/dashboard" className="btn-primary">Go to the dashboard</Link>
      </main>
    </div>
  )
}
