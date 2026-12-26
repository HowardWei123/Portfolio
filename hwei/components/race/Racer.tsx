import styles from './RaceBanner.module.css'

function Wheel({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 96)`}>
      <circle r="33" fill="#131927" stroke="#090e19" strokeWidth="3"/>
      <path d="M-30-7A31 31 0 0 1 20-24" stroke="#556073" strokeWidth="2" fill="none"/>
      <circle r="25" stroke="#d0dcf1" strokeWidth="1.6" fill="#090f1d"/>
      <g className={styles.wheel}>
        {Array.from({length: 8}, (_, i) =>
          <path key={i} transform={`rotate(${45*i})`} fill="#495773" d="M-2 0 0-20 6-19 2 0Z"/>
        )}
      </g>
      <circle r="7" fill="#8899ba" stroke="#0c1428" strokeWidth="3"/>
    </g>
  )
}

export default function Racer() {
  return (
    <g transform="translate(243 103) scale(.98)" strokeLinejoin="round">
      <defs>
        <linearGradient id="paint" x2=".15" y2="1">
          <stop stopColor="#2457bb"/><stop offset=".32" stopColor="#082974"/>
          <stop offset=".75" stopColor="#041448"/><stop offset="1" stopColor="#020a23"/>
        </linearGradient>
      </defs>
      <ellipse cx="220" cy="129" rx="194" ry="5" fill="#030925" opacity=".5"/>
      <g stroke="#06112b" strokeWidth="3" fill="url(#paint)">
        {/* Rear wing, diffuser and floor */}
        <path fill="#10172a" d="M49 55h9l13 41 92 18h124l-11 10H92l-51-11 6-10 11-3Z"/>
        <path d="M30 40h51l-9 20-31 4Z"/>
        <path d="M34 45h43" stroke="#75baff"/>
        {/* Air intake, engine cover and nose */}
        <path d="M74 81L91 63Q133 59 164 44L182 36H201L208 68 261 69 274 74Q343 80 399 109l-6 7-81-22-57 2-7 20H104Z"/>
        <path d="M187 40h10l2 12h-24Z" fill="#050d21"/>
        <path d="M205 69q-1-21 15-21t16 21Z" fill="#ebf5ff"/>
        <path d="M219 55h17v8h-15Z" fill="#0f489b"/>
        <path d="M198 53q22-12 55 0l-10 19" fill="none" strokeWidth="6"/>
        <path d="M110 63Q148 58 177 41M196 50q27-10 57 0M270 76q56 6 102 22" fill="none" stroke="#74baff" strokeWidth="2"/>
        {/* Tapered sidepod and front wing */}
        <path d="M103 105q42-5 76-31 13-9 57-4l-9 22q-49 20-109 19Z"/>
        <path d="M135 98q49-30 94-26" fill="none" stroke="#438dff"/>
        <path d="M210 77h22l-6 12Z" fill="#070e22"/>
        <path d="M251 72l10-12h13v6h-13M260 89l15 28h-31Z"/>
        <path d="M350 110l52-4 11 16h-68Z"/>
        <path stroke="#5fb4ff" d="M365 116l38-4"/>
      </g>
      <Wheel x={92}/><Wheel x={329}/>
    </g>
  )
}
