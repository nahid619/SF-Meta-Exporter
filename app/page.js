import { redirect } from 'next/navigation'
import { getSession, isSecretReady } from '@/lib/session'

export const dynamic = 'force-dynamic'

export default async function RootPage() {
  if (!isSecretReady()) redirect('/login') // the login page explains what is missing
  const session = await getSession()
  if (session.accessToken) {
    redirect('/dashboard')
  } else {
    redirect('/login')
  }
}
