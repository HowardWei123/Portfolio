import { useEffect, useRef, useState } from 'react'
import { devices, type Source, type Control, type DriveControls } from './driveControls'
import styles from './RaceBanner.module.css'

type MotionSensor = typeof DeviceOrientationEvent & {
  requestPermission?:()=>Promise<'granted'|'denied'>
}

function getMotionSensor():MotionSensor|undefined {
  return window.DeviceOrientationEvent as MotionSensor|undefined
}

const buttons: [Control,string,string][] = [
  ['left','Steer left','←'], ['right','Steer right','→'],
  ['brake','Brake or reverse','↓'], ['gas','Accelerate','↑'],
]

export default function DrivingPanel({controls, active, playing, toggle, onSettings, fullscreen, expand, reset, rain, toggleRain, hasSummary, openSummary}:{
  controls:DriveControls, active:boolean, playing:boolean, toggle:()=>void, onSettings:(open:boolean)=>void
  fullscreen:boolean, expand:()=>void, reset:()=>void, rain:boolean, toggleRain:()=>void
  hasSummary:boolean, openSummary:()=>void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [options,setOptions] = useState(devices)
  const [source,setSource] = useState<Source>(options[0])
  const [sensitivity,setSensitivity] = useState(controls.sensitivity)
  const [deadzone,setDeadzone] = useState(controls.deadzone)
  const [sensorError,setSensorError] = useState('')
  const [tiltPending,setTiltPending] = useState(false)
  const [tiltGranted,setTiltGranted] = useState(false)
  useEffect(()=>{
    const fine = matchMedia('(any-pointer: fine)')
    const refresh = ()=>{
      const available = devices()
      setOptions(available)
      setSource(old=>available.includes(old) ? old : available[0])
      if (!available.includes('Tilt')) setTiltPending(false)
    }
    fine.addEventListener('change',refresh)
    return ()=>{
      fine.removeEventListener('change',refresh)
    }
  },[])
  useEffect(()=>controls.tune(sensitivity,deadzone),[controls,sensitivity,deadzone])
  useEffect(() => {
    controls.configure(source)
    if (active && playing) return controls.listen()
  },[controls,active,playing,source])

  function choose(next:Source) {
    setSensorError('')
    if (next==='Tilt') {
      const sensor = getMotionSensor()
      if (!sensor || !window.isSecureContext) {
        setTiltPending(false)
        setSensorError('Tilt needs a supported phone and a secure connection.')
        return
      }
      // iOS Safari and Chrome (WebKit) reject requestPermission() inside <select> onChange;
      // prompt from a direct button click instead so transient user activation is preserved.
      if (typeof sensor.requestPermission==='function' && !tiltGranted) {
        setTiltPending(true)
        return
      }
    }
    setTiltPending(false)
    setSource(next)
  }

  async function enableTilt() {
    const sensor = getMotionSensor()
    if (!sensor || !window.isSecureContext) {
      setTiltPending(false)
      setSensorError('Tilt needs a supported phone and a secure connection.')
      return
    }
    if (typeof sensor.requestPermission!=='function') {
      setSensorError('')
      setTiltGranted(true)
      setTiltPending(false)
      setSource('Tilt')
      return
    }
    let permission:string
    try {
      permission = await sensor.requestPermission()
    } catch {
      setSensorError('Could not request motion access. Tap the button again, or reload over HTTPS.')
      return
    }
    if (permission!=='granted') {
      setSensorError('Motion access was denied. Reopen this tab or allow motion access in browser settings, then try again.')
      return
    }
    setSensorError('')
    setTiltGranted(true)
    setTiltPending(false)
    setSource('Tilt')
  }

  return <>
    <button className={styles.menu} aria-label="Settings" aria-haspopup="dialog"
      title="Settings" onClick={()=>{
        onSettings(true)
        dialog.current?.showModal()
      }}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <path d="M3 6h18M3 12h18M3 18h18"/>
      </svg>
    </button>
    <dialog className={styles.options} ref={dialog} aria-label="Settings" onClose={()=>{
      setTiltPending(false)
      setSensorError('')
      onSettings(false)
    }}>
      <h2>Settings</h2>
      <div className={styles.choices}>
        <button aria-pressed={active} onClick={toggle}>Drive {active?'✓':''}</button>
        <button aria-pressed={rain} onClick={toggleRain}>Rain {rain?'✓':''}</button>
        <button onClick={()=>{reset();dialog.current?.close()}}>Reset</button>
        {hasSummary && <button onClick={()=>{dialog.current?.close();openSummary()}}>Summary</button>}
        <button onClick={()=>{dialog.current?.close();expand()}}>{fullscreen?'Exit fullscreen':'Fullscreen'}</button>
      </div>
      {active && <>
        <label className={styles.inputChoice}>Driving Input
          <select value={tiltPending ? 'Tilt' : source} onChange={event=>choose(event.target.value as Source)}>
            {options.map(option=><option key={option}>{option}</option>)}
          </select>
        </label>
        {tiltPending && <button type="button" onClick={()=>void enableTilt()}>Allow motion access</button>}
        {sensorError && <p role="status">{sensorError}</p>}
        {source==='Mouse' && <>
          <label className={styles.slider}>Sensitivity · {sensitivity.toFixed(2)}×
            <input type="range" min=".25" max="2" step=".05" value={sensitivity}
              onChange={event=>setSensitivity(event.target.valueAsNumber)}/>
          </label>
          <label className={styles.slider}>Dead Zone · ±{deadzone} px
            <input type="range" min="0" max="40" value={deadzone}
              onChange={event=>setDeadzone(event.target.valueAsNumber)}/>
          </label>
          <p>Move cursor left and right to steer. Hold left click for gas or right click to brake.</p>
          <p>Keep cursor within the game area to maintain control.</p>
        </>}
        {tiltPending && <p>Tap Allow motion access to enable tilt steering.</p>}
        {!tiltPending && source==='Tilt' && <p>Hold steady at lights out to calibrate. Tilt to steer and use the pedals on screen.</p>}
        {source==='Touch' && <p>Hold the arrows to steer, accelerate and brake.</p>}
        {source==='WASD' && <p>Steer with A/D. Use W for gas and S to brake.</p>}
        {source==='Arrows' && <p>Steer with ←/→. Use ↑ for gas and ↓ to brake.</p>}
        <p>Hold the brake after stopping to reverse.</p>
        <p>Press <kbd>Space</kbd> or <kbd>P</kbd> anytime to pause or resume.</p>
      </>}
      <button onClick={()=>dialog.current?.close()}>Close</button>
    </dialog>
    {active && playing && source==='Mouse' &&
      <div className={styles.cursor}
        onContextMenu={event=>{event.preventDefault()}}/>}
    {active && (source==='Touch' || source==='Tilt') && <div className={styles.pedals}>
      {buttons.map(([control,label,icon])=> (source==='Touch' || control==='gas' || control==='brake') &&
        <button key={control} data-control={control} disabled={!playing} aria-label={label} title={label}
          onContextMenu={event=>event.preventDefault()}
          onPointerDown={event=>{
            if (event.button!==0 || event.pointerType==='mouse') return
            event.currentTarget.setPointerCapture(event.pointerId)
            controls.held.set('pointer'+event.pointerId,control)
          }}
          onLostPointerCapture={event=>controls.held.delete('pointer'+event.pointerId)}
          onPointerCancel={event=>controls.held.delete('pointer'+event.pointerId)}>{icon}</button>)}
    </div>}
  </>
}
