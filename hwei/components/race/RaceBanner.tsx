import { useEffect, useRef, useState, type PointerEvent } from 'react'
import Racer from './Racer'
import DrivingPanel from './DrivingPanel'
import RaceInstruments, { clock, type Instruments } from './RaceInstruments'
import { DriveControls } from './driveControls'
import { formatDamageCost, type DamageItem } from './raceDamage'
import SessionSummary, { type SessionStats, type SessionSummaryData } from './SessionSummary'
import styles from './RaceBanner.module.css'

const lightStepMs = 800
const ease = (t:number) => t*t*(3-2*t)

function startLights(first:number, show:(count:number)=>void, finish:()=>void) {
  let count = first
  let timer:number
  function next() {
    if (count===5) {
      timer = window.setTimeout(finish,500+Math.random()*1300)
    } else {
      timer = window.setTimeout(()=>{
        show(++count)
        next()
      },lightStepMs)
    }
  }
  next()
  return ()=>window.clearTimeout(timer)
}

export default function RaceBanner({ dark }: { dark: boolean }) {
  const [autoplay, setAutoplay] = useState(false)
  const [driving,setDriving] = useState(false)
  const [paused,setPaused] = useState(false)
  const [settings,setSettings] = useState(false)
  const [controls] = useState(()=>new DriveControls())
  const [fullscreen,setFullscreen] = useState(false)
  const [resetId,setResetId] = useState(0)
  const banner = useRef<HTMLDivElement>(null)
  const instruments = useRef<Instruments>(null)
  const [countdown,setCountdown] = useState(-1)
  const [resetting,setResetting] = useState(false)
  const [reactionMs,setReactionMs] = useState<number|null>(null)
  const reactionArm = useRef<{lightsOut:number,gas:number,brake:number,steer:number}|null>(null)
  const reactionTimer = useRef<number|undefined>(undefined)
  const reactionsRef = useRef<number[]>([])
  const statsGetter = useRef<(()=>SessionStats)|null>(null)
  const [summaryData,setSummaryData] = useState<SessionSummaryData|null>(null)
  const [summaryOpen,setSummaryOpen] = useState(false)
  const [endedSummary,setEndedSummary] = useState(false)
  const [dnf,setDnf] = useState<{lap:number,time:number,damageCost:number,items:DamageItem[]}|null>(null)
  const [hoveredMarker,setHoveredMarker] = useState<string|null>(null)
  const [pinnedMarker,setPinnedMarker] = useState<string|null>(null)
  const activeMarker = hoveredMarker ?? pinnedMarker
  const markerNodes = useRef(new Map<string,HTMLButtonElement>())
  const running = driving ? !paused : autoplay
  const [rain, setRain] = useState(false)
  const [available, setAvailable] = useState(false)
  const [fallback, setFallback] = useState(false)
  const [gridReady,setGridReady] = useState(false)
  const [introDone,setIntroDone] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const speedBlur = useRef<HTMLDivElement>(null)
  const lens = useRef<HTMLDivElement>(null)

  const playing = available && running && !settings && !summaryOpen && !countdown && !resetting && !dnf
  const initialStart = countdown<0
  const counting = gridReady && running && !settings && !summaryOpen && countdown!==0 && !resetting && !dnf

  function hasRealDriveStats(stats:SessionStats, outcome:'Paused'|'DNF'|'Ended') {
    return stats.mode === 'Drive' && (
      outcome === 'DNF' ||
      stats.distanceKm > 0 ||
      stats.lapTime > 0 ||
      stats.laps.length > 0 ||
      stats.wallHits > 0 ||
      stats.damageCost > 0
    )
  }

  function captureSummary(outcome:'Paused'|'DNF'|'Ended', dnfItems?:DamageItem[]) {
    if (!driving) return
    const stats = statsGetter.current?.()
    if (!stats || !hasRealDriveStats(stats, outcome)) return
    setSummaryData({
      ...stats,
      outcome,
      reactionsMs: [...reactionsRef.current],
      dnfItems,
    })
  }

  function openSummary() {
    if (!summaryData) return
    clearReaction()
    setSummaryOpen(true)
  }

  function clearReaction() {
    reactionArm.current = null
    if (reactionTimer.current !== undefined) {
      window.clearTimeout(reactionTimer.current)
      reactionTimer.current = undefined
    }
    setReactionMs(null)
  }

  useEffect(()=>{
    if (counting) return startLights(initialStart ? 0 : 1,setCountdown,()=>{
      if (driving) {
        const snap = controls.read()
        reactionArm.current = {
          lightsOut: performance.now(),
          gas: snap.gas,
          brake: snap.brake,
          steer: snap.steer,
        }
      }
      setCountdown(0)
    })
  },[counting,initialStart,driving,controls])

  useEffect(()=>{
    return ()=>{
      if (reactionTimer.current !== undefined) window.clearTimeout(reactionTimer.current)
    }
  },[])

  useEffect(()=>{
    if (!driving || settings || summaryOpen || dnf || resetting || paused) {
      reactionArm.current = null
    }
  },[driving,settings,summaryOpen,dnf,resetting,paused])

  useEffect(()=>{
    if (!resetting) return
    const midpoint = window.setTimeout(()=>{
      controls.reset()
      clearReaction()
      reactionsRef.current = []
      setSummaryData(null)
      setSummaryOpen(false)
      setEndedSummary(false)
      setDnf(null)
      setHoveredMarker(null)
      setPinnedMarker(null)
      markerNodes.current.clear()
      setResetId(id=>id+1)
    },1000)
    const finish = window.setTimeout(()=>setResetting(false),2000)
    return ()=>{
      window.clearTimeout(midpoint)
      window.clearTimeout(finish)
    }
  },[controls,resetting])

  const togglePlayback = () => {
    autoPausedRef.current = false
    clearReaction()
    if (running) captureSummary('Paused')
    else setEndedSummary(false)
    if (driving) setPaused(running)
    else setAutoplay(!running)
    setCountdown(running ? 0 : 1)
  }

  // Global pause/resume shortcut (Space or P) independent of the active input mode,
  // especially useful with mouse steering so moving toward the pause button won't steer.
  useEffect(()=>{
    const onKeyDown = (event:KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
      if (settings || summaryOpen || dnf || resetting || !gridReady || fallback) return
      const target = event.target as HTMLElement | null
      if (target && target.closest('input, textarea, select, [contenteditable]')) return
      const key = event.key.toLowerCase()
      if (key==='p' || event.code==='Space') {
        if (event.code==='Space' && target?.closest('button, a')) return
        event.preventDefault()
        autoPausedRef.current = false
        clearReaction()
        if (running && driving) {
          const stats = statsGetter.current?.()
          if (stats && hasRealDriveStats(stats, 'Paused')) {
            setSummaryData({...stats,outcome:'Paused',reactionsMs:[...reactionsRef.current]})
          }
        } else if (!running) {
          setEndedSummary(false)
        }
        if (driving) setPaused(running)
        else setAutoplay(!running)
        setCountdown(running ? 0 : 1)
      }
    }
    window.addEventListener('keydown',onKeyDown)
    return ()=>window.removeEventListener('keydown',onKeyDown)
  },[driving,running,settings,summaryOpen,dnf,resetting,gridReady,fallback])

  function trackMouse(event:PointerEvent<HTMLDivElement>) {
    if (!driving || !running || settings || summaryOpen || dnf || resetting || event.pointerType!=='mouse') return
    const rect = event.currentTarget.getBoundingClientRect()
    const overButton = (event.target as Element).closest('button')
    // Remember aim through the lights, but do not carry a menu click into the race.
    const buttons = !playing || (overButton && event.type==='pointerdown') ? 0 : event.buttons
    controls.moveMouse(event.clientX-rect.left,rect.width,buttons)
  }

  useEffect(()=>{
    const sync = ()=>{
      const active = document.fullscreenElement===banner.current
      setFullscreen(active)
      if (!active) {
        const orientation = screen.orientation as ScreenOrientation & { unlock?:()=>void }
        try { orientation?.unlock?.() } catch { /* unsupported */ }
      }
    }
    const escape = (event:KeyboardEvent)=>{
      if (event.key==='Escape' && !document.fullscreenElement && !settings) setFullscreen(false)
    }
    document.addEventListener('fullscreenchange',sync)
    document.addEventListener('keydown',escape)
    return ()=>{
      document.removeEventListener('fullscreenchange',sync)
      document.removeEventListener('keydown',escape)
    }
  },[settings])

  useEffect(()=>{
    const portrait = matchMedia('(pointer: coarse) and (orientation: portrait)')
    const syncLandscape = ()=>controls.setForceLandscape(fullscreen && portrait.matches)
    syncLandscape()
    portrait.addEventListener('change',syncLandscape)
    return ()=>{
      portrait.removeEventListener('change',syncLandscape)
      controls.setForceLandscape(false)
    }
  },[controls,fullscreen])

  async function expand() {
    const element = banner.current
    if (!element) return
    const orientation = screen.orientation as ScreenOrientation & {
      lock?:(orientation:string)=>Promise<void>
      unlock?:()=>void
    }
    if (fullscreen) {
      try { orientation?.unlock?.() } catch { /* unsupported */ }
      if (document.fullscreenElement===element) await document.exitFullscreen()
      setFullscreen(false)
    } else {
      // Fall back to CSS fullscreen on mobile browsers without native fullscreen (e.g., iOS Safari).
      try {
        await element.requestFullscreen()
        if (matchMedia('(pointer: coarse)').matches) {
          try { await orientation?.lock?.('landscape') } catch { /* CSS rotation handles portrait fallback */ }
        }
      } catch {
        setFullscreen(true)
      }
    }
  }

  // Keep listeners registered once via a live ref so tab/window transitions can never
  // miss a pause or accidentally auto-resume when returning from Alt+Tab.
  const pauseCtx = useRef({driving,running,settings,summaryOpen,dnf,resetting,fallback})
  const autoPausedRef = useRef(false)
  useEffect(()=>{
    pauseCtx.current = {driving,running,settings,summaryOpen,dnf,resetting,fallback}
  },[driving,running,settings,summaryOpen,dnf,resetting,fallback])

  useEffect(()=>{
    const autoPause = () => {
      const ctx = pauseCtx.current
      if (ctx.settings || ctx.summaryOpen || ctx.dnf || ctx.resetting || ctx.fallback) return
      if (!ctx.running) return
      controls.releaseMouse()
      clearReaction()
      if (ctx.driving) {
        autoPausedRef.current = false
        const stats = statsGetter.current?.()
        if (stats && hasRealDriveStats(stats, 'Paused')) {
          setSummaryData({...stats,outcome:'Paused',reactionsMs:[...reactionsRef.current]})
        }
        setPaused(true)
      } else {
        autoPausedRef.current = true
        setAutoplay(false)
      }
      setCountdown(0)
    }
    const autoResume = () => {
      if (!autoPausedRef.current || document.hidden || !document.hasFocus()) return
      const ctx = pauseCtx.current
      if (ctx.driving || ctx.running || ctx.settings || ctx.summaryOpen || ctx.dnf || ctx.resetting || ctx.fallback) {
        autoPausedRef.current = false
        return
      }
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        autoPausedRef.current = false
        return
      }
      autoPausedRef.current = false
      setAutoplay(true)
      setCountdown(0)
    }
    const onVisibility = () => {
      if (document.hidden) autoPause()
      else autoResume()
    }
    document.addEventListener('visibilitychange',onVisibility)
    window.addEventListener('blur',autoPause)
    window.addEventListener('focus',autoResume)
    window.addEventListener('pagehide',autoPause)
    return ()=>{
      document.removeEventListener('visibilitychange',onVisibility)
      window.removeEventListener('blur',autoPause)
      window.removeEventListener('focus',autoResume)
      window.removeEventListener('pagehide',autoPause)
    }
  },[controls])

  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const init = () => {
      if (!motion.matches && !document.hidden && document.hasFocus()) setAutoplay(true)
    }
    const onChange = () => {
      if (motion.matches) setAutoplay(false)
    }
    init()
    motion.addEventListener('change', onChange)
    return () => motion.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    const element = canvas.current!
    if (!element.getContext('webgl2',{alpha:true,antialias:true})) {
      setFallback(true)
      return
    }
    let disposed = false
    let cleanup: (()=>void) | undefined
    const style = getComputedStyle(document.documentElement)
    const timers:number[] = []
    const rafs:number[] = []

    const yieldPaint = () => new Promise<void>(resolve => {
      const r = requestAnimationFrame(() => {
        const t = window.setTimeout(resolve, 0)
        timers.push(t)
      })
      rafs.push(r)
    })

    const boot = async () => {
      try {
        const prepare = async () => {
          const {createCircuit} = await import('./circuit')
          if (disposed) return false
          const phase = Number(style.getPropertyValue('--night')) || 0
          const race = await createCircuit(element, () => disposed, phase, ()=>{
            setGridReady(true)
          })
          if (!race) return false
          if (disposed) { race.dispose(); return false }
          statsGetter.current = race.getStats
          let last = 0, frame = 0, weather = 0, residue = 0
          let lineWater = 0, standingWater = 0
          const draw = (time:number) => {
            if (document.hidden) {
              last = 0
              frame = 0
              return
            }
            const moving = element.dataset.playing === 'true'
            const isDnf = element.dataset.dnf === 'true'
            const realElapsed = last ? Math.min(.1,Math.max(0,time-last)/1000) : 0
            // Clamp elapsed time so tab suspension or stalls can never inflate lap timers.
            const rawElapsed = (moving || isDnf) && last ? Math.min(.1,Math.max(0,time-last)/1000) : 0
            const elapsed = moving ? rawElapsed : 0
            const dt = Math.min(elapsed,element.dataset.driving==='true' ? .15 : .033)
            last=time
            const phase = Number(style.getPropertyValue('--night')) || 0
            const targetPhase = element.dataset.dark==='true' ? 1 : 0
            // Rain clears before the surface. Tyres clear the racing line
            // while water remains on the less travelled parts of the road.
            // Keep weather transitions and rain falling even when paused/counting down.
            const raining = element.dataset.rain==='true'
            weather = Math.max(0,Math.min(1,weather+(raining?1:-1)*realElapsed/9))
            lineWater = raining ? Math.min(1,lineWater+realElapsed/9) : Math.max(0,lineWater-realElapsed/17)
            standingWater = raining ? Math.min(1,standingWater+realElapsed/9) : Math.max(0,standingWater-realElapsed/32)
            const rain = ease(weather)
            residue = Math.max(rain,residue-realElapsed/15)
            if(lens.current) {
              lens.current.style.opacity=String(residue)
              const dripState = residue>0 ? 'running' : 'paused'
              for (const child of lens.current.children) {
                (child as HTMLElement).style.animationPlayState = dripState
              }
            }
            const input = element.dataset.driving==='true' ? controls.read() : undefined
            const arm = reactionArm.current
            if (moving && input && arm) {
              const gasReact = input.gas>.05 && arm.gas<=.05
              const brakeReact = input.brake>.05 && arm.brake<=.05
              const steerReact = Math.abs(input.steer-arm.steer)>.12
              if (gasReact || brakeReact || steerReact) {
                const ms = Math.max(0,Math.round(performance.now()-arm.lightsOut))
                reactionArm.current = null
                reactionsRef.current.push(ms)
                setReactionMs(ms)
                if (reactionTimer.current !== undefined) window.clearTimeout(reactionTimer.current)
                reactionTimer.current = window.setTimeout(()=>{
                  reactionTimer.current = undefined
                  setReactionMs(null)
                },5000)
              }
            }
            const resetToken = Number(element.dataset.reset) || 0
            const telemetry = race.draw(dt,phase,rain,ease(lineWater),ease(standingWater),input,isDnf ? rawElapsed : elapsed,realElapsed,resetToken)
            if (telemetry) instruments.current?.update(telemetry)
            if (speedBlur.current) {
              const kmh = isDnf ? 0 : (telemetry?.speed ?? 0) * 3.6
              const t = Math.max(0, Math.min(1, (kmh - 150) / 195))
              const blurOpacity = t * t * (3 - 2 * t) * 0.85
              speedBlur.current.style.opacity = blurOpacity < 0.005 ? '0' : blurOpacity.toFixed(3)
            }
            if (telemetry?.dnf) {
              setHoveredMarker(null)
              setPinnedMarker(null)
              const stats = race.getStats()
              setSummaryData({
                ...stats,
                outcome:'DNF',
                reactionsMs:[...reactionsRef.current],
                dnfItems:telemetry.dnf,
              })
              setDnf({lap:telemetry.lap,time:telemetry.lapTime,
                damageCost:telemetry.damageCost,items:telemetry.dnf})
            }
            if (telemetry?.markers) {
              for (const m of telemetry.markers) {
                const node = markerNodes.current.get(m.id)
                if (!node) continue
                node.style.transform = `translate3d(${m.x.toFixed(1)}px,${m.y.toFixed(1)}px,0)`
                node.dataset.visible = String(m.visible)
                node.dataset.side = m.x > element.clientWidth * .55 ? 'right' : 'left'
              }
            }
            const weatherActive = raining || weather>0 || lineWater>0 || standingWater>0 || residue>0
            const themeTransitioning = Math.abs(targetPhase-phase)>.001
            frame = moving || telemetry?.animating || weatherActive || themeTransitioning ? requestAnimationFrame(draw) : 0
          }
          const wake = () => {
            if (document.hidden) {
              last = 0
              return
            }
            if (!frame) {
              last=performance.now()
              frame=requestAnimationFrame(draw)
            }
          }
          const resetClock = () => {
            if (document.hidden) {
              last = 0
              if (frame) {
                cancelAnimationFrame(frame)
                frame = 0
              }
            } else {
              last = 0
              wake()
            }
          }
          const onBlur = () => { last = 0 }
          const observer = new MutationObserver(wake)
          observer.observe(element,{attributes:true,attributeFilter:['data-playing','data-dnf','data-dark','data-rain','data-driving','data-reset']})
          // Coalesce resize events with the next frame, including when paused.
          const resize = new ResizeObserver(wake)
          resize.observe(element)
          document.addEventListener('visibilitychange',resetClock)
          window.addEventListener('blur',onBlur)
          document.documentElement.addEventListener('transitionstart',wake)
          document.documentElement.addEventListener('transitionend',wake)
          cleanup=()=>{
            statsGetter.current = null
            cancelAnimationFrame(frame)
            observer.disconnect()
            resize.disconnect()
            document.removeEventListener('visibilitychange',resetClock)
            window.removeEventListener('blur',onBlur)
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
          return true
        }

        if (!await prepare() || disposed) return
        setAvailable(true)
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
  }, [controls])

  return (
    <div ref={banner} className={styles.banner} data-fullscreen={fullscreen} data-manual={driving} role="group"
      onPointerMove={trackMouse} onPointerDown={trackMouse} onPointerUp={trackMouse}
      onPointerLeave={event=>{if (event.pointerType==='mouse') controls.releaseMouse()}}
      onPointerCancel={event=>{if (event.pointerType==='mouse') controls.releaseMouse()}}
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
      <canvas ref={canvas} data-playing={playing} data-dnf={Boolean(dnf)} data-driving={driving} data-reset={resetId} data-dark={dark} data-rain={rain}
        style={{opacity: gridReady && !fallback ? 1 : 0}} aria-hidden/>
      <div ref={speedBlur} className={styles.speedBlur} aria-hidden/>
      {gridReady && !fallback && (counting && countdown>0 || !available && running && !settings && !resetting && countdown===0) &&
      <div className={styles.loading} role="status" aria-live="polite">
        <div className={styles.gantry} aria-label={countdown ? `Resuming, light ${countdown} of 5` : 'Five red lights race start countdown'}>
          {Array.from({length:5},(_,i)=>(
            <span key={i} className={styles.pod}>
              <i className={(countdown || 5)>i ? styles.lit : undefined}/>
              <i className={(countdown || 5)>i ? styles.lit : undefined}/>
            </span>
          ))}
        </div>
      </div>}
      <div ref={lens} className={styles.lens} aria-hidden>
        {Array.from({length:5},(_,i)=>
          <i key={i} style={{left:`${(i*37+7)%94}%`,width:1.5+i%3*.5,height:10+i%4*3,
            animationDuration:`${7+i%4}s`,animationDelay:`-${i*1.9}s`,
            animationPlayState:'paused'}}/>)}
      </div>
      {!fallback && !introDone && (
        <div
          role="status"
          className={`${styles.resetTransition} ${styles.initialLoading}`}
          data-ready={gridReady}
          onAnimationEnd={()=>{if (gridReady) setIntroDone(true)}}>
          Loading...
        </div>
      )}
      {resetting && <div role="status" className={styles.resetTransition}>Loading...</div>}
      {dnf && <>
        <div className={styles.markerLayer} aria-label="Car damage markers">
          {dnf.items.map(item=>(
            <button
              key={item.id}
              type="button"
              ref={el=>{
                if (el) markerNodes.current.set(item.id,el)
                else markerNodes.current.delete(item.id)
              }}
              className={styles.markerPin}
              data-status={item.status}
              data-active={activeMarker===item.id}
              data-visible="false"
              aria-label={`${item.label} — ${formatDamageCost(item.cost)} — ${item.status}`}
              onMouseEnter={()=>setHoveredMarker(item.id)}
              onMouseLeave={()=>setHoveredMarker(prev=>prev===item.id?null:prev)}
              onFocus={()=>setHoveredMarker(item.id)}
              onBlur={()=>setHoveredMarker(prev=>prev===item.id?null:prev)}
              onClick={()=>setPinnedMarker(prev=>prev===item.id?null:item.id)}>
              <svg viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {item.status==='lost'
                  ? <path d="M3 3l6 6M9 3l-6 6"/>
                  : item.status==='broken'
                    ? <><path d="M6 2.2v4.3"/><circle cx="6" cy="9.2" r=".7" fill="currentColor" stroke="none"/></>
                    : <circle cx="6" cy="6" r="2.2" fill="currentColor" stroke="none"/>}
              </svg>
              <span className={styles.markerTip}>
                <span className={styles.markerTipLabel}>{item.label}</span>
                <span className={styles.markerTipCost}>{formatDamageCost(item.cost,true)}</span>
                <span className={styles.markerTipStatus}>{item.status}</span>
              </span>
            </button>
          ))}
        </div>
        <div className={styles.dnf}>
          <div className={styles.result} role="status">
            <div className={styles.resultHead}>
              <strong>DNF</strong>
              <span className={styles.resultMeta}>Lap {dnf.lap} · {clock(dnf.time)}</span>
            </div>
            <div className={styles.resultDamage}>
              <div className={styles.resultDamageRow}>
                <span>Total Damage</span>
                <b>{formatDamageCost(dnf.damageCost)}</b>
              </div>
            </div>
            <div className={styles.resultCounts}>
              {(['lost','broken','damaged'] as const).map(status=>{
                const count = dnf.items.filter(i=>i.status===status).length
                if (!count) return null
                return (
                  <span key={status} className={styles.resultCount} data-status={status}>
                    <i aria-hidden="true"/>{count} {status}
                  </span>
                )
              })}
            </div>
          </div>
          <div className={styles.dnfActions}>
            <button type="button" className={styles.summaryBtn} onClick={openSummary}>Summary</button>
            <button type="button" onClick={()=>{clearReaction();setCountdown(1);setResetting(true)}}>Reset</button>
          </div>
        </div>
      </>}
      {gridReady && !fallback && !dnf && (!running || endedSummary) && summaryData && (
        <button type="button" className={styles.summaryChip} onClick={openSummary}>Summary</button>
      )}
      {gridReady && !fallback && !dnf && <RaceInstruments ref={instruments} reactionMs={!settings && !summaryOpen && !paused ? reactionMs : null}/>}
      {gridReady && !fallback && <DrivingPanel controls={controls} active={driving} playing={playing}
        fullscreen={fullscreen} expand={expand} reset={()=>{clearReaction();setCountdown(1);setResetting(true)}}
        rain={rain} toggleRain={()=>setRain(!rain)}
        hasSummary={Boolean(summaryData)} openSummary={openSummary}
        onSettings={open=>{
          if (open) {
            clearReaction()
            if (!dnf && !endedSummary) captureSummary('Paused')
          }
          setSettings(open)
          setCountdown(!open && !summaryOpen && running ? 1 : 0)
        }} toggle={()=>{
          autoPausedRef.current = false
          clearReaction()
          if (driving) {
            // Snapshot stats before circuit.ts resets on switching Drive off.
            const stats = statsGetter.current?.()
            if (stats && hasRealDriveStats(stats, 'Ended')) {
              setSummaryData({...stats,outcome:'Ended',reactionsMs:[...reactionsRef.current]})
              setEndedSummary(true)
            }
          } else {
            reactionsRef.current = []
            setSummaryData(null)
            setEndedSummary(false)
          }
          setDnf(null)
          setHoveredMarker(null)
          setPinnedMarker(null)
          markerNodes.current.clear()
          setPaused(false)
          setDriving(!driving)
        }}/>}
      <SessionSummary data={summaryOpen ? summaryData : null} onClose={()=>{
        setSummaryOpen(false)
        if (!dnf && !settings && running) setCountdown(1)
      }}/>
      {gridReady && !fallback && !dnf && <button aria-label={running ? 'Pause race animation' : 'Play race animation'}
        onClick={togglePlayback}>
        <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden>
          <path d={running ? 'M5 4h3v12H5zm7 0h3v12h-3z' : 'M6 3v14l11-7z'}/>
        </svg>
      </button>}
    </div>
  )
}
