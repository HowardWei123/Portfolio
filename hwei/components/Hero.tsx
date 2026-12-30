import RaceBanner from './race/RaceBanner'
import { useEffect, useSyncExternalStore } from 'react'

function subscribeTheme(callback: () => void) {
  window.addEventListener('storage', callback)
  window.addEventListener('theme-change', callback)
  return () => {
    window.removeEventListener('storage', callback)
    window.removeEventListener('theme-change', callback)
  }
}

function getThemeSnapshot() {
  return (localStorage.getItem('theme') ?? 'light') === 'dark'
}

function getServerThemeSnapshot() {
  return false
}

export default function Hero() {
  const dark = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getServerThemeSnapshot,
  )

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  }, [dark])

  function toggleTheme() {
    document.documentElement.dataset.animateTheme = 'true'
    const next = dark ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    localStorage.setItem('theme', next)
    window.dispatchEvent(new Event('theme-change'))
  }

  return (
    <>
      <header>
        <a href="mailto:howardwei21@gmail.com">Email</a>
        <a href="https://github.com/HowardWei123">GitHub</a>
        <a href="https://www.linkedin.com/in/weihoward">LinkedIn</a>
        <a href="/Howard_Wei_resume.pdf" target="_blank" rel="noopener noreferrer">
          Résumé
          <svg className="ext-arrow" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 11L11 5M6 5h5v5" />
          </svg>
        </a>
        <button aria-label="Dark mode" aria-pressed={dark} onClick={toggleTheme}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            {dark ? <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/></> :
              <path d="M21 14A9 9 0 0 1 10 3a8 8 0 0 0 11 11Z"/>}
          </svg>
        </button>
      </header>
      <RaceBanner dark={dark} />
      <div className="hero">
        <h1>Howard Wei</h1>
        <p>Computer Science Student at San Jose State University</p>
        <p>Concentrations in Software Engineering, Machine Learning, and Data Analysis</p>
      </div>
    </>
  )
}
