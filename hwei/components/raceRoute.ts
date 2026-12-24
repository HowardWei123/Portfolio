import * as T from 'three'

// Intersection coordinates (x, z) and corner radius, all in metres.
// Tangent arcs keep the entire stretch between two corners exactly straight.
const layout: [number,number,number,('esses'|'kink')?][] = [
  // Tight downtown switchback opening into a faster pair of bends.
  [0,-215,13], [106,-124,24], [151,-323,62], [312,-280,70],
  // Four alternating esses, opening out towards the waterfront.
  [485,-455,78,'esses'], [378,-600,108,'esses'], [485,-755,118,'esses'], [418,-918,120,'esses'],
  // Long waterfront sweep and a flat-out change of direction.
  [570,-1135,149], [790,-1065,148], [854,-870,175], [803,-684,190],
  // A second set of faster esses on the approach to the strip.
  [942,-452,80,'esses'], [845,-302,115,'esses'], [923,-165,135,'esses'], [891,0,160,'esses'],
  // From the last left, stay flat through the kink before the tight right.
  [1150,408,510,'kink'], [1310,980,65], [920,780,122],
  // Return to the original strip and hairpin.
  [1080,330,90], [943,270,78], [-53,270,15], [75,162,46], [0,95,58],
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
const kinkIndex = layout.findIndex(c=>c[3]==='kink')
const runStart = sections[kinkIndex-1].exit
const runEnd = sections[kinkIndex+1].entry
export const wrap = (s:number) => (s/length%1+1)%1
function sample(s:number) {
  const station = (s%length+length)%length
  const section = sections.find(c => station<c.exit) ?? sections[0]
  const offset = station-section.entry
  return {section,offset,angle:section.sign*Math.max(0,offset)/section.radius}
}
// Keep the waterfront bay section flat at y = 0 while adding gentle, smooth
// rolling elevation changes elsewhere (max ~8 m high, < 3% grade).
const shoreStart = 1540, shoreEnd = 2280
export function elevation(s:number) {
  const u = (s%length+length)%length
  const theta = u*2*Math.PI/length
  const coastDist = u<shoreStart ? shoreStart-u : u>shoreEnd ? u-shoreEnd : 0
  const wrapCoast = Math.min(coastDist, u<shoreStart ? u+length-shoreEnd : length-u+shoreStart)
  const coastMask = T.MathUtils.smoothstep(wrapCoast,0,220)
  // Also keep the fixed landmarks (start/finish, hotel, globe, wheel) near level ground.
  const startDist = Math.min(u, length-u)
  const startMask = T.MathUtils.smoothstep(startDist,40,260)
  const hill = 4.2*(.5-.5*Math.cos(3*theta+.4))
    + 2.6*(.5+.5*Math.sin(4*theta-.8))
    + 1.6*(.5-.5*Math.cos(5*theta+1.1))
  return hill*coastMask*startMask
}
export function pitchAt(s:number) {
  return Math.atan2(elevation(s+3)-elevation(s-3),6)
}
export function point(s:number) {
  const {section:c,offset,angle} = sample(s)
  const p = offset<=0
    ? c.start.clone().addScaledVector(c.incoming,offset)
    : c.start.clone().sub(c.center).applyAxisAngle(up,angle).add(c.center)
  return p.setY(elevation(s))
}
function tangent(s:number) {
  const {section,angle} = sample(s)
  return section.incoming.clone().applyAxisAngle(up,angle)
}
export const right = (s:number) => {
  const t = tangent(s)
  return new T.Vector3(-t.z,0,t.x)
}
export const at = (s:number,x:number,y=0) => point(s).addScaledVector(right(s),x).setY(elevation(s)+y)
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

export const roadEdge = 6.5
export const kerbCenter = 7
export const kerbHalfWidth = .39
// Short connectors belong to the same sequence, irrespective of turn direction.
const approachLength = 110

// Detect chains of 3+ same-direction sweeping bends separated by short gaps
// so the car holds one continuous sweeping line instead of weaving between apexes.
const sweeperChain = new Int8Array(samples)
{
  const wrapA = (a:number) => Math.atan2(Math.sin(a),Math.cos(a))
  const roadK = Array.from({length:samples},(_,i) =>
    wrapA(heading((i+3)%samples*step)-heading((i+samples-3)%samples*step))/(6*step))
  let i = 0
  while (i<samples) {
    if (Math.abs(roadK[i])<.002) { i++; continue }
    const sg = Math.sign(roadK[i])
    const start = i
    let gap = 0, arcs = 0, wasIn = false, j = i
    while (j<samples*1.2) {
      const k = roadK[j%samples]
      if (Math.sign(k)===sg && Math.abs(k)>.002 && Math.abs(k)<.011) {
        if (!wasIn) arcs++
        wasIn = true; gap = 0
      } else if (Math.abs(k)<.002 && gap<140/step) {
        wasIn = false; gap++
      } else break
      j++
    }
    const end = j-gap
    if (arcs>=3) {
      // Negative roadK (right turn) puts the inside on the +right(s) side.
      for (let m=start;m<end;m++) sweeperChain[m%samples] = -sg
    }
    i = Math.max(i+1,end)
  }
}

// Solve a smooth minimum-curvature racing line across the entire closed lap at
// once. In the dry, tyres may ride over painted kerbs (up to ±6.15 m) where it
// opens corners and carries speed; in the wet the car stays well clear (±4.2 m).
function buildRacingLine(wet:boolean) {
  const limit = wet ? 4.2 : 6.15
  const x = new Float64Array(samples)
  const centers = Array.from({length:samples},(_,i)=>point(i*step))
  const normals = Array.from({length:samples},(_,i)=>right(i*step))
  const px = new Float64Array(samples)
  const pz = new Float64Array(samples)
  const k = new Float64Array(samples)
  const sc = new Float64Array(samples)
  const sync = () => {
    for (let i=0;i<samples;i++) {
      px[i] = centers[i].x + normals[i].x*x[i]
      pz[i] = centers[i].z + normals[i].z*x[i]
    }
  }
  const relax = (spans:number[],iters:number,lapWeight:number) => {
    for (const span of spans) {
      for (let pass=0;pass<iters;pass++) {
        // Signed Menger curvature through three points across the whole closed
        // lap before updating so left and right corners are treated symmetrically.
        for (let i=0;i<samples;i++) {
          const a = (i+samples-span)%samples
          const b = (i+span)%samples
          const cross = (px[i]-px[a])*(pz[b]-pz[i])-(pz[i]-pz[a])*(px[b]-px[i])
          const ab = (px[b]-px[a])**2 + (pz[b]-pz[a])**2
          const ap = (px[i]-px[a])**2 + (pz[i]-pz[a])**2
          const bp = (px[b]-px[i])**2 + (pz[b]-pz[i])**2
          k[i] = 2*cross/Math.sqrt(ap*bp*ab)
          sc[i] = Math.min(ap,bp)
        }
        for (let i=0;i<samples;i++) {
          const a = (i+samples-span)%samples
          const b = (i+span)%samples
          const corr = 2*k[i]-k[a]-k[b]
          const lap = .5*(x[(i+samples-1)%samples]+x[(i+1)%samples])-x[i]
          const next = x[i] + corr*sc[i]*.035 + lapWeight*lap
          x[i] = T.MathUtils.clamp(next,-limit,limit)
        }
        sync()
      }
    }
  }
  sync()
  // First settle the line smoothly so it avoids unnecessary wall-to-wall swings;
  // then run pure curvature smoothing to eliminate straight-to-arc snaps and
  // maximize minimum corner speed & exit smoothness.
  relax([20,12,8,5,3,2,1],80,.2)
  relax([6,3,2,1],15,0)
  // Keep multi-apex same-direction fast sweepers flowing as one large arc
  // instead of swinging wide and back between each consecutive bend.
  // Smooth the curve's offset directly with a wide Gaussian inside the chain
  // so the car never bounces outward on the short straight connectors.
  const hold = wet ? 3.5 : 4.8
  const target = new Float64Array(x)
  const rad = Math.round(95/step)
  for (let i=0;i<samples;i++) {
    const inside = sweeperChain[i]
    if (!inside) continue
    let sum = 0, wt = 0
    for (let j=-rad;j<=rad;j++) {
      const g = Math.exp(-.5*(j/(rad*.5))**2)
      sum += g*x[(i+j+samples)%samples]
      wt += g
    }
    target[i] = T.MathUtils.clamp(T.MathUtils.lerp(sum/wt,inside*hold,.62),-limit,limit)
  }
  for (let i=0;i<samples;i++) {
    if (!sweeperChain[i]) continue
    let edgeDist = 28
    for (let j=1;j<=28;j++) {
      if (!sweeperChain[(i+j)%samples] || !sweeperChain[(i+samples-j)%samples]) {
        edgeDist = j; break
      }
    }
    const w = T.MathUtils.smoothstep(edgeDist,0,26)
    x[i] = T.MathUtils.lerp(x[i],target[i],.92*w)
  }
  sync()
  const points = Array.from({length:samples},(_,i)=>new T.Vector3(px[i],centers[i].y,pz[i]))
  const line = new T.CatmullRomCurve3(points,true,'catmullrom')
  return {line,outside:limit,apexOffset:limit}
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

const speedSamples = samples*4
const speedStep = length/speedSamples

// Solve multiple grip levels along the blended racing line so braking points
// shift later and throttle pickup comes earlier smoothly as the track dries,
// instead of merely softening a fixed wet braking zone.
function buildProfile(
  moisture:number,
  dryLine:T.CatmullRomCurve3,
  wetLine:T.CatmullRomCurve3,
  outside:number,
  apexOffset:number,
) {
  const sampleLine = (s:number) => {
    const p = dryLine.getPoint(wrap(s))
    return moisture ? p.lerp(wetLine.getPoint(wrap(s)),moisture) : p
  }
  // Approximate driven arc length across the same station grid.
  const lineDivs = speedSamples*2
  const travelled = new Float64Array(lineDivs+1)
  const prevPt = sampleLine(0)
  const currPt = new T.Vector3()
  for (let i=1;i<=lineDivs;i++) {
    currPt.copy(sampleLine(length*i/lineDivs))
    travelled[i] = travelled[i-1]+currPt.distanceTo(prevPt)
    prevPt.copy(currPt)
  }
  const metres = (i:number) => travelled[(i+1)*2]-travelled[i*2]

  // Advance in metres along the actual racing line, then map back to track station.
  function advance(s:number,dist:number) {
    const index = wrap(s)*lineDivs
    const i = Math.floor(index)
    const start = T.MathUtils.lerp(travelled[i],travelled[i+1],index-i)
    const lap = travelled[lineDivs]
    const goal = ((start+dist)%lap+lap)%lap
    let lo=0, hi=lineDivs
    while(hi-lo>1) {
      const mid=(lo+hi)>>1
      if(travelled[mid]<=goal) lo=mid
      else hi=mid
    }
    return length*(lo+(goal-travelled[lo])/(travelled[hi]-travelled[lo]))/lineDivs
  }

  function carHeading(station:number) {
    // Use a symmetric chord in driven metres so the wheels stay aligned as
    // the line moves between the inside and outside of the track.
    return sampleLine(advance(station,5))
      .sub(sampleLine(advance(station,-5))).normalize()
  }

  // Estimate curvature along the tyre path, including turn-in before the road
  // itself bends. The same grip has to cover steering and longitudinal load.
  const topSpeed = T.MathUtils.lerp(325,290,moisture)/3.6
  // Leave a small margin for changes in curvature between samples.
  const usableGrip = .97
  const grip = T.MathUtils.lerp(18.8,12,moisture)*usableGrip
  const downforce = T.MathUtils.lerp(.00355,.0029,moisture)*usableGrip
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

  // Trail brake through turn-in. Peak steering on the driven line can precede
  // the inside kerb, so use it as the handover from braking to acceleration.
  const steeringPeaks = sections.map(c => {
    let peak = Math.ceil(c.entry/speedStep)
    for (let i=peak+1;i*speedStep<c.exit;i++) {
      if (pathCurvature[i]>pathCurvature[peak]) peak=i
    }
    return peak
  })
  const canBrake = new Array<boolean>(speedSamples).fill(false)
  for (const [j,c] of sections.entries()) {
    if (c.straight>=approachLength && j!==kinkIndex) {
      canBrake.fill(true,Math.ceil((c.entry-c.straight)/speedStep),steeringPeaks[j])
    }
  }

  // Balance power and drag at terminal speed so acceleration tails off smoothly.
  const powerPerKg = T.MathUtils.lerp(920,725,moisture)
  const braking = T.MathUtils.lerp(1,.775,moisture)
  const driveCap = T.MathUtils.lerp(13,8.5,moisture)
  const drag = powerPerKg/topSpeed**3
  // Work back from the grip limit to find the last viable braking point.
  // Keep a single braking zone for linked turns, then accelerate as soon as
  // steering frees up grip.
  function solveLap() {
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
        if (v**2-next**2 <= 2*braking*remainingGrip(i,v)*metres(i)) lo=v
        else hi=v
      }
      speeds[i] = lo
    }
    for (let i=0;i<speedSamples;i++) {
      const prev = (i+speedSamples-1)%speedSamples
      const v = speeds[prev]
      // Specific power (W/kg) divided by speed gives acceleration before drag.
      const drive = Math.min(driveCap,powerPerKg/v) - drag*v**2
      // Include steering release over this interval so throttle can start
      // immediately even when all grip was lateral at the preceding sample.
      const available = (remainingGrip(prev,v)+remainingGrip(i,v))/2
      const acceleration = Math.min(drive,available)
      speeds[i] = Math.min(speeds[i],Math.sqrt(v**2+2*acceleration*metres(prev)))
    }
  }
  // Propagate limits across the lap seam before measuring approach speeds.
  solveLap()
  solveLap()

  // Peak speed here is constrained by the curvature of the actual driven line.
  // A large speed drop or limited space to move across the road makes the
  // corner more demanding than its nominal road radius suggests.
  const cornerTypes = sections.map((c,j) => {
    const peak = steeringPeaks[j]
    const start = Math.max(0,Math.floor((c.entry-c.straight)/speedStep))
    let approach = speeds[start]
    let room = 0
    for (let i=start;i<=peak;i++) {
      approach = Math.max(approach,speeds[i])
      const s = i*speedStep
      const offset = sampleLine(s).sub(point(s)).dot(right(s))*c.sign
      room = Math.max(room,offset+apexOffset)
    }
    const usable = Math.min(1,room/(outside+apexOffset))
    const loss = approach-speeds[peak]
    const pace = (speeds[peak]-.1*loss)*(.9+.1*usable)*3.6
    return pace<110 ? 'slow' : pace<220 ? 'medium' : 'fast'
  })

  // Pace every linked pair between its attainable steering-peak speeds.
  // Interpolating speed squared over driven distance gives steady acceleration.
  // Allow stronger initial pickup out of tight turns and gentler gains in esses.
  const pickupScale = T.MathUtils.lerp(1,.5,moisture)
  for (let j=1;j<sections.length;j++) {
    if (sections[j].straight>=approachLength) continue
    const first = steeringPeaks[j-1]
    const last = steeringPeaks[j]
    const distance = travelled[last*2]-travelled[first*2]
    const pickup = pickupScale*{slow:.45,medium:.32,fast:.18}[cornerTypes[j-1]]
    for (let i=first+1;i<last;i++) {
      const u = (travelled[i*2]-travelled[first*2])/distance
      const progress = T.MathUtils.lerp(u,1-(1-u)**4,pickup)
      const target = T.MathUtils.lerp(speeds[first]**2,speeds[last]**2,progress)
      speeds[i] = Math.min(speeds[i],Math.sqrt(target))
    }
  }
  // Recheck the available traction as the new throttle profile opens up.
  solveLap()

  return {speeds,advance,cornerTypes,steeringPeaks,pathCurvature}
}

