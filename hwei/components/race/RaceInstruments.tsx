import { useImperativeHandle, useRef, type Ref } from 'react'
import styles from './RaceBanner.module.css'

export function clock(seconds:number) {
  const ticks = Math.floor(seconds*100)
  const two = (n:number)=>String(n).padStart(2,'0')
  return Math.floor(ticks/6000)+':'+two(Math.floor(ticks/100)%60)+'.'+two(ticks%100)
}

type Telemetry = {
  speed:number, rollingSpeed:number, lap:number, lapTime:number, lastLap:number, damage:number
}
export type Instruments = { update:(driver:Telemetry)=>void }

export default function RaceInstruments({ref,reactionMs=null}:{ref:Ref<Instruments>,reactionMs?:number|null}) {
  const speed = useRef<HTMLSpanElement>(null)
  const lap = useRef<HTMLSpanElement>(null)
  const time = useRef<HTMLSpanElement>(null)
  const status = useRef<HTMLSpanElement>(null)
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
      const percent = Math.floor(driver.damage*100)
      write(status.current,'Damage '+percent+'%'+(driver.damage>=.5?' · Retired':''))
      write(last.current,driver.lastLap ? 'Last '+clock(driver.lastLap) : '')
    }
  }),[])
  const tier = reactionMs===null ? undefined : reactionMs<250 ? 'fast' : reactionMs<450 ? 'ok' : 'slow'
  return <div className={styles.instruments}>
    <div><span ref={speed}>0</span> km/h</div>
    <div><span className={styles.lap} ref={lap}>Lap 1</span> <span ref={time}>0:00.00</span></div>
    <span className={styles.status} ref={status} role="status">Damage 0%</span>
    {reactionMs!==null && <span className={styles.reactionLine} data-tier={tier} role="status" aria-live="polite">Reaction {reactionMs} ms</span>}
    <span ref={last}/>
  </div>
}
