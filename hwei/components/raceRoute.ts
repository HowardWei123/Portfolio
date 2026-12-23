import * as T from 'three'

// Intersection coordinates (x, z) and corner radius, all in metres.
// Tangent arcs keep the entire stretch between two corners exactly straight.
const layout = [
  // Tight downtown switchback opening into a faster pair of bends.
  [0,-215,16], [106,-124,25], [151,-323,62], [312,-280,70],
  // Sustained waterfront sweep followed by a flat-out change of direction.
  [490,-445,204], [694,-360,160], [760,-185,175], [733,0,190],
  // Double right onto the strip, then a hairpin and two opening turns.
  [868,213,62], [785,270,78], [-53,270,18], [75,162,50], [0,95,58],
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

export const roadEdge = 6.5
export const kerbCenter = 7
// Rear tyre outer edge relative to the centre of the chassis.
const halfWidth = .755 + .36/2
const outside = roadEdge - halfWidth - .045
const apexOffset = kerbCenter - halfWidth - .035

// Connect the outside edges of neighbouring turns with a common tangent.
function buildRacingLine() {
  const n = corners.length
  const links = sections.map((c,i) => {
    const prev = sections[(i+n-1)%n]
    const width = Math.min(outside,c.straight*(prev.sign===c.sign ? .18 : .06))
    const a = at(c.entry-c.straight,prev.sign*width)
    const b = at(c.entry,c.sign*width)
    return {a,dir:b.sub(a).normalize()}
  })
  const nodes = links.map(({a,dir},i)=>{
    const next = links[(i+1)%n]
    const normal = next.dir.clone().cross(up)
    return a.clone().addScaledVector(dir,next.a.clone().sub(a).dot(normal)/dir.dot(normal))
  })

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
// Resolve braking more finely than the camera and road splines.
const speedSamples = samples*4
const travelled = racingLine.getLengths(speedSamples*2)
const speedStep = length/speedSamples
const metres = (i:number) => travelled[(i+1)*2]-travelled[i*2]
const canBrake = Array.from({length:speedSamples},(_,i) => {
  const {section,offset} = sample(i*speedStep)
  return section.straight >= approachLength && offset <= -speedStep
})
// Estimate curvature along the tyre path, including turn-in before the road
// itself bends. The same grip has to cover steering and longitudinal load.
const topSpeed = 325/3.6
// Leave a small margin for changes in curvature between samples.
const usableGrip = .97
const grip = 17*usableGrip
const downforce = .0038*usableGrip
const pathCurvature = Array.from({length:speedSamples},(_,i) => {
  const s = i*speedStep
  return carHeading(advance(s,-2)).angleTo(carHeading(advance(s,2)))/4
})
function remainingGrip(i:number,speed:number) {
  const total = grip + downforce*speed**2
  const lateral = pathCurvature[i]*speed**2
  return Math.sqrt(Math.max(0,total**2-lateral**2))
}
const speeds = pathCurvature.map(k => Math.sqrt(grip/Math.max(k-downforce,grip/topSpeed**2)))

// Work back from the grip limit to find the last viable braking point.
// Keep a single braking zone for linked turns, then accelerate as soon as
// steering frees up grip. Repeat to propagate limits across the lap seam.
for (let pass=0; pass<2; pass++) {
  for (let i=speedSamples-1;i>=0;i--) {
    const next = speeds[(i+1)%speedSamples]
    if (speeds[i]<=next) continue
    if (!canBrake[i]) {
      speeds[i] = next
      continue
    }
    // Solve v² = u² + 2as with braking force limited by cornering load.
    let lo = next, hi = speeds[i]
    for (let j=0;j<14;j++) {
      const v = (lo+hi)/2
      if (v**2-next**2 <= 2*remainingGrip(i,v)*metres(i)) lo=v
      else hi=v
    }
    speeds[i] = lo
  }
  for (let i=0;i<speedSamples;i++) {
    const prev = (i+speedSamples-1)%speedSamples
    const v = speeds[prev]
    // Specific power (W/kg) divided by speed gives acceleration before drag.
    const drive = Math.min(13,920/v) - .0012*v**2
    const acceleration = Math.min(drive,remainingGrip(prev,v))
    speeds[i] = Math.min(speeds[i],Math.sqrt(v**2+2*acceleration*metres(prev)))
  }
}
export function speedAt(s:number) {
  const index = wrap(s)*speedSamples
  const i = Math.floor(index)
  return T.MathUtils.lerp(speeds[i],speeds[(i+1)%speedSamples],index-i)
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
