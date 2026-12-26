import * as T from 'three'
import {at,kerbHalfWidth,kerbOffset,kerbZones,length,point,right,roadHalfAt} from './raceRoute'

// Extend the level back of the kerb under the rail, including at panel joins.
const bareMargin = .88
const kerbMargin = 1.55
const bevel = .27

// Precompute smooth closed-loop wall distance profiles following roadHalfAt(s)
// so barriers funnel smoothly between lane counts and never zig-zag around kerbs.
const wallSamples = Math.round(length/2)
const wallStep = length/wallSamples
function buildWallProfile(side:number) {
  const raw = new Float64Array(wallSamples)
  for (let i=0;i<wallSamples;i++) {
    const s = i*wallStep
    let gap = 24
    for (const zone of kerbZones) {
      if (zone.side!==side) continue
      for (const u of [s-length,s,s+length]) {
        gap = Math.min(gap,Math.max(zone.start-u,u-zone.end,0))
      }
    }
    const edge = roadHalfAt(s)
    // Match Baku Castle Section's signature pinch: hug the walls close to the
    // white edge line and painted kerb through the final 4-lane corridor.
    const castlePinch = T.MathUtils.smootherstep(s,6970,7060)
      * (1 - T.MathUtils.smootherstep(s,7215,length))
    const localBare = T.MathUtils.lerp(bareMargin,.42,castlePinch)
    const localKerb = T.MathUtils.lerp(kerbMargin,1.06,castlePinch)
    raw[i] = edge + T.MathUtils.lerp(localKerb,localBare,T.MathUtils.smootherstep(gap,12,36))
  }
  // Wide Gaussian filter removes every abrupt wall kink along straights and corners
  // while pre-expanding the kerb plateau guarantees full clearance over kerbs.
  const sigma = 10
  const rad = Math.ceil(sigma*2.5)
  const out = new Float64Array(wallSamples)
  for (let i=0;i<wallSamples;i++) {
    let sum = 0, w = 0
    for (let j=-rad;j<=rad;j++) {
      const wt = Math.exp(-.5*(j/sigma)**2)
      sum += wt*raw[(i+j+wallSamples)%wallSamples]
      w += wt
    }
    out[i] = sum/w
  }
  return out
}
const wallLeft = buildWallProfile(-1)
const wallRight = buildWallProfile(1)

export function wallDistance(s:number,side:number) {
  const profile = side>0 ? wallRight : wallLeft
  const idx = ((s%length+length)%length)/wallStep
  const i = Math.floor(idx)%wallSamples
  const next = (i+1)%wallSamples
  return T.MathUtils.lerp(profile[i],profile[next],idx-Math.floor(idx))
}

// A ramp up from the asphalt, with a shallow rib across each painted block.
function height(s:number,x:number,edge:number,zone:typeof kerbZones[number]) {
  const endRamp = Math.min(1,(s-zone.start)/3,(zone.end-s)/3)
  const across = Math.min(1,(x-edge)/bevel)
  const ridge = 1-Math.abs((s-zone.start)%2-1)
  return (.095+.032*ridge)*endRamp*across
}

export function makeKerbs(paint:T.Material,blue:T.Material) {
  const vertices:number[] = []
  const faces:number[][] = [[],[]]
  for(const zone of kerbZones) {
    const {start,end,side} = zone
    for(let s=start;s<end;s++) {
      const index = vertices.length/3
      for(const station of [s,Math.min(end,s+1)]) {
        const edge = roadHalfAt(station)
        for(const x of [edge,edge+bevel,edge+kerbOffset+kerbHalfWidth,edge+kerbMargin]) {
          const p = at(station,side*x,height(station,x,edge,zone))
          vertices.push(p.x,p.y,p.z)
        }
      }
      const face = faces[Math.floor((s-start)/2)%2]
      for(let j=index;j<index+3;j++) {
        if(side>0) face.push(j,j+1,j+4,j+1,j+5,j+4)
        else face.push(j,j+4,j+1,j+1,j+4,j+5)
      }
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  geometry.setIndex(faces[0].concat(faces[1]))
  geometry.addGroup(0,faces[0].length,0)
  geometry.addGroup(faces[0].length,faces[1].length,1)
  geometry.computeVertexNormals()
  return new T.Mesh(geometry,[paint,blue])
}

// Project the outer tread back onto the road, accounting for the angle
// between the car and the track and the different paths of the two axles.
export function wheelLift(station:number,contact:T.Vector3) {
  let s = station
  for(let i=0;i<3;i++) {
    const normal = right(s)
    const delta = point(s).sub(contact)
    s += delta.z*normal.x-delta.x*normal.z
  }
  const offset = contact.clone().sub(point(s)).dot(right(s))
  const x = Math.abs(offset)
  const edge = roadHalfAt(s)
  if(x<=edge || x>=edge+kerbMargin) return 0
  const side = Math.sign(offset)
  s = (s+length)%length
  for(const zone of kerbZones) {
    if(zone.side!==side) continue
    const u = s<zone.start ? s+length : s
    if(u>=zone.start && u<=zone.end) return height(u,x,edge,zone)
  }
  return 0
}
