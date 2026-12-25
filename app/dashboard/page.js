import Link from 'next/link'
import Icon from '@/components/ui/Icon'
import { GROUPS } from '@/lib/menu'

export const metadata = { title: 'Dashboard · SF Meta Exporter' }

export default function DashboardPage() {
  return (
    <div className="page">
      <header className="page-head">
        <h1>What do you want to do?</h1>
        <p>The bar at the top is red in a production org and green in a sandbox or developer org.</p>
      </header>
      <div className="home">
        {GROUPS.map(group => (
          <section key={group.title} className="home-group" style={{ '--hue': group.hue }}>
            <h2>{group.title}</h2>
            {group.tools.map(tool => (
              <Link key={tool.id} href={`/dashboard/${tool.id}`} prefetch={false}>
                <Icon name={tool.icon} size={22} />
                <span><strong>{tool.name}</strong><small>{tool.short}</small></span>
              </Link>
            ))}
          </section>
        ))}
      </div>
    </div>
  )
}
