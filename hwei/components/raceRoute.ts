import * as T from 'three'

// Intersection coordinates (x, z) and corner radius, all in metres.
// Tangent arcs keep the entire stretch between two corners exactly straight.
const layout = [
  [0,-143,24], [155,-143,38], [155,-323,46], [320,-323,88],
  [500,-410,185], [694,-360,148], [760,-185,162], [710,5,140],
  [857,200,62], [785,270,48], [44,270,25], [44,155,50], [0,90,68],
]
const vertices = layout.map(([x,z]) => new T.Vector3(x,0,z))
const up = new T.Vector3(0,1,0)
const corners = vertices.map((v,i) => {
  const radius = layout[i][2]
  const incoming = v.clone().sub(vertices[(i+vertices.length-1)%vertices.length]).normalize()
  const outgoing = vertices[(i+1)%vertices.length].clone().sub(v).normalize()
  const sign = Math.sign(incoming.clone().cross(outgoing).y)
  const angle = incoming.angleTo(outgoing)
  const cut = radius * Math.tan(angle/2)
  const start = v.clone().addScaledVector(incoming,-cut)
  const end = v.clone().addScaledVector(outgoing,cut)
  const center = start.clone().addScaledVector(up.clone().cross(incoming),sign*radius)
  return {radius, incoming, outgoing, sign, start, end, center, arc:angle*radius}
})
let total = 0
const sections = corners.map((corner,i) => {
  const previous = corners[(i+corners.length-1)%corners.length]
  const straight = corner.start.clone().sub(previous.end).dot(corner.incoming)
  if (straight < 0) throw new Error('Overlapping corner arcs at ' + i)
  const entry = total+straight
  total = entry+corner.arc
  return {...corner, entry, exit:total, straight}
})
export const length = total
export const wrap = (s:number) => (s/length%1+1)%1
function sample(s:number) {
  const station = (s%length+length)%length
  const section = sections.find(c => station<c.exit) ?? sections[0]
  const offset = station-section.entry
  return {section,offset,angle:section.sign*Math.max(0,offset)/section.radius}
}
export function point(s:number) {
  const {section:c,offset,angle} = sample(s)
  if (offset<=0) return c.start.clone().addScaledVector(c.incoming,offset)
  return c.start.clone().sub(c.center).applyAxisAngle(up,angle).add(c.center)
}
function tangent(s:number) {
  const {section,angle} = sample(s)
  return section.incoming.clone().applyAxisAngle(up,angle)
}
export const right = (s:number) => {
  const t = tangent(s)
  return new T.Vector3(-t.z,0,t.x)
}
export const at = (s:number,x:number,y=0) => point(s).addScaledVector(right(s),x).setY(y)
export const heading = (s:number) => {
  const t = tangent(s)
  return Math.atan2(-t.x,-t.z)
}
const bend = (s:number) => tangent(s-12).cross(tangent(s+12)).y * 1.5
// Filter curvature over distance so camera timing is independent of frame rate.
// The closed splines also keep position and velocity continuous at the lap seam.
const samples = Math.round(length/3)
const curvature = Array.from({length: samples}, (_, i) => bend(i*length/samples))
function smoothBend(index: number, radius: number, values = curvature) {
  let total = 0, weights = 0
  for (let j = -radius; j <= radius; j++) {
    const weight = 1 + Math.cos(Math.PI * j / radius)
    total += weight * values[(index+j+samples)%samples]
    weights += weight
  }
  return total / weights
}
const step = length/samples
const flatOutRadius = 140
const sweepers = sections.filter(c=>c.radius>=flatOutRadius)
const sweepStart = sweepers[0].entry
const sweepEnd = sweepers[sweepers.length-1].exit
function fastSection(s:number) {
  return T.MathUtils.smoothstep(s,sweepStart-145,sweepStart)
    * (1-T.MathUtils.smoothstep(s,sweepEnd,sweepEnd+110))
}

