import { useSyncExternalStore } from 'react'
import { Moon, Sun } from './ink-icons'
import { InkButton } from './InkButton'
import { InkPlate } from './InkPlate'

function watchTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  return () => observer.disconnect()
}

function isDark() {
  return document.documentElement.dataset.theme === 'dark'
}

export function ThemeToggle({ dock = false }: { dock?: boolean }) {
  const dark = useSyncExternalStore(watchTheme, isDark, () => false)

  function toggleTheme() {
    const theme = dark ? 'light' : 'dark'
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#e9e4d6' : '#1c1512')
    try {
      localStorage.setItem('adaptivevideo-theme', theme)
    } catch {
      // Theme can still change when browser storage is unavailable.
    }
  }

  const Icon = dark ? Sun : Moon
  if (dock) return <button className="dock-entry dock-theme" type="button" aria-label="Dark ink" aria-pressed={dark} onClick={toggleTheme}>
    <InkPlate><Icon size={19} /></InkPlate><span>Ink</span>
  </button>
  return <InkButton className="icon-button ink-toggle" aria-label="Dark ink" aria-pressed={dark}
    title={dark ? 'Switch to paper' : 'Switch to dark ink'} onClick={toggleTheme}><Icon aria-hidden="true" size={19} /></InkButton>
}
