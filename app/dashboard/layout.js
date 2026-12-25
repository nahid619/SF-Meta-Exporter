import { redirect } from 'next/navigation'
import { getSession, isSecretReady } from '@/lib/session'
import OrgProvider from '@/components/OrgProvider'
import Shell from '@/components/Shell'
import './dashboard.css'

export const dynamic = 'force-dynamic'

export default async function DashboardLayout({ children }) {
  if (!isSecretReady()) redirect('/login')
  const session = await getSession()
  if (!session.accessToken) redirect('/login')

  // Only what the browser may know. The tokens stay on the server.
  const { instanceUrl, apiVersion, org = null, userInfo = null } = session
  return (
    <OrgProvider key={instanceUrl} session={{ instanceUrl, apiVersion, org, userInfo }}>
      <Shell>{children}</Shell>
    </OrgProvider>
  )
}