const dryBuilt = buildRacingLine(false)
const wetBuilt = buildRacingLine(true)
const profileSteps = 4
const profiles = Array.from({length:profileSteps+1},(_,k) => {
  const m = k/profileSteps
  return buildProfile(
    m,
    dryBuilt.line,
    wetBuilt.line,
    T.MathUtils.lerp(dryBuilt.outside,wetBuilt.outside,m),
    T.MathUtils.lerp(dryBuilt.apexOffset,wetBuilt.apexOffset,m),
  )
})
const racingLine = dryBuilt.line
const wetRacingLine = wetBuilt.line
const dry = profiles[0]
const {speeds,cornerTypes,steeringPeaks} = dry

function bracket(rain:number) {
  const x = T.MathUtils.clamp(rain,0,1)*profileSteps
  const lo = Math.min(profileSteps-1,Math.floor(x))
  return {a:profiles[lo],b:profiles[lo+1],t:x-lo}
}

export function positionAt(s:number,rain:number) {
  const p = racingLine.getPoint(wrap(s))
  if (rain) p.lerp(wetRacingLine.getPoint(wrap(s)),rain)
  return p.setY(elevation(s))
}

export function advance(s:number,metres:number,rain=0) {
  if(rain<=0) return dry.advance(s,metres)
  if(rain>=1) return profiles[profileSteps].advance(s,metres)
  const {a,b,t} = bracket(rain)
  const da = a.advance(s,metres)
  // Blend the short distance across the start/finish seam.
  const delta = b.advance(s,metres)-da
  return (da+t*(delta-length*Math.round(delta/length))+length)%length
}

