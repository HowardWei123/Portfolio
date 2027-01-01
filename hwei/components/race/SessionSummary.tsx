import { useEffect, useRef } from 'react'
import { formatDamageCost, type DamageItem } from './raceDamage'
import { clock, sectorClock, type SectorTimes } from './RaceInstruments'
import styles from './RaceBanner.module.css'

export type SessionStats = {
  mode: 'Drive' | 'Auto'
  lap: number
  lapTime: number
  laps: number[]
  bestLap: number | null
  bestSectors: SectorTimes
  lapSectors: SectorTimes[]
  currentSectors: SectorTimes
  topSpeedKmh: number
  distanceKm: number
  damageCost: number
  damageItems?: DamageItem[]
  wallHits: number
}

export type SessionSummaryData = SessionStats & {
  outcome: 'Paused' | 'DNF' | 'Ended'
  reactionsMs: number[]
  dnfItems?: DamageItem[]
}

export default function SessionSummary({
  data,
  onClose,
}: {
  data: SessionSummaryData | null
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const el = dialog.current
    if (!el) return
    if (data && !el.open) el.showModal()
    else if (!data && el.open) el.close()
  }, [data])

  const bestReaction = data?.reactionsMs.length
    ? Math.min(...data.reactionsMs)
    : null
  const avgReaction = data?.reactionsMs.length
    ? Math.round(data.reactionsMs.reduce((a, b) => a + b, 0) / data.reactionsMs.length)
    : null
  const hasBestSectors = Boolean(data?.bestSectors.some(s => s !== null))
  const theoreticalBest = data && data.bestSectors[0] !== null && data.bestSectors[1] !== null && data.bestSectors[2] !== null
    ? data.bestSectors[0] + data.bestSectors[1] + data.bestSectors[2]
    : null

  return (
    <dialog
      ref={dialog}
      className={`${styles.options} ${styles.summaryDialog}`}
      aria-label="Session summary"
      onClose={onClose}
    >
      {data && (
        <>
          <div className={styles.summaryHead}>
            <h2>Session Summary</h2>
            <span className={styles.summaryBadge} data-outcome={data.outcome}>
              {data.outcome}
            </span>
          </div>
          <div className={styles.summaryGrid}>
            <div className={styles.summaryStat}>
              <small>Top Speed</small>
              <strong>{Math.round(data.topSpeedKmh)} km/h</strong>
            </div>
            <div className={styles.summaryStat}>
              <small>Distance</small>
              <strong>{data.distanceKm.toFixed(2)} km</strong>
            </div>
            <div className={styles.summaryStat}>
              <small>Damage Cost</small>
              <strong>{formatDamageCost(data.damageCost)}</strong>
            </div>
            <div className={styles.summaryStat}>
              <small>{data.mode === 'Drive' ? 'Wall Hits' : 'Mode'}</small>
              <strong>{data.mode === 'Drive' ? data.wallHits : 'Auto'}</strong>
            </div>
          </div>

          {bestReaction !== null && avgReaction !== null && (
            <div className={styles.summaryReaction}>
              <small>Reaction Time</small>
              <span>
                Best <strong>{bestReaction} ms</strong>
                {data.reactionsMs.length > 1 && <> · Avg {avgReaction} ms ({data.reactionsMs.length})</>}
              </span>
            </div>
          )}

          {hasBestSectors && (
            <div className={styles.summarySection}>
              <div className={styles.summarySectionHead}>
                <h3>Best Sectors</h3>
                {theoreticalBest !== null && (
                  <span className={styles.summaryTheoretical}>Theo {clock(theoreticalBest)}</span>
                )}
              </div>
              <div className={styles.summarySectors}>
                {data.bestSectors.map((sectorTime, i) => (
                  <div key={i} className={styles.summarySector}>
                    <small>S{i + 1}</small>
                    <strong data-best={sectorTime !== null}>
                      {sectorTime !== null ? sectorClock(sectorTime) : '--.---'}
                    </strong>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className={styles.summarySection}>
            <h3>Lap Times</h3>
            {data.laps.length > 0 ? (
              <ul className={styles.lapList}>
                {data.laps.map((time, idx) => {
                  const isBest = data.bestLap !== null && time === data.bestLap
                  const splits = data.lapSectors[idx]
                  return (
                    <li key={idx} data-best={isBest}>
                      <div className={styles.lapRowMain}>
                        <span>Lap {idx + 1}</span>
                        <strong>
                          {isBest && <em>Best</em>}
                          {clock(time)}
                        </strong>
                      </div>
                      {splits && (
                        <div className={styles.lapSectorRow}>
                          {splits.map((st, sIdx) => {
                            const isBestSector = st !== null && data.bestSectors[sIdx] === st
                            return (
                              <span key={sIdx} data-best={isBestSector}>
                                S{sIdx + 1} {st !== null ? sectorClock(st) : '--.---'}
                              </span>
                            )
                          })}
                        </div>
                      )}
                    </li>
                  )
                })}
                <li className={styles.lapCurrent}>
                  <div className={styles.lapRowMain}>
                    <span>Lap {data.lap} (in progress)</span>
                    <strong>{clock(data.lapTime)}</strong>
                  </div>
                  {data.currentSectors.some(s => s !== null) && (
                    <div className={styles.lapSectorRow}>
                      {data.currentSectors.map((st, sIdx) => {
                        const isBestSector = st !== null && data.bestSectors[sIdx] === st
                        return (
                          <span key={sIdx} data-best={isBestSector}>
                            S{sIdx + 1} {st !== null ? sectorClock(st) : '--.---'}
                          </span>
                        )
                      })}
                    </div>
                  )}
                </li>
              </ul>
            ) : (
              <p className={styles.summaryEmpty}>
                No completed laps yet · Lap {data.lap} at {clock(data.lapTime)}
              </p>
            )}
          </div>

          {(() => {
            const reportItems = data.dnfItems ?? data.damageItems ?? []
            if (reportItems.length === 0) return null
            const reportTotal = reportItems.reduce((sum, item) => sum + item.cost, 0)
            return (
              <div className={styles.summarySection}>
                <div className={styles.summarySectionHead}>
                  <h3>Damage Report</h3>
                  <div className={styles.summaryCounts}>
                    {(['lost', 'broken', 'damaged'] as const).map(status => {
                      const count = reportItems.filter(i => i.status === status).length
                      if (!count) return null
                      return (
                        <span key={status} className={styles.summaryCount} data-status={status}>
                          <i aria-hidden="true" />{count} {status}
                        </span>
                      )
                    })}
                  </div>
                </div>
                <ul className={styles.damageList}>
                  {reportItems.map(item => (
                    <li key={item.id} className={styles.damageRow} data-status={item.status}>
                      <span className={styles.damagePart}>
                        <i className={styles.damageDot} aria-hidden="true" />
                        {item.label}
                        {item.internal && <span className={styles.damageInternal}>Internal</span>}
                        {item.critical && <span className={styles.damageCritical}>DNF</span>}
                      </span>
                      <span className={styles.damageRight}>
                        <span className={styles.damageCost}>{formatDamageCost(item.cost)}</span>
                        <span className={styles.damageBadge}>{item.status}</span>
                      </span>
                    </li>
                  ))}
                </ul>
                <div className={styles.damageTotal}>
                  <span>Total Damage Cost</span>
                  <strong>{formatDamageCost(reportTotal || data.damageCost)}</strong>
                </div>
              </div>
            )
          })()}

          <button onClick={() => dialog.current?.close()}>Close</button>
        </>
      )}
    </dialog>
  )
}
