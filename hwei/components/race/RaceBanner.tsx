import { useEffect, useRef, useState } from 'react'
import Racer from './Racer'
import styles from './RaceBanner.module.css'

const ease = (t:number) => t*t*(3-2*t)

export default function RaceBanner({ dark }: { dark: boolean }) {
  const [playing, setPlaying] = useState(false)
  const [rain, setRain] = useState(false)
  const [available, setAvailable] = useState(false)
  const [fallback, setFallback] = useState(false)
  const [lights, setLights] = useState(0)
  const [lightsOut, setLightsOut] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const lens = useRef<HTMLDivElement>(null)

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
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const style = getComputedStyle(document.documentElement)
    const timers:number[] = []
    const rafs:number[] = []
    let launched = reduced
    let startWake: (()=>void) | undefined

    const yieldPaint = () => new Promise<void>(resolve => {
      const r = requestAnimationFrame(() => {
        const t = window.setTimeout(resolve, 0)
        timers.push(t)
      })
      rafs.push(r)
    })

    // Start fetching the circuit module asynchronously right away (non-blocking)
    // so it is already downloaded by the time the 5 red lights finish counting.
    const modulePromise = import('./circuit')

    // Real-F1-style cadence: rock-solid identical intervals for 0 -> 1 -> 2 -> 3 -> 4 -> 5,
    // then hold on ALL 5 red lights while the track builds, compiles WebGL shaders,
    // and warms up frames — and press "LIGHTS OUT" (0) the instant it is ready to go.
    const lightStepMs = 820
    const minHoldMs = 520

    const waitMs = (ms:number) => new Promise<void>(resolve => {
      timers.push(window.setTimeout(resolve, ms))
    })

    const boot = async () => {
      try {
        // Build the track in ~8ms async slices, compile shaders asynchronously,
        // and yield between warmup frames so the entire page stays responsive
        // throughout the 5-light hold.
        const prepare = async () => {
          const {createCircuit} = await modulePromise
          if (disposed) return false
          await yieldPaint()
          if (disposed) return false
          const race = await createCircuit(element, () => disposed)
          if (!race) return false
          if (disposed) { race.dispose(); return false }
          let last = 0, frame = 0, weather = 0, residue = 0
          let lineWater = 0, standingWater = 0
          const draw = (time:number) => {
            const elapsed = last ? (time-last)/1000 : 0
            const dt = Math.min(elapsed,.033)
            last=time
            const phase = Number(style.getPropertyValue('--night')) || 0
            const moving = launched && element.dataset.playing === 'true'
            // Rain clears before the surface. Tyres clear the racing line
            // while water remains on the less travelled parts of the road.
            const raining = element.dataset.rain==='true'
            weather = Math.max(0,Math.min(1,weather+(raining?1:-1)*elapsed/9))
            lineWater = raining ? Math.min(1,lineWater+elapsed/9) : Math.max(0,lineWater-elapsed/17)
            standingWater = raining ? Math.min(1,standingWater+elapsed/9) : Math.max(0,standingWater-elapsed/32)
            const rain = ease(weather)
            residue = Math.max(rain,residue-elapsed/15)
            if(lens.current) lens.current.style.opacity=String(residue)
            race.draw(moving ? dt : 0,phase,rain,ease(lineWater),ease(standingWater))
            const changing = raining ? weather<1 : standingWater>0 || residue>0
            frame = moving || changing || (phase>0 && phase<1) ? requestAnimationFrame(draw) : 0
          }
          const wake = () => {
            if (!frame) {
              last=0
              frame=requestAnimationFrame(draw)
            }
          }
          const observer = new MutationObserver(wake)
          observer.observe(element,{attributes:true,attributeFilter:['data-playing','data-dark','data-rain']})
          // Coalesce resize events with the next frame, including when paused.
          const resize = new ResizeObserver(wake)
          resize.observe(element)
          document.documentElement.addEventListener('transitionstart',wake)
          document.documentElement.addEventListener('transitionend',wake)
          cleanup=()=>{
            cancelAnimationFrame(frame)
            observer.disconnect()
            resize.disconnect()
            document.documentElement.removeEventListener('transitionstart',wake)
            document.documentElement.removeEventListener('transitionend',wake)
            race.dispose()
          }
          const initPhase = Number(style.getPropertyValue('--night')) || 0
          await race.compileAsync()
          if (disposed) return false
          await yieldPaint()
          if (disposed) return false
          race.draw(0, initPhase, 0, 0, 0)
          await yieldPaint()
          if (disposed) return false
          race.draw(0, initPhase, 0, 0, 0)
          startWake = () => {
            last = performance.now()
            wake()
          }
          return true
        }

        if (!reduced) {
          // Preserve a steady ~820ms interval between every light (no drift catch-up).
          for (let n=1;n<=5;n++) {
            await waitMs(lightStepMs)
            if (disposed) return
            setLights(n)
            await yieldPaint()
            if (disposed) return
          }

          // Hold on all 5 red lights while the track builds, shaders compile
          // asynchronously, and warmup frames run with yields between steps.
          const holdStart = performance.now()
          const ready = await prepare()
          if (!ready || disposed) return
          const remaining = minHoldMs - (performance.now() - holdStart)
          if (remaining > 0) {
            await waitMs(remaining)
            if (disposed) return
          }
        } else {
          const ready = await prepare()
          if (!ready || disposed) return
        }

        // LIGHTS OUT AND AWAY WE GO!
        launched = true
        setLights(0)
        setLightsOut(true)
        setAvailable(true)
        startWake?.()
      } catch {
        if (!disposed) setFallback(true)
      }
    }
    void boot()

    return ()=>{
      disposed=true
      timers.forEach(id=>clearTimeout(id))
      rafs.forEach(id=>cancelAnimationFrame(id))
      cleanup?.()
    }
  }, [])

  return (
    <div className={styles.banner} role="group"
      aria-label={`A drone follows a blue Formula 1 car around a circuit ${dark ? 'under floodlights' : 'in daylight'}.`}>
      {fallback && <svg viewBox="0 0 900 260" preserveAspectRatio="xMidYMin slice" aria-hidden>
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
        <rect y="138" width="900" height="122" fill={dark ? '#16243f' : '#637187'}/>
        <path stroke="#d5e8ff" strokeWidth="10" strokeDasharray="40 40" d="M0 157h900M0 247h900"/>
        <Racer/>
      </svg>}
      <canvas ref={canvas} data-playing={playing} data-dark={dark} data-rain={rain}
        style={{opacity: available ? 1 : 0}} aria-hidden/>
      <div className={`${styles.loading} ${lightsOut || fallback ? styles.loaded : ''}`}
        data-dark={dark} role="status" aria-live="polite" aria-hidden={lightsOut || fallback}>
        <div className={styles.gantry} aria-label="Five red lights race start countdown">
          {Array.from({length:5},(_,i)=>(
            <span key={i} className={styles.pod}>
              <i className={lights>i ? styles.lit : undefined}/>
              <i className={lights>i ? styles.lit : undefined}/>
            </span>
          ))}
        </div>
      </div>
      <div ref={lens} className={styles.lens} aria-hidden>
        {Array.from({length:5},(_,i)=>
          <i key={i} style={{left:`${(i*37+7)%94}%`,width:1.5+i%3*.5,height:10+i%4*3,
            animationDuration:`${7+i%4}s`,animationDelay:`-${i*1.9}s`,
            animationPlayState:playing?'running':'paused'}}/>)}
      </div>
      {available && <button className={styles.rain} aria-label="Rain" aria-pressed={rain}
        title={rain?'Switch to dry weather':'Switch to rain'} onClick={()=>setRain(!rain)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M5 14a4 4 0 0 1 0-8 6 6 0 0 1 11.4 1.2A3.5 3.5 0 1 1 19 14H5Z"/>
          <path d="m8 17-1 2m6-2-2 4m7-4-1 2"/>
        </svg>
      </button>}
      {available && <button aria-label={playing ? 'Pause race animation' : 'Play race animation'}
        onClick={() => setPlaying(!playing)}>
        <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden>
          <path d={playing ? 'M5 4h3v12H5zm7 0h3v12h-3z' : 'M6 3v14l11-7z'}/>
        </svg>
      </button>}
    </div>
  )
}