// Connect the outside edges of neighbouring turns with a common tangent.
function buildRacingLine() {
  const n = corners.length
  const links = sections.map((c,i) => {
    const prev = sections[(i+n-1)%n]
    const width = prev.sign === c.sign ? Math.min(5.45,c.straight*.14) : Math.min(4,c.straight*.04)
    const a = at(c.entry-c.straight,prev.sign*width)
    const b = at(c.entry,c.sign*width)
    return {a,dir:b.sub(a).normalize()}
  })
  const nodes = links.map(({a,dir},i)=>{
    const next = links[(i+1)%n]
    const normal = next.dir.clone().cross(up)
    return a.clone().addScaledVector(dir,next.a.clone().sub(a).dot(normal)/dir.dot(normal))
  })

  const apexOffset = 5.86
  let perimeter = 0
  const bends = nodes.map((v,i) => {
    const c = corners[i]
    const change = links[(i+1)%n].dir.clone().sub(links[i].dir)
    const apex = point(sections[i].entry+c.arc/2)
    const depth = apex.sub(v).dot(change.clone().normalize()) + apexOffset
    // The integrated smoothstep has value 3/16 at its midpoint.
    const half = depth/((3/16)*change.length())
    const station = perimeter
    perimeter += v.distanceTo(nodes[(i+1)%n])
    return {v,station,half,change}
  })

  // Blend the incoming and outgoing headings with zero curvature at the ends.
  function onLine(s:number) {
    const u = (s%perimeter+perimeter)%perimeter
    let i = n-1
    while (i>0 && bends[i].station>u) i--
    const p = bends[i].v.clone().addScaledVector(links[(i+1)%n].dir,u-bends[i].station)
    for (const {station,half,change} of bends) {
      const d = Math.abs(u-station)
      const t = .5*(1-Math.min(d,perimeter-d)/half)
      if (t>0) p.addScaledVector(change,half*t*t*t*(2-t))
    }
    return p
  }

  // Neighbouring corners share some of the cut. Fit each apex to the kerb.
  for (let pass=0;pass<6;pass++) {
    bends.forEach((b,i)=>{
      const c = sections[i]
      let deepest = 0
      for(let j=0;j<=40;j++){
        const p = onLine(b.station+c.arc*(j/40-.5))
        deepest = Math.max(deepest,c.radius-p.distanceTo(c.center))
      }
      b.half += (.85*(apexOffset-deepest))/((3/16)*b.change.length())
    })
  }

  // Intersect the line with each track cross-section to keep the drone,
  // braking zones and road lighting on the same distance scale.
  const points = curvature.map((_,i) => {
    const station = i*step
    const {section} = sample(station)
    const base = bends[sections.indexOf(section)].station + station-section.entry-section.arc/2
    const center = point(station)
    const forward = tangent(station)
    let lo = base-100, hi = base+100
    for (let j=0;j<28;j++) {
      const mid = (lo+hi)/2
      if (onLine(mid).sub(center).dot(forward)<0) lo=mid
      else hi=mid
    }
    const p = onLine((lo+hi)/2)
    // Use the straight to change sides. The blend and its first two
    // derivatives vanish at the apexes, preserving the turn through each kerb.
    for(const [j,c] of sections.entries()){
      const prev=sections[(j+n-1)%n]
      if(prev.sign===c.sign) continue
      const start = c.entry-c.straight-prev.arc*.5
      const fraction = (station-start+length)%length / (c.straight+.5*(prev.arc+c.arc))
      if(fraction>1) continue
      const angle = Math.min(c.arc/c.radius,prev.arc/prev.radius)
      const scale = Math.min(3.9,angle*3.6)*T.MathUtils.smoothstep(c.straight,40,95)
      p.addScaledVector(right(c.entry),prev.sign*scale*Math.sin(2*Math.PI*fraction)*Math.sin(Math.PI*fraction)**2)
    }
    return p
  })
  return new T.CatmullRomCurve3(points,true,'catmullrom')
}