export function carHeading(s:number,rain=0) {
  return positionAt(advance(s,5,rain),rain)
    .sub(positionAt(advance(s,-5,rain),rain)).normalize()
}

export function speedAt(s:number,rain=0) {
  const index = wrap(s)*speedSamples
  const i = Math.floor(index)
  const next = (i+1)%speedSamples
  const {a,b,t} = bracket(rain)
  const v0 = T.MathUtils.lerp(a.speeds[i],b.speeds[i],t)
  const v1 = T.MathUtils.lerp(a.speeds[next],b.speeds[next],t)
  return T.MathUtils.lerp(v0,v1,index-i)
}

// Use the actual line's lateral acceleration for high-load sweeper effects.
export function sweeperLoad(s:number,speed:number,moisture:number) {
  const i = Math.round(wrap(s)*speedSamples)%speedSamples
  const {a,b,t} = bracket(moisture)
  const k = T.MathUtils.lerp(a.pathCurvature[i],b.pathCurvature[i],t)
  return T.MathUtils.smoothstep(speed,55,77)*T.MathUtils.smoothstep(k*speed*speed,12,36)
}

// Kerbs follow the driven apex, not the midpoint of the road arc. On the
// opposite side reserve short runs for braking and tracking out on exit.
export const kerbZones = sections.flatMap((c,j) => {
  let first = Infinity, last = -Infinity
  for(let s=c.entry;s<c.exit;s++) {
    const inside = -c.sign*racingLine.getPoint(wrap(s)).sub(point(s)).dot(right(s))
    if(inside>roadEdge-2.1) {
      first = Math.min(first,s)
      last = s
    }
  }
  const zones = first<=last ? [{side:-c.sign, start:first-6, end:last+6}] : []
  const next = sections[(j+1)%sections.length]
  if(next.straight>25) {
    zones.push({side:c.sign,start:c.exit-4,end:c.exit+Math.min(50,next.straight*.7)})
  }
  const brake = Math.ceil((c.entry-c.straight)/speedStep)
  if(c.straight>=approachLength) {
    for(let i=brake;i<steeringPeaks[j];i++){
      if(speeds[i+1]>=speeds[i]) continue
      const s = i*speedStep
      zones.push({side:c.sign,start:s-6,end:s+32})
      break
    }
  }
  return zones
})

