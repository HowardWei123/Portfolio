import RaceBanner from './race/RaceBanner'
import { useEffect, useState } from 'react'

export default function Hero() {
  const [dark, setDark] = useState(false)
  useEffect(() => {
    const theme = localStorage.getItem('theme') ?? 'light'
    document.documentElement.dataset.theme = theme
    setDark(theme === 'dark')
  }, [])

  function toggleTheme() {
    document.documentElement.dataset.animateTheme = 'true'
    document.documentElement.dataset.theme = dark ? 'light' : 'dark'
    localStorage.setItem('theme', document.documentElement.dataset.theme)
    setDark(!dark)
  }

  return (
    <>
      <header>
        <a href="mailto:howardwei21@gmail.com">Email</a>
        <a href="https://github.com/HowardWei123">GitHub</a>
        <a href="https://www.linkedin.com/in/weihoward">LinkedIn</a>
        <a href="/Howard_Wei_resume.pdf" target="_blank" rel="noopener noreferrer">Résumé <span aria-hidden>↗</span></a>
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
