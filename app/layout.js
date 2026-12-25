// Fonts are part of the app, so they load fast and never depend on another website
import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import './globals.css'
import { THEME_SCRIPT } from '@/lib/theme'

export const metadata = {
  title:       'SF Meta Exporter',
  description: 'Export, check, back up and compare Salesforce orgs from the browser.',
  icons: {
    icon:             '/favicon.ico',
    shortcut:         '/favicon.ico',
    apple:            '/icon-192.png',
    other: [
      { rel: 'icon', type: 'image/png', sizes: '192x192', url: '/icon-192.png' },
      { rel: 'icon', type: 'image/png', sizes: '512x512', url: '/icon-512.png' },
    ],
  },
}

export const viewport = {
  width:        'device-width',
  initialScale: 1,
  themeColor:   '#101a2e',
}

export default function RootLayout({ children }) {
  return (
    // The script changes <html> before React starts, so React must not complain about it
    <html lang="en" suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        {children}
      </body>
    </html>
  )
}