const turns = curvature.map((_,i)=>Math.tanh(3.2*smoothBend(i,16)))
export function straightWeight(station:number) {
  if(station>=runStart && station<=runEnd) {
    return T.MathUtils.smoothstep(station-runStart,0,145) *
      T.MathUtils.smoothstep(runEnd-station,25,160)
  }
  const {section,offset} = sample(station)
  if (offset>=0) return 0
  return T.MathUtils.smoothstep(section.straight,approachLength,320) *
    T.MathUtils.smoothstep(section.straight+offset,0,145) *
    T.MathUtils.smoothstep(-offset,25,160)
}
// The drone takes a separate, broader flight path. It starts its turn earlier
// and stays farther from the apex than the tyres, without following every gate.
const fastTurns = curvature.map((_,i) => {
  const {section,offset} = sample(i*step)
  return section!==sections[kinkIndex] && cornerTypes[sections.indexOf(section)]==='fast' && offset>=-approachLength ? 1 : 0
})
const flightPoints = racingLine.points.map((_,i) => {
  const station = i*step
  const normal = right(station)
  const offset = averagePath(racingLine.points,i,4).sub(point(station)).dot(normal)
  const sweep = smoothBend(i+4,30,turns)
  const height = 3.05 + .35*straightWeight(station) - .45*smoothBend(i,36,fastTurns)
  return at(station,.76*offset+2.1*sweep,height)
})
export const cameraPath = new T.CatmullRomCurve3(flightPoints,true,'catmullrom')
