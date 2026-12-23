import { useEffect, useRef, useState } from 'react'
import Racer from './Racer'
import styles from './RaceBanner.module.css'

export default function RaceBanner({ dark }: { dark: boolean }) {
  const [playing, setPlaying] = useState(false)
  const [available, setAvailable] = useState(false)
  const [fallback, setFallback] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setPlaying(!motion.matches)
    sync()
    motion.addEventListener('change', sync)
    return () => motion.removeEventListener('change', sync)
  }, [])

  useEffect(() => {
    const element = canvas.current!
    if (!element.getContext('webgl2',{alpha:true,antialias:true})) {
      setFallback(true)
      return
    }
    let disposed = false
    let cleanup: (()=>void) | undefined
    import('./circuit').then(({createCircuit})=>{
      if (disposed) return
      const race = createCircuit(element)
      let last = 0, frame = 0
      const style = getComputedStyle(document.documentElement)
      const draw = (time:number) => {
        const dt = last ? Math.min((time-last)/1000,.05) : 0
        last=time
        const phase = Number(style.getPropertyValue('--night')) || 0
        const moving = element.dataset.playing === 'true'
        race.draw(moving ? dt : 0,phase)
        frame = moving || (phase>0 && phase<1) ? requestAnimationFrame(draw) : 0
      }
      const wake = () => {
        if (!frame) {
          last=0
          frame=requestAnimationFrame(draw)
        }
      }
      const observer = new MutationObserver(wake)
      observer.observe(element,{attributes:true,attributeFilter:['data-playing','data-dark']})
      // Coalesce resize events with the next frame, including when paused.
      const resize = new ResizeObserver(wake)
      resize.observe(element)
      document.documentElement.addEventListener('transitionstart',wake)
      document.documentElement.addEventListener('transitionend',wake)
      setAvailable(true)
      cleanup=()=>{
        cancelAnimationFrame(frame)
        observer.disconnect()
        resize.disconnect()
        document.documentElement.removeEventListener('transitionstart',wake)
        document.documentElement.removeEventListener('transitionend',wake)
        race.dispose()
      }
    }).catch(() => {
      if (!disposed) setFallback(true)
    })
    return ()=>{ disposed=true; cleanup?.() }
  }, [])

  return (
    <div className={styles.banner} role="group"
      aria-label={`A drone follows a blue Formula 1 car around a circuit ${dark ? 'under floodlights' : 'in daylight'}.`}>
      <svg viewBox="0 0 900 260" preserveAspectRatio="xMidYMin slice" aria-hidden>
        <defs>
          <linearGradient id="sky" x2="0" y2=".43">
            <stop stopColor={dark ? '#050c29' : '#4799ef'}/><stop offset="1" stopColor={dark ? '#344882' : '#d4f3ff'}/>
          </linearGradient>
          <linearGradient id="twilight" x2="0" y2=".38">
            <stop stopColor="#694b9c"/><stop offset=".49" stopColor="#ff8471"/><stop offset="1" stopColor="#ffd384"/>
          </linearGradient>
        </defs>
        <rect width="900" height="260" fill="url(#sky)"/>
        <rect className={styles.twilight} width="900" height="260" fill="url(#twilight)"/>
        <g className={styles.sun} fill="#fff2be">
          <circle cx="552" cy="34" r="38" opacity=".22"/>
          <circle cx="552" cy="34" r="21"/>
        </g>
        <g className={styles.stars} fill="#effaff">
          {Array.from({length: 65}, (_, i) => (
            <circle key={i} cx={(i * 367) % 900} cy={5 + (i*i*7) % 97} r={i%5 ? 1 : 1.8}/>
          ))}
        </g>
        <g className={styles.moon} fill="#effaff">
          <circle cx="550" cy="34" r="27" opacity=".1"/>
          <circle cx="550" cy="34" r="17"/>
        </g>
        {fallback && <>
          <rect y="138" width="900" height="122" fill={dark ? '#16243f' : '#637187'}/>
          <path stroke="#d5e8ff" strokeWidth="10" strokeDasharray="40 40" d="M0 157h900M0 247h900"/>
          <Racer/>
        </>}
      </svg>
      <canvas ref={canvas} data-playing={playing} data-dark={dark} aria-hidden/>
      {available && <button aria-label={playing ? 'Pause race animation' : 'Play race animation'}
        onClick={() => setPlaying(!playing)}>
        <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden>
          <path d={playing ? 'M5 4h3v12H5zm7 0h3v12h-3z' : 'M6 3v14l11-7z'}/>
        </svg>
      </button>}
    </div>
  )
}
