'use client'

import { useState } from 'react'
import Hero from '../components/Hero'
import Experience from '../components/Experience'
import Projects from '../components/Projects'
import Skills from '../components/Skills'

const sections = { Experience, Projects, Skills }
type Section = keyof typeof sections

export default function Home() {
  const [active, setActive] = useState<Section>('Experience')
  const Panel = sections[active]

  return (
    <main>
      <Hero />
      <nav aria-label="Portfolio">
        {(Object.keys(sections) as Section[]).map(name => (
          <button key={name} aria-pressed={active === name} onClick={() => setActive(name)}>
            {name}
          </button>
        ))}
      </nav>
      <section aria-label={active}><Panel /></section>
    </main>
  )
}
