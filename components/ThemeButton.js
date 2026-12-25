'use client'

import { useSyncExternalStore } from 'react'
import Icon from '@/components/ui/Icon'
import { getTheme, onThemeChange, setTheme } from '@/lib/theme'

export const useTheme = () => useSyncExternalStore(onThemeChange, getTheme, () => 'dark')

export default function ThemeButton({ className = 'icon-btn' }) {
  const theme = useTheme()
  const next  = theme === 'light' ? 'dark' : 'light'
  return (
    <button type="button" className={className} aria-label={`Use ${next} colours`} title={`Use ${next} colours`} onClick={() => setTheme(next)}>
      <Icon name={theme === 'light' ? 'moon' : 'sun'} />
    </button>
  )
}