function averagePath(points:T.Vector3[],i:number,sigma:number) {
  const sum = new T.Vector3()
  const radius = Math.ceil(3*sigma)
  let total = 0
  for(let j=-radius;j<=radius;j++) {
    const weight = Math.exp(-.5*(j/sigma)**2)
    sum.addScaledVector(points[(i+j+samples)%samples],weight)
    total += weight
  }
  return sum.divideScalar(total)
}

export const racingLine = buildRacingLine()

// Short connectors belong to the same sequence, irrespective of turn direction.
// Only a separate approach straight gives the driver another braking zone.
const approachLength = 100
const travelled = racingLine.getLengths(samples*8)
const metres = (i:number) => travelled[(i+1)*8]-travelled[i*8]
const canBrake = curvature.map((_,i) => {
  const {section,offset} = sample(i*step)
  return section.straight >= approachLength && offset <= -step
})
const speeds = curvature.map((_,i) => {
  const {section,offset} = sample(i*step)
  if (offset < 0 || section.radius >= flatOutRadius) return 65
  const apex = section.arc/2
  // Release grip for acceleration as the steering unwinds after the apex.
  const exit = Math.max(0,offset-apex)
  return Math.sqrt(15*section.radius + 11*exit**2/apex)
})
// Carry the tightest remaining speed limit back to the sequence entry.
// Then take all available acceleration without needing a second brake input.
// Repeat to propagate limits across the lap seam.
for (let pass=0; pass<2; pass++) {
  for (let i=samples-1;i>=0;i--) {
    const next = speeds[(i+1)%samples]
    const limit = canBrake[i] ? Math.sqrt(next**2+2*22*metres(i)) : next
    speeds[i] = Math.min(speeds[i],limit)
  }
  for (let i=0;i<samples;i++) {
    const prev = (i+samples-1)%samples
    speeds[i] = Math.min(speeds[i],Math.sqrt(speeds[prev]**2+2*11*metres(prev)))
  }
}
export function speedAt(s:number) {
  const index = wrap(s)*samples
  const i = Math.floor(index)
  return T.MathUtils.lerp(speeds[i],speeds[(i+1)%samples],index-i)
}

// Advance in metres along the actual racing line, then map back to track station.
export function advance(s:number,metres:number) {
  const index = wrap(s)*(travelled.length-1)
  const i = Math.floor(index)
  const start = T.MathUtils.lerp(travelled[i],travelled[i+1],index-i)
  const lap = travelled[travelled.length-1]
  const goal = ((start+metres)%lap+lap)%lap
  let lo=0, hi=travelled.length-1
  while(hi-lo>1) {
    const mid=(lo+hi)>>1
    if(travelled[mid]<=goal) lo=mid
    else hi=mid
  }
  return length*(lo+(goal-travelled[lo])/(travelled[hi]-travelled[lo]))/(travelled.length-1)
}

const turns = curvature.map((_,i)=>Math.tanh(3.2*smoothBend(i,16)))
export function straightWeight(station:number) {
  const {section,offset} = sample(station)
  if (offset>=0) return 0
  return T.MathUtils.smoothstep(section.straight,approachLength,320) *
    T.MathUtils.smoothstep(section.straight+offset,0,145) *
    T.MathUtils.smoothstep(-offset,25,160)
}
// The drone takes a separate, broader flight path. It starts its turn earlier
// and stays farther from the apex than the tyres, without following every gate.
const flightPoints = racingLine.points.map((_,i) => {
  const station = i*step
  const normal = right(station)
  const offset = averagePath(racingLine.points,i,4).sub(point(station)).dot(normal)
  const sweep = smoothBend(i+4,30,turns)
  const height = 3.05 + .35*straightWeight(station) - .45*fastSection(station)
  return at(station,.76*offset+2.1*sweep,height)
})
export const cameraPath = new T.CatmullRomCurve3(flightPoints,true,'catmullrom')

export function carHeading(station:number) {
  // Use a symmetric chord in driven metres so the wheels stay aligned as
  // the line moves between the inside and outside of the track.
  return racingLine.getPoint(wrap(advance(station,5)))
    .sub(racingLine.getPoint(wrap(advance(station,-5)))).normalize()
}
