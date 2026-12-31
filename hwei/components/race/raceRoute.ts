import * as T from 'three'

// Intersection coordinates (x, z) and corner radius, all in metres.
// Tangent arcs keep the entire stretch between two corners exactly straight.
const layout: [number,number,number,('esses'|'kink')?][] = [
  // Tight downtown switchback opening into a faster, flowing pair of bends.
  [0,-215,13], [106,-124,24], [151,-323,76], [312,-280,72],
  // Four alternating esses, opening progressively faster towards the waterfront.
  [485,-455,84,'esses'], [378,-600,115,'esses'], [485,-755,135,'esses'], [418,-918,145,'esses'],
  // Wide continuous Monza Parabolica-style waterfront sweep (one unbroken 160° right-hand arc).
  [1156,-1972,205], [803,-684,185],
  // A second set of faster esses on the approach to the crossover.
  [942,-452,80,'esses'], [845,-302,115,'esses'], [923,-165,130,'esses'], [891,0,115,'esses'],
  // Suzuka-style figure-8 crossover into the Backstretch Hairpin, sweeping
  // through an L-R-L east chicane into the fast, flat Pouhon double left (23 turns).
  [420,1120,34], [740,1090,62], [850,920,62],
  [1120,1060,72], [1460,810,135], [1160,630,155],
  // Tight, zero-straight mirrored Baku Castle Section (T8-T11) turning RIGHT onto start/finish straight (24 turns).
  [62,630,52], [42,584,70], [12,558,79], [0,516,142],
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
const runStart = kinkIndex>=0 ? sections[kinkIndex-1].exit : -1
const runEnd = kinkIndex>=0 ? sections[kinkIndex+1].entry : -1
export const wrap = (s:number) => (s/length%1+1)%1
function sample(s:number) {
  const station = (s%length+length)%length
  const section = sections.find(c => station<c.exit) ?? sections[0]
  const offset = station-section.entry
  return {section,offset,angle:section.sign*Math.max(0,offset)/section.radius}
}
function sampleXZ(s:number) {
  const {section:c,offset,angle} = sample(s)
  if (offset<=0) return c.start.clone().addScaledVector(c.incoming,offset)
  return c.start.clone().sub(c.center).applyAxisAngle(up,angle).add(c.center)
}
// Locate the exact Suzuka-style figure-8 crossover between the two straight sections.
const overSec = sections[14], underSec = sections[20]
const segDist = (a:T.Vector3,b:T.Vector3,c:T.Vector3,d:T.Vector3) => {
  const r = b.clone().sub(a), q = d.clone().sub(c)
  const den = r.x*q.z-r.z*q.x
  if (Math.abs(den)<1e-6) return null
  const u = ((c.x-a.x)*q.z-(c.z-a.z)*q.x)/den
  const v = ((c.x-a.x)*r.z-(c.z-a.z)*r.x)/den
  if (u<0 || u>1 || v<0 || v>1) return null
  return {u,v,p:a.clone().addScaledVector(r,u)}
}
const crossHit = segDist(
  sampleXZ(overSec.entry-overSec.straight),overSec.start,
  sampleXZ(underSec.entry-underSec.straight),underSec.start,
)
export const crossover = crossHit ? {
  over: overSec.entry-overSec.straight+crossHit.u*overSec.straight,
  under: underSec.entry-underSec.straight+crossHit.v*underSec.straight,
  x: crossHit.p.x,
  z: crossHit.p.z,
  height: 8.2,
} : {over:3330,under:5316,x:722,z:270,height:8.2}
const wrapDist = (a:number,b:number) => {
  const d = Math.abs((a-b)%length)
  return Math.min(d,length-d)
}

// Keep the waterfront bay section and lower crossover straight flat at y = 0,
// transition smoothly onto and off the Suzuka crossover bridge with zero
// dip/crest kinks, and add gentle rolling hills elsewhere.
const shoreStart = 1900, shoreEnd = 2640
export function elevation(s:number) {
  const u = (s%length+length)%length
  const theta = u*2*Math.PI/length
  const coastDist = u<shoreStart ? shoreStart-u : u>shoreEnd ? u-shoreEnd : 0
  const wrapCoast = Math.min(coastDist, u<shoreStart ? u+length-shoreEnd : length-u+shoreStart)
  const coastMask = T.MathUtils.smoothstep(wrapCoast,0,220)
  const startMask = T.MathUtils.smoothstep(Math.min(u,length-u),120,380)
  const underMask = T.MathUtils.smoothstep(wrapDist(u,crossover.under),45,210)
  // Keep Pouhon double-left (T19-T20, s ≈ 5460..5930) completely flat at y = 0.00 m
  // leading seamlessly into the flat lower crossover straight.
  const pouhonMask = (1 - T.MathUtils.smootherstep(u,5240,5430))
    + T.MathUtils.smootherstep(u,5960,6130)
  const flatPouhon = Math.min(1, pouhonMask)
  const hill = (4.0*(.5-.5*Math.cos(3*theta+.4))
    + 2.4*(.5+.5*Math.sin(4*theta-.8))
    + 1.4*(.5-.5*Math.cos(5*theta+1.1)))*coastMask*startMask*underMask*flatPouhon
  const dOver = wrapDist(u,crossover.over)
  // Single C²-smooth transition from surrounding elevation directly to the
  // bridge height so the car glides over with zero trough dip or bounce.
  const overBlend = 1 - T.MathUtils.smootherstep(dOver,0,310)
  return T.MathUtils.lerp(hill,crossover.height,overBlend)
}
// Export exact hairpin arc geometry so roundabout islands and radiating
// city streets align concentrically with the track to zero error.
export const hairpins = [sections[0]].map(sec => ({
  cx: sec.center.x,
  cz: sec.center.z,
  radius: sec.radius,
  sign: sec.sign,
  entry: sec.entry,
  exit: sec.exit,
  incoming: sec.incoming.clone(),
  outgoing: sec.outgoing.clone(),
  y: elevation((sec.entry+sec.exit)/2),
}))
export function pitchAt(s:number) {
  return Math.atan2(elevation(s+6)-elevation(s-6),12)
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

export const laneWidth = 1.8
// City-street segment lane counts across the lap (every lane is identically 1.80 m
// wide, slightly narrower than the 1.87 m F1 car; minimum 4 lanes = 7.2 m >= 3 cars).
const widthSegs:[number,number][] = [
  [0,8],[680,6],[1040,5],[1540,6],[1900,7],[2640,7],
  [3460,8],[4560,6],[5260,5],[6310,7],[6965,4],
]
export function segLanesAt(s:number) {
  const u = (s%length+length)%length
  let lanes = widthSegs[0][1]
  for (const [start,count] of widthSegs) {
    if (u>=start) lanes = count
  }
  return lanes
}
function erf(x:number) {
  const s = x<0 ? -1 : 1
  const a = Math.abs(x)
  const t = 1/(1+.3275911*a)
  const y = 1-(((((1.061405429*t-1.453152027)*t)+1.421413741)*t-.284496736)*t+.254829592)*t*Math.exp(-a*a)
  return s*y
}
const widthInvRoot2Sigma = 1/(55*.55*Math.SQRT2)
export function roadHalfAt(s:number) {
  const u = (s%length+length)%length
  const halfLap = length*.5
  // Analytical Gaussian smoothing across closed-loop lane segments eliminates
  // stair-step ripples in road edges, kerbs, and side marker lines.
  let total = 0
  for (let i=0;i<widthSegs.length;i++) {
    const start = widthSegs[i][0]
    const end = i+1<widthSegs.length ? widthSegs[i+1][0] : length
    const val = widthSegs[i][1]*laneWidth*.5
    let d0 = start-u, d1 = end-u
    if (d0>halfLap) { d0-=length; d1-=length }
    if (d1<-halfLap) { d0+=length; d1+=length }
    if (d0<-halfLap) {
      total += val*.5*(erf(d1*widthInvRoot2Sigma)-erf(-halfLap*widthInvRoot2Sigma))
      total += val*.5*(erf(halfLap*widthInvRoot2Sigma)-erf((d0+length)*widthInvRoot2Sigma))
    } else if (d1>halfLap) {
      total += val*.5*(erf(halfLap*widthInvRoot2Sigma)-erf(d0*widthInvRoot2Sigma))
      total += val*.5*(erf((d1-length)*widthInvRoot2Sigma)-erf(-halfLap*widthInvRoot2Sigma))
    } else {
      total += val*.5*(erf(d1*widthInvRoot2Sigma)-erf(d0*widthInvRoot2Sigma))
    }
  }
  return total
}
export const roadEdge = 6.5
export const kerbOffset = .5
export const kerbHalfWidth = .39
export const kerbCenter = 7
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
// once. Width follows roadHalfAt(s) so walls can funnel smoothly between street
// lane counts. In the dry, tyres may ride deep onto painted kerbs at corner
// apexes and exits while staying strictly clear of all barrier walls.
function buildRacingLine(wet:boolean) {
  const limitL = new Float64Array(samples)
  const limitR = new Float64Array(samples)
  const rawL = new Float64Array(samples).fill(0)
  const rawR = new Float64Array(samples).fill(0)
  const castleStart = sections[20].entry - 15
  sections.forEach((c,j) => {
    const next = sections[(j+1)%sections.length]
    const apexArr = -c.sign > 0 ? rawR : rawL
    const outArr = c.sign > 0 ? rawR : rawL
    for (let i=0;i<samples;i++) {
      const s = i*step
      for (const u of [s-length,s,s+length]) {
        if (!wet || j>=20) {
          if (u>=c.entry-10 && u<=c.exit+10) apexArr[i] = 1
        }
        if (!wet && next.straight>25 && u>=c.exit-6 && u<=c.exit+Math.min(50,next.straight*.7)) outArr[i] = 1
      }
    }
  })
  const radK = Math.round(18/step)
  for (let i=0;i<samples;i++) {
    const s = i*step
    const half = roadHalfAt(s)
    const inCastle = s >= castleStart
    const bareLim = wet ? Math.max(2.6, half-2.15) : half - .68
    // Dry rides right over the painted kerb (+0.78 m onto kerb); wet Castle apexes
    // barely miss the painted kerb (~6 cm inside road edge).
    const kerbLim = wet ? (inCastle ? half - 1.0 : bareLim) : (inCastle ? half - .16 : half - .22)
    let sL = 0, sR = 0, wT = 0
    for (let j=-radK;j<=radK;j++) {
      const w = Math.exp(-.5*(j/(radK*.45))**2)
      sL += w*rawL[(i+j+samples)%samples]
      sR += w*rawR[(i+j+samples)%samples]
      wT += w
    }
    limitL[i] = T.MathUtils.lerp(bareLim, kerbLim, T.MathUtils.smoothstep(sL/wT,.35,.9))
    limitR[i] = T.MathUtils.lerp(bareLim, kerbLim, T.MathUtils.smoothstep(sR/wT,.35,.9))
  }
  const clampLine = (v:number, i:number) => T.MathUtils.clamp(v, -limitL[i], limitR[i])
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
          x[i] = clampLine(next,i)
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
  const hold = wet ? 3.5 : 5.45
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
    target[i] = clampLine(T.MathUtils.lerp(sum/wt,inside*hold,.62),i)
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
  // Keep the Castle section strictly minimum-curvature so the driver shoots
  // straight through the tight 4-lane pinch in one clean turning motion
  // instead of darting left and right between apexes.
  sync()
  const points = Array.from({length:samples},(_,i)=>new T.Vector3(px[i],centers[i].y,pz[i]))
  const line = new T.CatmullRomCurve3(points,true,'catmullrom')
  return {line,outside:6.98,apexOffset:6.98}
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
  const baseTopSpeed = T.MathUtils.lerp(338,322,moisture)/3.6
  const straightTopSpeed = T.MathUtils.lerp(356,332,moisture)/3.6
  // Leave a small margin for changes in curvature between samples.
  const usableGrip = .97
  const grip = T.MathUtils.lerp(22.8,18.8,moisture)*usableGrip
  const downforce = T.MathUtils.lerp(.00425,.00388,moisture)*usableGrip
  const pathCurvature = Array.from({length:speedSamples},(_,i) => {
    const s = i*speedStep
    return carHeading(advance(s,-2)).angleTo(carHeading(advance(s,2)))/4
  })
  const longStraightAt = (s:number) => {
    if (kinkIndex>=0 && s>=runStart && s<=runEnd) {
      return T.MathUtils.smoothstep(s-runStart,40,140)*T.MathUtils.smoothstep(runEnd-s,185,260)
    }
    const {section,offset} = sample(s)
    if (offset>=0 || section.straight<400) return 0
    return T.MathUtils.smoothstep(section.straight+offset,40,140)*T.MathUtils.smoothstep(-offset,185,260)
  }
  const aeroOpen = Array.from({length:speedSamples},(_,i) =>
    moisture<.75 ? longStraightAt(i*speedStep)*(1-T.MathUtils.smoothstep(moisture,.25,.75)) : 0)
  function remainingGrip(i:number,speed:number) {
    const total = grip + downforce*speed**2
    const lateral = pathCurvature[i]*speed**2
    return Math.sqrt(Math.max(0,total**2-lateral**2))
  }
  const speeds = pathCurvature.map((k,i) => {
    const cap = T.MathUtils.lerp(baseTopSpeed,straightTopSpeed,aeroOpen[i])
    return Math.sqrt(grip/Math.max(k-downforce,grip/cap**2))
  })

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
  // Calibrated dry straight-line acceleration (2026 modern trim):
  //   0–100 km/h ≈ 2.63 s | 0–200 km/h ≈ 4.64–4.69 s | 0–300 km/h ≈ 8.21–8.74 s
  const powerPerKg = T.MathUtils.lerp(930,840,moisture)
  // Calibrated so dry straight-line braking from 350 to 0 km/h takes ~4.0 ± 0.2 s.
  const braking = T.MathUtils.lerp(.76,.68,moisture)
  const tractionBase = T.MathUtils.lerp(10.2,10.2*.72,moisture)
  const tractionAero = T.MathUtils.lerp(.005,.005*.72,moisture)
  const tractionMax = T.MathUtils.lerp(16.2,16.2*.72,moisture)
  const rolling = .55
  const baseDrag = (powerPerKg/baseTopSpeed-rolling)/baseTopSpeed**2
  const straightDrag = (powerPerKg/straightTopSpeed-rolling)/straightTopSpeed**2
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
      const drag = T.MathUtils.lerp(baseDrag,straightDrag,aeroOpen[prev])
      const launchCap = Math.min(tractionMax,tractionBase+tractionAero*v*v)
      const drive = Math.min(launchCap,powerPerKg/Math.max(v,10)) - (rolling+drag*v*v)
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
  const pickupScale = T.MathUtils.lerp(1,.78,moisture)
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

// Explicit Straight-Mode (SM) activation zones at the beginning of each long straight.
// Painted SM lines and cantilevered SM boards sit at `start`.
export const straightZones = sections
  .filter(sec => sec.straight >= 400)
  .map(sec => ({
    start: sec.entry - sec.straight + 35,
    end: sec.entry,
    side: sec.sign,
  }))

// Use one zone through the kink so braking there cannot reopen the wings.
export function straightZone(s:number) {
  const u = (s%length+length)%length
  if (kinkIndex>=0 && u>=runStart && u<=runEnd) return runEnd
  const zone = straightZones.find(z => u >= z.start && u <= z.end)
  return zone ? zone.end : null
}

export class ActiveAero {
  private zone:number|null = null
  private initialized = false
  open = false

  update(station:number,braking:boolean,forward:boolean) {
    const next = straightZone(station)
    if (!this.initialized) {
      this.initialized = true
      this.zone = next
      return false
    }
    // Only open straight mode when crossing INTO a straight at its SM line,
    // never instantly mid-straight on a standing start or reset.
    if (next!==null && this.zone===null && forward && !braking) this.open = true
    if (braking || next===null) this.open = false
    this.zone = next
    return this.open
  }
}

// Kerbs always frame every corner apex (starting slightly before turn-in so
// they are unmistakably visible down the straight prior), plus exit track-out
// and braking-zone kerbs on the opposite edge.
export const kerbZones = sections.flatMap((c,j) => {
  let first = c.entry, last = c.exit
  for(let s=c.entry;s<c.exit;s++) {
    const inside = -c.sign*racingLine.getPoint(wrap(s)).sub(point(s)).dot(right(s))
    if(inside>roadHalfAt(s)-2.6) {
      first = Math.min(first,s)
      last = Math.max(last,s)
    }
  }
  const zones = [{side:-c.sign, start:Math.max(0,first-12), end:last+12}]
  const next = sections[(j+1)%sections.length]
  if(next.straight>25) {
    zones.push({side:c.sign,start:c.exit-6,end:c.exit+Math.min(52,next.straight*.7)})
  }
  // Align outside braking kerbs directly with the braking-zone meter boards (150 m → turn-in).
  const brake = Math.ceil((c.entry-c.straight)/speedStep)
  if(c.straight>=approachLength && j!==kinkIndex) {
    let brakeStart = c.entry
    for(let i=brake;i<steeringPeaks[j];i++){
      if(speeds[i+1]>=speeds[i]) continue
      brakeStart = i*speedStep
      break
    }
    const boardLead = Math.min(150,c.straight-20)
    const kerbStart = Math.max(c.entry-c.straight+18,Math.min(brakeStart-10,c.entry-boardLead))
    const kerbEnd = c.entry+4
    if(kerbEnd>kerbStart+8) zones.push({side:c.sign,start:kerbStart,end:kerbEnd})
  }
  return zones
})

const turns = curvature.map((_,i)=>Math.tanh(3.2*smoothBend(i,16)))
export function straightWeight(station:number) {
  if(kinkIndex>=0 && station>=runStart && station<=runEnd) {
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
const cornerMeta:[string,string][] = [
  ['Mirabeau Hairpin','Monaco'],
  ['Fairmont Switchback','Monaco'],
  ['Sainte Devote Sweep','Monaco'],
  ['Maggotts Entry','Silverstone'],
  ['Becketts Bend','Silverstone'],
  ['Chapel Right','Silverstone'],
  ['Waterfront Esses Left','Suzuka'],
  ['Waterfront Esses Right','Suzuka'],
  ['Bayfront Parabolica','Monza'],
  ['Curva Exit','Monza'],
  ['First Degner','Suzuka'],
  ['Second Degner','Suzuka'],
  ['Dunlop Rise','Suzuka'],
  ['Overpass Kink','Suzuka 130R'],
  ['Backstretch Hairpin','Suzuka Hairpin'],
  ['East Chicane Left','Suzuka / Urban'],
  ['East Chicane Right','Suzuka / Urban'],
  ['Viaduct Approach','Suzuka'],
  ['Pouhon Entry','Spa-Francorchamps'],
  ['Pouhon Exit','Spa-Francorchamps'],
  ['Castle Entry','Baku T8 (Mirrored)'],
  ['Castle Pinch Left','Baku T9 (Mirrored)'],
  ['Castle Pinch Right','Baku T10 (Mirrored)'],
  ['Castle Exit','Baku T11 (Mirrored)'],
]
export const trackCorners = sections.map((sec,i) => ({
  number: i+1,
  name: cornerMeta[i]?.[0] ?? `Turn ${i+1}`,
  inspiration: cornerMeta[i]?.[1] ?? 'Original',
  direction: sec.sign<0 ? 'R' as const : 'L' as const,
  radius: sec.radius,
  entry: Math.round(sec.entry*10)/10,
  exit: Math.round(sec.exit*10)/10,
  apexSpeedKmh: Math.round(speedAt((sec.entry+sec.exit)/2,0)*3.6),
}))
// Hard braking zones for roadside meter boards (200 / 150 / 100 / 50 m before turn-in).
export const brakingBoards = sections.flatMap((sec,j) => {
  if (j===kinkIndex || sec.straight<110) return []
  const startIdx = Math.max(0,Math.floor((sec.entry-sec.straight)/speedStep))
  const peakIdx = Math.min(speedSamples-1,steeringPeaks[j])
  let maxSpeed = 0, minSpeed = Infinity
  for (let i=startIdx;i<=peakIdx;i++) {
    maxSpeed = Math.max(maxSpeed,speeds[i])
    minSpeed = Math.min(minSpeed,speeds[i])
  }
  const dropKmh = (maxSpeed-minSpeed)*3.6
  if (dropKmh<80) return []
  const marks = dropKmh>=160 && sec.straight>=260 ? [200,150,100,50] : [150,100,50]
  return marks
    .filter(m=>m<=sec.straight-20)
    .map(metres=>({
      station: (sec.entry-metres+length)%length,
      metres,
      side: sec.sign,
    }))
})
export const cameraPath = new T.CatmullRomCurve3(flightPoints,true,'catmullrom')
