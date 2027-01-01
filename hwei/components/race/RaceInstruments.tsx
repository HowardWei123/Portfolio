import { useImperativeHandle, useRef, type Ref } from 'react'
import { formatDamageCost } from './raceDamage'
import styles from './RaceBanner.module.css'

export function clock(seconds:number) {
  const ticks = Math.floor(seconds*1000)
  const two = (n:number)=>String(n).padStart(2,'0')
  return Math.floor(ticks/60000)+':'+two(Math.floor(ticks/1000)%60)+'.'+String(ticks%1000).padStart(3,'0')
}

export function sectorClock(seconds:number) {
  if (seconds>=60) return clock(seconds)
  const ticks = Math.floor(seconds*1000)
  return Math.floor(ticks/1000)+'.'+String(ticks%1000).padStart(3,'0')
}

export type SectorState = 'none' | 'active' | 'first' | 'best' | 'slower'
export type SectorTimes = [number|null,number|null,number|null]
export type SectorStates = [SectorState,SectorState,SectorState]

type Telemetry = {
  speed:number, rollingSpeed:number, lap:number, lapTime:number, lastLap:number, bestLap:number|null, damageCost:number, retired?:boolean
  sector:0|1|2, sectorElapsed:number
  sectors:SectorTimes, sectorStates:SectorStates
  lastSectors:SectorTimes, lastSectorStates:SectorStates
}
export type Instruments = { update:(driver:Telemetry)=>void }

export default function RaceInstruments({ref,reactionMs=null}:{ref:Ref<Instruments>,reactionMs?:number|null}) {
  const speed = useRef<HTMLSpanElement>(null)
  const lap = useRef<HTMLSpanElement>(null)
  const time = useRef<HTMLSpanElement>(null)
  const sector1 = useRef<HTMLSpanElement>(null)
  const sector2 = useRef<HTMLSpanElement>(null)
  const sector3 = useRef<HTMLSpanElement>(null)
  const status = useRef<HTMLSpanElement>(null)
  const best = useRef<HTMLSpanElement>(null)
  const last = useRef<HTMLSpanElement>(null)

  // Keep frame-by-frame updates out of the portfolio's React render cycle.
  useImperativeHandle(ref,()=>({
    update(driver) {
      const write = (element:HTMLSpanElement|null,value:string)=>{
        if (element && element.textContent!==value) element.textContent=value
      }
      write(speed.current,(driver.rollingSpeed<-.1?'R ':'')+Math.round(driver.speed*3.6))
      write(time.current,clock(driver.lapTime))
      write(lap.current,'Lap '+driver.lap)
      // Hold completed lap sectors for 5 s across the line so S3 stays readable.
      const showLast = driver.lap > 1 && driver.lastLap > 0 && driver.lapTime < 5
      const refs = [sector1.current,sector2.current,sector3.current]
      for (let i=0;i<3;i++) {
        const el = refs[i]
        if (!el) continue
        const value = showLast ? driver.lastSectors[i] : driver.sectors[i]
        const state:SectorState = showLast ? driver.lastSectorStates[i] : driver.sectorStates[i]
        const label = value!==null ? sectorClock(value)
          : !showLast && i===driver.sector ? sectorClock(driver.sectorElapsed)
          : '--.---'
        write(el,label)
        if (el.dataset.state!==state) el.dataset.state=state
      }
      write(status.current,'Damage '+formatDamageCost(driver.damageCost,true)+(driver.retired?' · Retired':''))
      write(best.current,driver.bestLap !== null && driver.bestLap > 0 ? 'Best '+clock(driver.bestLap) : '')
      // Show the previous lap only for 5 seconds after starting a new lap (never on Lap 1).
      write(last.current,showLast ? 'Last '+clock(driver.lastLap) : '')
    }
  }),[])
  const tier = reactionMs===null ? undefined : reactionMs<250 ? 'fast' : reactionMs<450 ? 'ok' : 'slow'
  return <div className={styles.instruments}>
    <div><span ref={speed}>0</span> km/h</div>
    <div><span className={styles.lap} ref={lap}>Lap 1</span> <span ref={time}>0:00.000</span></div>
    <div className={styles.sectors} aria-label="Sector times">
      <span className={styles.sector}><em>S1</em> <b ref={sector1} data-state="active">0.000</b></span>
      <span className={styles.sector}><em>S2</em> <b ref={sector2} data-state="none">--.---</b></span>
      <span className={styles.sector}><em>S3</em> <b ref={sector3} data-state="none">--.---</b></span>
    </div>
    <span className={styles.status} ref={status} role="status">Damage $0</span>
    {reactionMs!==null && <span className={styles.reactionLine} data-tier={tier} role="status" aria-live="polite">Reaction {reactionMs} ms</span>}
    <span className={styles.bestLapLine} ref={best}/>
    <span ref={last}/>
  </div>
}
