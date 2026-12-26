'use client'

import { useRef, useState } from 'react'
import Hero from '../components/Hero'
import Experience from '../components/Experience'
import Extracurriculars from '../components/Extracurriculars'
import Projects from '../components/Projects'
import Skills from '../components/Skills'

const sections = { Experience, Extracurriculars, Projects, Skills }
type Section = keyof typeof sections

export default function Home() {
  const [active, setActive] = useState<Section>('Experience')
  const panelRef = useRef<HTMLElement>(null)
  const Panel = sections[active]

  return (
    <main>
      <Hero />
      <nav aria-label="Portfolio">
        {(Object.keys(sections) as Section[]).map(name => (
          <button
            key={name}
            aria-pressed={active === name}
            onClick={() => {
              setActive(name)
              if (panelRef.current) panelRef.current.scrollTop = 0
            }}
          >
            {name}
          </button>
        ))}
      </nav>
      <section ref={panelRef} aria-label={active}><Panel /></section>
    </main>
  )
}
