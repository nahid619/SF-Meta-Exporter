/** Dark or light colours. The choice stays in this browser. Dark is the normal one. */
const KEY = 'sfmeta_theme'

/** Runs before the first paint (see app/layout.js), so the page never flashes in the wrong colours. */
export const THEME_SCRIPT = `try{if(localStorage.getItem('${KEY}')==='light')document.documentElement.dataset.theme='light'}catch(e){}`

export const getTheme = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark')

export function setTheme(theme) {
  document.documentElement.dataset.theme = theme
  try { localStorage.setItem(KEY, theme) } catch { /* private window: only for now */ }
  window.dispatchEvent(new Event('sfmeta:theme'))
}

/** For useSyncExternalStore */
export function onThemeChange(tell) {
  const fromOtherTab = e => {
    if (e.key !== KEY) return
    document.documentElement.dataset.theme = e.newValue === 'light' ? 'light' : 'dark'
    window.dispatchEvent(new Event('sfmeta:theme'))
  }
  window.addEventListener('sfmeta:theme', tell)
  window.addEventListener('storage', fromOtherTab)
  return () => { window.removeEventListener('sfmeta:theme', tell); window.removeEventListener('storage', fromOtherTab) }
}
