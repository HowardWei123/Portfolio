import { Barriers, Driver } from './driver'
import type { DriveInput } from './driveControls'
import * as T from 'three'
import { makeCar } from './raceCar'
import { createDamage, type DamageItem } from './raceDamage'

import {length,point,right,at,heading,positionAt,carHeading,speedAt,advance,pitchAt,ActiveAero,crossover,hairpins,roadHalfAt,laneWidth,segLanesAt,brakingBoards,straightZones} from './raceRoute'
import {makeKerbs,wallDistance} from './raceKerbs'
import { createSky } from './raceSky'

import { streetLights } from './streetLights'

import { createDrone } from './raceDrone'
import { raceLighting } from './raceLighting'
import { createWeather } from './raceWeather'

export async function createCircuit(canvas: HTMLCanvasElement, isDisposed: () => boolean, initialPhase:number, onGridReady:()=>void) {
  const sliceBudgetMs = 8
  let sliceStart = performance.now()
  const yieldSlice = () => new Promise<void>(resolve => window.setTimeout(resolve, 0))
  const maybeYield = async () => {
    if (isDisposed()) return true
    if (performance.now() - sliceStart >= sliceBudgetMs) {
      await yieldSlice()
      sliceStart = performance.now()
      return isDisposed()
    }
    return false
  }
  const renderer = new T.WebGLRenderer({canvas,alpha:true,antialias:true})
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(40,1,.1,400)
  const fog = new T.Fog(0xbddefa,65,330)
  scene.fog = fog
  const ambient = new T.HemisphereLight(0xeaf6ff,0xbad0f7,1.85)
  const sun = new T.DirectionalLight(0xfff5db,2.2)
  const sky = createSky(scene)
  const city = streetLights()
  scene.add(ambient,sun)
  const weather = createWeather(scene)
  const lighting = raceLighting(weather.reflectors,weather.tailLight)
  const {car,parts,updateSuspension,resetSuspension,setWeather,setAero} = makeCar(lighting.paint)
  const damage = createDamage(scene,parts)
  scene.add(car)

  const underpasses = [990,3280]
  const nearSpan = (s:number,center:number,pad:number) =>
    Math.min(Math.abs(s-center),length-Math.abs(s-center))<pad
  const isViaduct = (s:number) => nearSpan(s,crossover.over,265) && point(s).y > 1.2
  const nearUnderpass = (s:number,pad=16) =>
    underpasses.some(u=>nearSpan(s,u,pad)) || isViaduct(s) || nearSpan(s,crossover.under,65)
  const grass = new T.MeshBasicMaterial({vertexColors:true})
  const {asphalt} = lighting
  const paint = new T.MeshBasicMaterial({color:0xe9f6ff})
  const blue = new T.MeshBasicMaterial({color:0x205fc0})
  const steel = new T.MeshBasicMaterial({color:0x354560})
  const concrete = new T.MeshPhongMaterial({color:0x778392,shininess:12})
  const plazaMat = new T.MeshPhongMaterial({color:0xaab4c0,shininess:6})
  const plazaCurbMat = new T.MeshBasicMaterial({color:0x84909e})
  const walkwayMat = new T.MeshPhongMaterial({color:0xb2bcc8,shininess:5,side:T.DoubleSide})
  const archColors = [0x2b74d6, 0x1e9b93, 0xd85370]
  const archMats = archColors.map(hex=>new T.MeshPhongMaterial({color:hex,shininess:28}))
  const archSoftColors = [0x6fbfff, 0x5de0cc, 0xff93ad]
  const archSoftMats = archSoftColors.map(hex=>new T.MeshBasicMaterial({color:hex}))
  const islandGrass = new T.MeshBasicMaterial({color:0x3e8855})
  const lamp = new T.MeshBasicMaterial()
  const segments = Math.ceil(length/4)*2
  const stations = Array.from({length:segments+1},(_,i)=>{
    const s = length*i/segments
    return {center:point(s),normal:right(s)}
  })
  // Spatial hash grid for O(1) track-station proximity queries (massive load speedup).
  const gridCell = 32
  const gridKey = (cx:number,cz:number) => ((cx+256)<<10) | ((cz+256)&1023)
  const stationGrid = new Map<number,number[]>()
  for (let i=0;i<stations.length;i++) {
    const c = stations[i].center
    const k = gridKey(Math.floor(c.x/gridCell),Math.floor(c.z/gridCell))
    let bucket = stationGrid.get(k)
    if (!bucket) { bucket = []; stationGrid.set(k,bucket) }
    bucket.push(i)
  }
  const nearStations = (x:number,z:number,radius:number,fn:(i:number)=>boolean|void) => {
    const span = Math.ceil(radius/gridCell)
    const cx0 = Math.floor(x/gridCell), cz0 = Math.floor(z/gridCell)
    for (let dx=-span;dx<=span;dx++) {
      for (let dz=-span;dz<=span;dz++) {
        const bucket = stationGrid.get(gridKey(cx0+dx,cz0+dz))
        if (!bucket) continue
        for (let b=0;b<bucket.length;b++) {
          if (fn(bucket[b])===false) return false
        }
      }
    }
    return true
  }
  // Track surface strips follow road elevation and smooth changing lane widths.
  function strip(a:number,b:number,material:T.Material,y:number,from:number,to:number,flat=false) {
    const vertices:number[] = [], triangles:number[] = []
    const lineOffsets:number[] = []
    const roadUVs:number[] = []
    const trackEdges:number[] = []
    // Subdivide asphalt across width so tight turns have no diagonal line skew.
    const cols = material===asphalt ? 8 : 1
    const row = cols+1
    for (let i=from;i<=to;i++) {
      const {center,normal} = stations[i]
      const s = i*length/segments
      const edge = roadHalfAt(s)
      const line = material===asphalt ? positionAt(s,0).sub(center).dot(normal) : 0
      const baseY = flat ? y : center.y+y
      const minOff = material===asphalt ? -(edge+1.65) : a
      const maxOff = material===asphalt ? edge+1.65 : b
      for (let c=0;c<=cols;c++) {
        const offset = minOff + (maxOff-minOff)*(c/cols)
        vertices.push(center.x+normal.x*offset,baseY,center.z+normal.z*offset)
        if(material===asphalt) {
          lineOffsets.push(offset-line)
          roadUVs.push(s,offset)
          trackEdges.push(edge)
        }
      }
      if (i===from) continue
      const j = (i-from)*row
      for (let c=0;c<cols;c++) {
        const p0 = j-row+c, p1 = p0+1, p2 = j+c, p3 = p2+1
        triangles.push(p0,p1,p2,p2,p1,p3)
      }
    }
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
    if(lineOffsets.length) geometry.setAttribute('lineOffset',new T.Float32BufferAttribute(lineOffsets,1))
    if(roadUVs.length) geometry.setAttribute('roadUV',new T.Float32BufferAttribute(roadUVs,2))
    if(trackEdges.length) geometry.setAttribute('trackEdge',new T.Float32BufferAttribute(trackEdges,1))
    geometry.setIndex(triangles)
    scene.add(new T.Mesh(geometry,material))
  }
  const gridEnd = Math.ceil(660*segments/length/24)*24
  strip(-8.15,8.15,asphalt,0,0,gridEnd)
  // Helper checking whether a world point sits strictly outside all track barrier walls.
  const outsideTrack = (x:number,z:number,pad=0) => nearStations(x,z,26,i=>{
    const st = stations[i]
    const dx = x-st.center.x, dz = z-st.center.z
    const d2 = dx*dx+dz*dz
    if (d2>26**2) return
    const lat = dx*st.normal.x+dz*st.normal.z
    const side = lat>=0 ? 1 : -1
    const s = i*length/segments
    const fwdX = st.normal.z, fwdZ = -st.normal.x
    const along = Math.abs(dx*fwdX+dz*fwdZ)
    if (along<2.8 && Math.abs(lat)<wallDistance(s,side)+pad) return false
  })
  // Gently sloped verge/embankment connecting elevated track sections to ground.
  const groundAt = (offset:number,elev:number) => {
    const d = Math.abs(offset)
    if (d<=8.8) return elev
    if (d>=42) return 0
    return elev*(1-(d-8.8)/(42-8.8))
  }
  const embankment = (sideSign:number,outer:number) => {
    const vertices:number[] = [], triangles:number[] = [], colors:number[] = []
    stations.forEach(({center,normal},i)=>{
      const s = i*length/segments
      const inner = sideSign*(roadHalfAt(s)+1.58)
      vertices.push(center.x+normal.x*inner,center.y-.045,center.z+normal.z*inner)
      vertices.push(center.x+normal.x*outer,-.042,center.z+normal.z*outer)
      colors.push(.72,1.04,.68, .82,1.12,.76)
      if (!i) return
      // Leave open gaps beneath elevated track viaduct underpasses.
      if (nearUnderpass(s,15)) return
      const j = i*2
      if (sideSign>0) triangles.push(j-2,j-1,j,j,j-1,j+1)
      else triangles.push(j-2,j,j-1,j-1,j,j+1)
    })
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
    geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    geometry.setIndex(triangles)
    scene.add(new T.Mesh(geometry,grass))
  }
  embankment(1,42)
  embankment(-1,-42)

  // Reserve the complete shoreline, including the end caps. The water and
  // footprint tests use the same cross sections, not a building's nearest bend.
  const shore = {start:1900,end:2640,inner:15,outer:125}
  const waterLines = stations.flatMap(({center,normal},i)=>{
    const s = i*length/segments
    if (s<shore.start-2 || s>shore.end+2) return []
    return [new T.Line3(center.clone().addScaledVector(normal,-shore.inner),
      center.clone().addScaledVector(normal,-shore.outer))]
  })
  const nearest = new T.Vector3()
  const dry = (pos:T.Vector3,r:number)=>waterLines.every(line=>
    line.closestPointToPoint(pos,true,nearest).distanceToSquared(pos)>(r+4)**2)

  // Batch track furniture by material so an entire lap takes few draw calls.
  const startLineS = 308
  const poleS = startLineS - 8
  // The launch view fades out at 330 m. Include a margin for the drone,
  // long walkways and large buildings, independent of the viewport aspect.
  const origin = point(poleS)
  const nearGrid = (x:number,z:number) => (x-origin.x)**2+(z-origin.z)**2 < 450**2
  type Batches = Map<T.Material,{matrices:T.Matrix4[],colors?:T.Color[]}>
  const localBatches:Batches = new Map()
  const distantBatches:Batches = new Map()
  let gridRendered = false
  const pushInstance = (mat:T.Material,matrix:T.Matrix4,tint?:T.Color) => {
    const e = matrix.elements
    const batches = !gridRendered && nearGrid(e[12],e[14]) ? localBatches : distantBatches
    let batch = batches.get(mat)
    if (!batch) { batch = {matrices:[]}; batches.set(mat,batch) }
    batch.matrices.push(matrix.clone())
    if (tint) {
      if (!batch.colors) batch.colors = []
      batch.colors.push(tint)
    }
  }
  function block(mat:T.Material,s:number,x:number,y:number,w:number,h:number,d:number) {
    const pose = new T.Object3D()
    pose.position.copy(at(s,x,y))
    pose.rotation.y=heading(s)
    pose.scale.set(w,h,d)
    pose.updateMatrix()
    pushInstance(mat,pose.matrix)
  }
  let seed = 1337
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }
  const roundGlass = city.glass.clone()
  roundGlass.onBeforeCompile = city.glass.onBeforeCompile
  const glow = new T.MeshBasicMaterial({color:0xaddfff,transparent:true,depthWrite:false,opacity:0})
  const beam = new T.ConeGeometry(6,10,16,1,true)
  const trees = new T.MeshLambertMaterial({color:0x347e69})
  const palm = new T.MeshLambertMaterial({color:0x2f8a6e})
  const pine = new T.MeshLambertMaterial({color:0x1f5f54})
  const shrub = new T.MeshLambertMaterial({color:0x2d8650})
  const trunk = new T.MeshLambertMaterial({color:0x805344})
  const treeSites:T.Vector3[] = []
  const vergeMat = new T.MeshBasicMaterial({color:0x3e8855,side:T.DoubleSide})
  const vergeVertices:number[] = [], vergeIndices:number[] = []
  const clearPos = (pos:T.Vector3,r:number) => {
    const r2 = r*r
    return nearStations(pos.x,pos.z,r,i=>{
      if (stations[i].center.distanceToSquared(pos) <= r2) return false
    })
  }
  const nearLandmark = (pos:T.Vector3,pad=0) =>
    (Math.abs(pos.x-111)<38+pad && Math.abs(pos.z-687)<38+pad)
    || (Math.abs(pos.x-243)<69+pad && Math.abs(pos.z+222)<24+pad)
    || (Math.abs(pos.x-57)<38+pad && Math.abs(pos.z+235)<16+pad)
  // A stepped waterfront hotel with a shared rooftop terrace.
  for (const x of [205,243,281]) {
    const hotel = new T.Object3D()
    hotel.position.set(x,30,-222)
    hotel.scale.set(25,60,27)
    hotel.updateMatrix()
    pushInstance(city.glass,hotel.matrix)
  }
  const terrace = new T.Mesh(new T.BoxGeometry(126,3,31),paint)
  terrace.position.set(243,61,-222)
  const terraceLight = new T.Mesh(new T.BoxGeometry(126.5,.7,31.5),city.cyan)
  terraceLight.position.set(243,60,-222)
  scene.add(terrace,terraceLight)

  // A luminous globe and latitude bands mark the end of the long straight.
  const globe = new T.Group()
  globe.position.set(111,13,687)
  globe.add(new T.Mesh(new T.SphereGeometry(28,40,24),blue))
  for (let j=-2;j<=6;j++) {
    const y = j*4.3
    const ring = new T.Mesh(new T.TorusGeometry(Math.sqrt(28**2-y*y),.68,5,64),
      j<1 ? city.pink : j<4 ? city.gold : city.cyan)
    ring.rotation.x = Math.PI/2
    ring.position.y = y
    globe.add(ring)
  }
  scene.add(globe)
  // Observation wheel beyond the first downtown turn.
  const spokeShape = new T.BoxGeometry(.18,30,.18)
  const podShape = new T.BoxGeometry(3,2,2)
  const wheel = new T.Group()
  wheel.position.set(57,34,-235)
  const rim = new T.Mesh(new T.TorusGeometry(30,.65,6,72),city.cyan)
  wheel.add(rim)
  for(let i=0;i<24;i++) {
    const a = i*Math.PI/12
    const spoke = new T.Mesh(spokeShape,paint)
    spoke.position.set(-15*Math.sin(a),15*Math.cos(a),0)
    spoke.rotation.z=a
    const pod = new T.Mesh(podShape,city.gold)
    pod.position.copy(spoke.position).multiplyScalar(2)
    wheel.add(spoke,pod)
  }
  for(const side of [-1,1]) {
    const leg = new T.Mesh(new T.BoxGeometry(1.4,39,1.5),steel)
    leg.position.set(side*7,-17,0)
    leg.rotation.z=side*.39
    wheel.add(leg)
  }
  scene.add(wheel)
  // Pedestrian arches are built after terrain/groundHeight are ready so every
  // pier anchors solidly into the real ground and welds directly into the deck.
  const towerSites:{p:T.Vector3,r:number}[] = []
  const cap = new T.MeshPhongMaterial({color:0xb6cce0,shininess:40})
  const base = new T.MeshPhongMaterial({color:0x223c60})
  // Very sheer wire-mesh texture for FIA-style tall catch fences on top of the walls.
  const fenceCanvas = document.createElement('canvas')
  fenceCanvas.width = 64
  fenceCanvas.height = 64
  const fctx = fenceCanvas.getContext('2d')!
  fctx.strokeStyle = 'rgba(205,222,240,0.42)'
  fctx.lineWidth = 1.6
  for (let p=0;p<64;p+=16) {
    fctx.beginPath(); fctx.moveTo(p,0); fctx.lineTo(p,64); fctx.stroke()
    fctx.beginPath(); fctx.moveTo(0,p); fctx.lineTo(64,p); fctx.stroke()
  }
  const fenceTex = new T.CanvasTexture(fenceCanvas)
  fenceTex.wrapS = fenceTex.wrapT = T.RepeatWrapping
  fenceTex.repeat.set(2.2,1.6)
  fenceTex.anisotropy = Math.min(8,renderer.capabilities.getMaxAnisotropy())
  const fenceMeshMat = new T.MeshBasicMaterial({
    map:fenceTex,transparent:true,opacity:.32,depthWrite:false,side:T.DoubleSide
  })
  const streetMat = new T.MeshBasicMaterial({color:0x6b7587,side:T.DoubleSide})
  const streetLine = new T.MeshBasicMaterial({color:0xedf3fa,transparent:true,opacity:.88,side:T.DoubleSide})
  const streetAmber = new T.MeshBasicMaterial({color:0xf2b92e,transparent:true,opacity:.90,side:T.DoubleSide})
  const checkWhiteMat = new T.MeshBasicMaterial({color:0xffffff,side:T.DoubleSide})
  const checkBlackMat = new T.MeshBasicMaterial({color:0x030406,side:T.DoubleSide})
  const streetVertices:number[] = [], streetIndices:number[] = []
  const dashVertices:number[] = [], dashIndices:number[] = []
  const amberVertices:number[] = [], amberIndices:number[] = []
  const addQuad = (
    verts:number[], inds:number[],
    p0:T.Vector3, p1:T.Vector3, p2:T.Vector3, p3:T.Vector3,
  ) => {
    const j = verts.length/3
    verts.push(p0.x,p0.y,p0.z, p1.x,p1.y,p1.z, p2.x,p2.y,p2.z, p3.x,p3.y,p3.z)
    inds.push(j,j+1,j+2, j,j+2,j+3)
  }

  const cityLamp = new T.MeshBasicMaterial()
  const cityGlow = new T.MeshBasicMaterial({
    color:0xffd89c,transparent:true,depthWrite:false,blending:T.AdditiveBlending,opacity:0,
  })
  // Crisp checkered start/finish line near the middle of the start/finish straight,
  // plus a full real-life 20-car staggered F1 starting grid with P1 aligned to the
  // ideal dry racing line and thin white grid box brackets.
  {
    const cols = 18, rows = 4
    const totalW = roadHalfAt(startLineS)*2, cellW = totalW/cols, cellD = .72
    const cwVerts:number[] = [], cwInds:number[] = []
    const cbVerts:number[] = [], cbInds:number[] = []
    const sMin = startLineS - rows*cellD*.5
    const sMax = startLineS + rows*cellD*.5
    // Crisp jet-black edge trim ahead and behind so the checkered pattern pops off gray asphalt.
    for (const bs of [sMin-.16,sMax]) {
      addQuad(
        cbVerts,cbInds,
        at(bs,-totalW*.5,.017),at(bs,totalW*.5,.017),
        at(bs+.16,totalW*.5,.017),at(bs+.16,-totalW*.5,.017),
      )
    }
    for (let r=0;r<rows;r++) {
      const s0 = startLineS + (r-rows*.5)*cellD
      const s1 = s0 + cellD
      for (let c=0;c<cols;c++) {
        const x0 = -totalW*.5 + c*cellW
        const x1 = x0 + cellW
        const isWhite = (r+c)%2===0
        addQuad(
          isWhite ? cwVerts : cbVerts,
          isWhite ? cwInds : cbInds,
          at(s0,x0,.018),at(s0,x1,.018),
          at(s1,x1,.018),at(s1,x0,.018),
        )
      }
    }
    const cwGeo = new T.BufferGeometry()
    cwGeo.setAttribute('position',new T.Float32BufferAttribute(cwVerts,3))
    cwGeo.setIndex(cwInds)
    scene.add(new T.Mesh(cwGeo,checkWhiteMat))
    const cbGeo = new T.BufferGeometry()
    cbGeo.setAttribute('position',new T.Float32BufferAttribute(cbVerts,3))
    cbGeo.setIndex(cbInds)
    scene.add(new T.Mesh(cbGeo,checkBlackMat))
    // Determine the pole side from the ideal dry racing line, then widen the
    // two staggered starting grid rows so they span almost 3/4 of the road.
    const p1Center = point(poleS), p1Normal = right(poleS)
    const rawPole = positionAt(poleS,0).sub(p1Center).dot(p1Normal)
    const poleSign = rawPole >= 0 ? 1 : -1
    const poleHalfRoad = roadHalfAt(poleS)
    const gridSideOffset = poleHalfRoad * .56
    const poleLane = poleSign * gridSideOffset
    const oppLane = -poleLane
    const gHalf = 1.24, gLen = 2.6, gLine = .08
    for (let slot=0;slot<20;slot++) {
      const slotS = poleS - slot*8
      const slotX = slot%2===0 ? poleLane : oppLane
      // Position front stop bar just ahead of the car's front tyres (z = -1.7 m).
      const gFront = slotS + 1.85
      const gBack = gFront - gLen
      // Thin white front stop bar.
      addQuad(
        dashVertices,dashIndices,
        at(gFront,slotX-gHalf,.015),at(gFront,slotX+gHalf,.015),
        at(gFront+gLine,slotX+gHalf,.015),at(gFront+gLine,slotX-gHalf,.015),
      )
      // Thin white left/right side rails.
      for (const sx of [-gHalf,gHalf]) {
        addQuad(
          dashVertices,dashIndices,
          at(gBack,slotX+sx-gLine*.5,.015),at(gBack,slotX+sx+gLine*.5,.015),
          at(gFront+gLine,slotX+sx+gLine*.5,.015),at(gFront+gLine,slotX+sx-gLine*.5,.015),
        )
      }
    }
  }
  const poleLaneOffset = (()=>{
    const p1Center = point(poleS), p1Normal = right(poleS)
    const rawPole = positionAt(poleS,0).sub(p1Center).dot(p1Normal)
    const poleSign = rawPole >= 0 ? 1 : -1
    return poleSign * roadHalfAt(poleS) * .56
  })()
  if (dashIndices.length) {
    const dg = new T.BufferGeometry()
    dg.setAttribute('position',new T.Float32BufferAttribute(dashVertices,3))
    dg.setIndex(dashIndices)
    scene.add(new T.Mesh(dg,streetLine))
  }
  dashVertices.length = dashIndices.length = 0
  const barriers = new Barriers()
  function buildBarrier(i:number,side:number) {
    const barrier = (s:number)=>at(s,side*wallDistance(s,side))
    // Join neighbouring wall sections smoothly with exact pitch along hills
    // so barriers and catch fences never stair-step or kink jaggedly.
    const s=i*length/segments
    const a=barrier(s)
    const b=barrier(Math.min(i+2,segments)*length/segments)
    barriers.add(a,b,side)
    const mid=a.clone().lerp(b,.5)
    const horiz = Math.hypot(b.x-a.x,b.z-a.z)
    const slope = Math.atan2(b.y-a.y,horiz)
    const segLen = a.distanceTo(b)+.02
    const pose = new T.Object3D()
    pose.rotation.order = 'YXZ'
    pose.rotation.y = Math.atan2(b.x-a.x,b.z-a.z)
    pose.rotation.x = -slope
    const panel = (mat:T.Material,y:number,h:number,w:number)=>{
      pose.position.copy(mid).setY(mid.y+y)
      pose.scale.set(w,h,segLen)
      pose.updateMatrix()
      pushInstance(mat,pose.matrix)
    }
    const stripeMat = Math.floor(s/24)%2===0 ? paint : blue
    panel(steel,.91,1.82,.38)
    panel(base,.18,.36,.52)
    panel(stripeMat,.96,1.22,.48)
    panel(mid.z>555 && mid.x>80 ? city.cyan : cap,1.72,.16,.5)
    // Tall see-through FIA-style catch fence perched on top of the barrier.
    panel(fenceMeshMat,3.22,2.85,.03)
    panel(steel,4.64,.07,.08)
    panel(steel,3.25,.05,.05)
    if (i%4===0) {
      pose.rotation.x = 0
      pose.position.copy(a).setY(a.y+3.2)
      pose.scale.set(.09,2.9,.09)
      pose.updateMatrix()
      pushInstance(steel,pose.matrix)
    }
  }
  function buildLamp(i:number,side:number) {
    const s=i*length/segments
    if(i%24===0 && !nearSpan(s,crossover.under,16)) {
      const wall = wallDistance(s,side)
      block(steel,s,side*wall,5,.22,10,.22)
      block(lamp,s,side*(wall-.85),10,2,.65,1.4)
      lighting.add(s,at(s,side*(wall-.85),10),lamp.color)
      const light = new T.Mesh(beam,glow)
      light.position.copy(at(s,side*5.1,5))
      light.rotation.order='YXZ'
      light.rotation.y=heading(s)
      light.rotation.z=-side*.72
      scene.add(light)
    }
  }
  const cube = new T.BoxGeometry()
  async function flushBatches(batches:Batches) {
    for (const [material,{matrices,colors}] of batches) {
      if (await maybeYield()) return false
      const shape = material === roundGlass ? new T.CylinderGeometry(.5,.5,1,24)
        : material === pine ? new T.ConeGeometry(.55,1,8)
        : material === cityGlow ? new T.CircleGeometry(.5,16)
        : material === fenceMeshMat ? new T.PlaneGeometry(1,1)
        : material === trees || material === palm || material === shrub ? new T.IcosahedronGeometry(.55,1) : cube
      const instances = new T.InstancedMesh(shape,material,matrices.length)
      matrices.forEach((matrix,i)=>{
        if (material === fenceMeshMat) {
          const pos = new T.Vector3(), quat = new T.Quaternion(), scl = new T.Vector3()
          matrix.decompose(pos,quat,scl)
          // PlaneGeometry faces Z; rotate 90° around Y so it spans along the barrier tangent.
          quat.multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),Math.PI/2))
          matrix.compose(pos,quat,new T.Vector3(scl.z,scl.y,1))
        }
        instances.setMatrixAt(i,matrix)
        if (colors?.[i]) instances.setColorAt(i,colors[i])
      })
      if (colors?.length) instances.instanceColor!.needsUpdate = true
      if (material === fenceMeshMat) instances.renderOrder = 2
      scene.add(instances)
    }
    batches.clear()
    return true
  }

  const day = new T.Color(0xc7e7ff), dusk = new T.Color(0xffac81), night = new T.Color(0x23345e)
  const darkGrass = new T.Color(0x0d261e)
  const darkRoad = new T.Color(0x263147)
  const darkStreet = new T.Color(0x263147)
  const lit = new T.Color(0xf4ffff)
  const dimCityLit = new T.Color(0x8e7c5d)
  // Start cleanly from a standing start centered in the widened P1 pole box
  // and blend smoothly onto the ideal dry racing line over the launch straight.
  let distance = poleS
  let launchSpeed = 0
  let launching = true
  let gridBlend = 1
  let follow = createDrone(camera,distance)
  let driver:Driver | undefined
  let aero = new ActiveAero()
  let stoppedTime = 0
  let reported = false
  let lastResetToken = 0
  let lap = 1, lapTime = 0, lastLap = 0, progress = poleS
  let lapTimes:number[] = []
  const sectorLength = length/3
  type SectorState = 'none' | 'active' | 'first' | 'best' | 'slower'
  type SectorTriple = [number|null,number|null,number|null]
  type SectorStateTriple = [SectorState,SectorState,SectorState]
  let sector:0|1|2 = 0
  let sectorStartTime = 0
  let currentSectors:SectorTriple = [null,null,null]
  let sectorStates:SectorStateTriple = ['active','none','none']
  let lastLapSectors:SectorTriple = [null,null,null]
  let lastSectorStates:SectorStateTriple = ['none','none','none']
  let bestSectors:SectorTriple = [null,null,null]
  let lapSectors:SectorTriple[] = []
  const recordSector = (index:0|1|2, time:number) => {
    currentSectors[index] = time
    const prevBest = bestSectors[index]
    if (prevBest===null) {
      bestSectors[index] = time
      sectorStates[index] = 'first'
    } else if (time<prevBest) {
      bestSectors[index] = time
      sectorStates[index] = 'best'
    } else {
      sectorStates[index] = 'slower'
    }
    if (index<2) sectorStates[index+1] = 'active'
  }
  const sampleLapPace = () => 1 + (Math.random()-Math.random())*.015
  let targetLapPace = sampleLapPace()
  let lapPace = targetLapPace
  let sectorPhase = Math.random()*Math.PI*2
  let cornerPhase = Math.random()*Math.PI*2
  let topSpeed = 0
  let totalDistance = 0
  let wallHits = 0
  let hitCooldown = 0
  let chaseScale = 1
  let dnfItems:DamageItem[] = []
  let dnfAnim = 0
  const dnfDuration = 1.15
  const dnfStartPos = new T.Vector3()
  const dnfStartLook = new T.Vector3()
  const dnfEndPos = new T.Vector3()
  const dnfEndLook = new T.Vector3()
  let dnfStartFov = 40
  let dnfEndFov = 32
  const camLook = new T.Vector3()
  const projVec = new T.Vector3()
  const carPivot2 = new T.Vector2()
  const camDesired2 = new T.Vector2()
  const tmpWorld = new T.Vector3()

  function planDnfCamera(station:number,target:T.Vector3,yaw:number,items:DamageItem[],viewW:number,viewH:number) {
    const debris = damage.debrisFocus(target,9)
    const fwdX = -Math.sin(yaw), fwdZ = -Math.cos(yaw)
    const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw)
    let frontBias = .2, sideBias = 0
    for (const item of items) {
      const w = item.status==='lost' ? 2 : item.status==='broken' ? 1.4 : 1
      frontBias += -item.anchor[2]*w*.35
      sideBias += item.anchor[0]*w*.4
    }
    const endSign = frontBias>=0 ? 1 : -1
    const car2 = new T.Vector2(target.x,target.z)
    // Close hero framing keeping the full car centered and clear of the viewport edges.
    const aspect = viewW / Math.max(1,viewH)
    const isFullscreen = viewH > 320
    const compactPad = viewW < 460 ? .65 : 0
    dnfEndFov = viewW < 460 ? 37 : aspect>1.15 ? 34 : T.MathUtils.clamp(2*Math.atan(.31*viewH/viewW)*180/Math.PI,36,56)
    const fovRad = T.MathUtils.degToRad(dnfEndFov)
    const minWidthDist = (isFullscreen ? 4.2 : 3.9) / Math.max(.25,Math.tan(fovRad*.5)*aspect)
    const baseDist = T.MathUtils.clamp(Math.max(4.65+compactPad,minWidthDist)+Math.min(.7,debris.spread*.05),4.65,8.4)
    const fwdAngle = Math.atan2(fwdZ,fwdX)
    const fwd2 = new T.Vector2(fwdX,fwdZ)
    const right2 = new T.Vector2(rightX,rightZ)
    const debVec = new T.Vector2(debris.offsetX,debris.offsetZ)
    const debLen = debVec.length()
    const debDir = debLen>.2 ? debVec.clone().divideScalar(debLen) : null
    let best:{score:number,pos:T.Vector2,dist:number,height:number} | undefined
    for (const endOff of [0,Math.PI]) {
      for (const sideSign of [-1,1]) {
        for (const sweep of [.68,.95,1.22]) {
          const angle = fwdAngle + endOff + sideSign*sweep
          const dir = new T.Vector2(Math.cos(angle),Math.sin(angle))
          const room = barriers.roomAt(station,car2,dir,baseDist+.9,.58)
          const wantDist = Math.min(baseDist,Math.max(2.3,room-.08))
          const clipped = barriers.clipCamera(station,car2,car2.clone().addScaledVector(dir,wantDist),.5)
          const actualDist = clipped.point.distanceTo(car2)
          if (actualDist < 2.0) continue
          const endDot = dir.dot(fwd2)*endSign
          const sideDot = dir.dot(right2)
          const damageScore = endDot*1.0 + sideDot*Math.sign(sideBias||0)*.7
          let debrisScore = 0
          if (debDir) {
            const align = debDir.dot(dir)
            debrisScore = (1-Math.abs(align))*.95 + (align<0 ? .35 : -.25)
          }
          const clearanceScore = actualDist/baseDist*2.6
          const height = T.MathUtils.clamp(1.6+(actualDist-4.2)*.26+(1-actualDist/baseDist)*.9,1.6,2.85)
          const score = clearanceScore + damageScore + debrisScore
          if (!best || score>best.score) best = {score,pos:clipped.point,dist:actualDist,height}
        }
      }
    }
    if (best) {
      dnfEndPos.set(best.pos.x,target.y+best.height,best.pos.y)
    } else {
      dnfEndPos.set(target.x+fwdX*3.2,target.y+2.4,target.z+fwdZ*3.2)
    }
    // Center the DNF camera directly on the driver's helmet in the cockpit.
    car.updateMatrixWorld(true)
    tmpWorld.set(0,.64,-.27)
    car.localToWorld(tmpWorld)
    dnfEndLook.copy(tmpWorld)
  }

  function projectMarkers(items:DamageItem[],viewW:number,viewH:number) {
    const raw:{id:string,x:number,y:number,visible:boolean}[] = []
    for (const item of items) {
      tmpWorld.set(item.anchor[0],item.anchor[1],item.anchor[2])
      car.localToWorld(tmpWorld)
      projVec.copy(tmpWorld).project(camera)
      const inFront = projVec.z>=-1 && projVec.z<=1
      const x = (projVec.x*.5+.5)*viewW
      const y = (-projVec.y*.5+.5)*viewH
      const visible = inFront && x>=-16 && x<=viewW+16 && y>=-16 && y<=viewH+16
      raw.push({id:item.id,x,y,visible})
    }
    const minSep = 26
    for (let pass=0;pass<5;pass++) {
      for (let i=0;i<raw.length;i++) {
        if (!raw[i].visible) continue
        for (let j=i+1;j<raw.length;j++) {
          if (!raw[j].visible) continue
          const dx = raw[j].x-raw[i].x, dy = raw[j].y-raw[i].y
          const d = Math.hypot(dx,dy)
          if (d>=minSep) continue
          const angle = d>.01 ? Math.atan2(dy,dx) : (i+j)*.9
          const push = (minSep-d)*.5
          raw[i].x -= Math.cos(angle)*push
          raw[i].y -= Math.sin(angle)*push
          raw[j].x += Math.cos(angle)*push
          raw[j].y += Math.sin(angle)*push
        }
      }
    }
    return raw.map(m=>({
      id:m.id,
      x:T.MathUtils.clamp(m.x,14,Math.max(14,viewW-14)),
      y:T.MathUtils.clamp(m.y,14,Math.max(14,viewH-14)),
      visible:m.visible,
    }))
  }
  car.rotation.order = 'YXZ'
  // Render the launch straight with the actual race camera, car and grid.
  // Keep these panels in station order for collision detection.
  for (const side of [-1,1]) {
    for (let i=0;i<gridEnd;i+=2) buildBarrier(i,side)
    for (let i=0;i<gridEnd;i+=24) buildLamp(i,side)
  }

  // Real-world inspired multi-district city road grid: streets cut across the
  // city at distinct angles per district (never hugging parallel to the track),
  // extending underneath the temporary walls and across the circuit itself.
  type CityRoad = {
    ax:number, az:number, bx:number, bz:number,
    dx:number, dz:number, nx:number, nz:number,
    len:number, halfW:number, isAmber:boolean, isBridge?:boolean,
  }
  const cityRoads:CityRoad[] = []
  const tmpPt = new T.Vector3()
  const onCityRoad = (pos:T.Vector3,pad=0) => {
    for (const rd of cityRoads) {
      const rx = rd.bx-rd.ax, rz = rd.bz-rd.az
      const t = T.MathUtils.clamp(((pos.x-rd.ax)*rx+(pos.z-rd.az)*rz)/(rd.len*rd.len),0,1)
      const px = rd.ax+rx*t, pz = rd.az+rz*t
      const d2 = (pos.x-px)**2+(pos.z-pz)**2
      if (d2<(rd.halfW+pad)**2) return true
    }
    return false
  }
  const pushCityRoad = (
    cx:number, cz:number, angle:number, totalLen:number, halfW:number, isAmber:boolean,
  ) => {
    const dx = Math.cos(angle), dz = Math.sin(angle)
    const nx = -dz, nz = dx
    // Walk the street in chunks and break wherever it would run into the bay or a landmark.
    const chunk = 16
    let segStart:number|null = null
    const flush = (endT:number) => {
      if (segStart===null || endT-segStart<28) { segStart=null; return }
      const ax = cx+dx*segStart, az = cz+dz*segStart
      const bx = cx+dx*endT, bz = cz+dz*endT
      const len = endT-segStart
      cityRoads.push({ax,az,bx,bz,dx,dz,nx,nz,len,halfW,isAmber})
      addQuad(
        streetVertices,streetIndices,
        new T.Vector3(ax-nx*halfW,-.018,az-nz*halfW),
        new T.Vector3(ax+nx*halfW,-.018,az+nz*halfW),
        new T.Vector3(bx+nx*halfW,-.018,bz+nz*halfW),
        new T.Vector3(bx-nx*halfW,-.018,bz-nz*halfW),
      )
      // Faded lane lines on the city street (extend cleanly under the walls).
      if (isAmber) {
        for (const off of [-.17,.17]) {
          addQuad(
            amberVertices,amberIndices,
            new T.Vector3(ax+nx*(off-.055),-.009,az+nz*(off-.055)),
            new T.Vector3(ax+nx*(off+.055),-.009,az+nz*(off+.055)),
            new T.Vector3(bx+nx*(off+.055),-.009,bz+nz*(off+.055)),
            new T.Vector3(bx+nx*(off-.055),-.009,bz+nz*(off-.055)),
          )
        }
      }
      for (let d=4;d<len-4;d+=9) {
        const d1 = Math.min(len-2,d+3.4)
        for (let off=isAmber?laneWidth:laneWidth*.5; off<halfW-.6; off+=laneWidth) {
          for (const sg of [-1,1]) {
            const ox = sg*off
            addQuad(
              dashVertices,dashIndices,
              new T.Vector3(ax+dx*d+nx*(ox-.055),-.009,az+dz*d+nz*(ox-.055)),
              new T.Vector3(ax+dx*d+nx*(ox+.055),-.009,az+dz*d+nz*(ox+.055)),
              new T.Vector3(ax+dx*d1+nx*(ox+.055),-.009,az+dz*d1+nz*(ox+.055)),
              new T.Vector3(ax+dx*d1+nx*(ox-.055),-.009,az+dz*d1+nz*(ox-.055)),
            )
          }
        }
      }
      segStart = null
    }
    for (let t=-totalLen/2;t<=totalLen/2;t+=chunk) {
      tmpPt.set(cx+dx*t,0,cz+dz*t)
      const ok = dry(tmpPt,halfW+6) && !nearLandmark(tmpPt,halfW+2)
      if (ok && segStart===null) segStart = t
      else if (!ok) flush(t-chunk)
    }
    flush(totalLen/2)
  }
  // District 1: Downtown orthogonal N-S / E-W grid (around hairpin & return).
  for (let x=-260;x<=460;x+=118) pushCityRoad(x,-60,Math.PI/2,1020,x%236===0?6.4:4.9,true)
  for (let z=-420;z<=440;z+=108) pushCityRoad(120,z,0,860,z%216===0?6.4:4.9,z%216===0)
  // District 2: Midtown / Esses rotated grid (+26 deg).
  const midA = .45
  for (let u=-320;u<=420;u+=128) {
    pushCityRoad(440+u*Math.sin(midA),-760-u*Math.cos(midA),midA,960,5.6,true)
  }
  for (let v=-360;v<=360;v+=116) {
    pushCityRoad(440+v*Math.cos(midA),-760+v*Math.sin(midA),midA+Math.PI/2,880,4.8,v%232===0)
  }
  // District 3: East Boulevard / Strip angled grid (-19 deg).
  const stripA = -.33
  for (let u=-460;u<=660;u+=140) {
    pushCityRoad(1020+u*Math.sin(stripA),180-u*Math.cos(stripA),stripA,1120,6.6,u%280===0)
  }
  for (let v=-420;v<=460;v+=126) {
    pushCityRoad(1020+v*Math.cos(stripA),180+v*Math.sin(stripA),stripA+Math.PI/2,1380,5.4,true)
  }

  // Build clean real-life road intersections where non-parallel city streets
  // cross beneath the temporary walls. Suppress longitudinal track markings
  // directly inside the asphalt shader (zero flat dark overlay patches!) and
  // project each crossing precisely onto the track centerline.
  const crossingRanges:{s:number,halfLen:number,hasLeft:boolean,hasRight:boolean}[] = []
  const crossings:{px:number,pz:number,halfW:number}[] = []
  for (const rd of cityRoads) {
    if (await maybeYield()) { dispose(); return null }
    for (let i=0;i<segments;i+=4) {
      const sApprox = i*length/segments
      const cApprox = stations[i].center
      if (cApprox.y>1.2 || nearUnderpass(sApprox,22)) continue
      const rx = rd.bx-rd.ax, rz = rd.bz-rd.az
      const t = ((cApprox.x-rd.ax)*rx+(cApprox.z-rd.az)*rz)/(rd.len*rd.len)
      if (t<.04 || t>.96) continue
      const px = rd.ax+rx*t, pz = rd.az+rz*t
      if (Math.hypot(cApprox.x-px,cApprox.z-pz)>4.5) continue
      // Avoid stacking multiple crossings right on top of each other.
      if (crossings.some(cr=>(cr.px-px)**2+(cr.pz-pz)**2<36**2)) break
      // Refine exact crossing station on the track centerline.
      let crossS = sApprox
      for (let k=0;k<4;k++) {
        const pt = point(crossS), rn = right(crossS)
        const fwd = new T.Vector3(rn.z,0,-rn.x)
        crossS = (crossS + (px-pt.x)*fwd.x + (pz-pt.z)*fwd.z + length) % length
      }
      const c = point(crossS)
      if (c.y>1.2 || nearUnderpass(crossS,24) || (crossS>=3460 && crossS<=4560) || (crossS>=134 && crossS<=324) || crossS>=6955 || crossS<=28) continue
      crossings.push({px,pz,halfW:rd.halfW})
      const boxHalf = Math.min(rd.halfW+3.5,10)
      const cEdge = roadHalfAt(crossS)
      const cNorm = right(crossS)
      const sideReach = (dirS:number) => {
        for (const endS of [-1,1]) {
          const sx = px+rd.dx*endS*20, sz = pz+rd.dz*endS*20
          const proj = (sx-c.x)*cNorm.x + (sz-c.z)*cNorm.z
          if (dirS*proj > cEdge+3) return true
        }
        return false
      }
      crossingRanges.push({s:crossS,halfLen:boxHalf,hasLeft:sideReach(-1),hasRight:sideReach(1)})
      const yMark = c.y+.016
      // Zebra crosswalks & stop bars aligned precisely to the refined crossing station.
      for (const sSide of [-1,1]) {
        const sc = (crossS + sSide*(boxHalf-1.2) + length) % length
        for (let x=-(cEdge-.7);x<=cEdge-.7;x+=1.0) {
          addQuad(
            dashVertices,dashIndices,
            at(sc-.75,x-.22,.016),at(sc-.75,x+.22,.016),
            at(sc+.75,x+.22,.016),at(sc+.75,x-.22,.016),
          )
        }
        const sb = (crossS + sSide*(boxHalf+1.1) + length) % length
        addQuad(
          dashVertices,dashIndices,
          at(sb-.22,-(cEdge-.35),.016),at(sb-.22,cEdge-.35,.016),
          at(sb+.22,cEdge-.35,.016),at(sb+.22,-(cEdge-.35),.016),
        )
      }
      // Cross-street crosswalks & phase-locked continuation markings strictly outside track walls.
      const dCross = (px-rd.ax)*rd.dx + (pz-rd.az)*rd.dz
      const outsideQ = (x0:number,z0:number,x1:number,z1:number) =>
        outsideTrack(x0,z0,.35) && outsideTrack(x1,z1,.35) && outsideTrack((x0+x1)*.5,(z0+z1)*.5,.35)
      for (const endS of [-1,1]) {
        const bStart = cEdge + 2.2
        const bEnd = 28
        const ax = px+rd.dx*endS*bStart, az = pz+rd.dz*endS*bStart
        const bx = px+rd.dx*endS*bEnd, bz = pz+rd.dz*endS*bEnd
        // Zebra stripes strictly outside each barrier wall.
        for (let x=-rd.halfW+.7;x<=rd.halfW-.7;x+=1.05) {
          const cxw = px+rd.dx*endS*(cEdge+3.4)+rd.nx*x, czw = pz+rd.dz*endS*(cEdge+3.4)+rd.nz*x
          if (!outsideTrack(cxw,czw,.6)) continue
          addQuad(
            dashVertices,dashIndices,
            new T.Vector3(cxw-rd.dx*.75-rd.nx*.22,yMark,czw-rd.dz*.75-rd.nz*.22),
            new T.Vector3(cxw-rd.dx*.75+rd.nx*.22,yMark,czw-rd.dz*.75+rd.nz*.22),
            new T.Vector3(cxw+rd.dx*.75+rd.nx*.22,yMark,czw+rd.dz*.75+rd.nz*.22),
            new T.Vector3(cxw+rd.dx*.75-rd.nx*.22,yMark,czw+rd.dz*.75-rd.nz*.22),
          )
        }
        // Stop bar outside each crosswalk.
        const sxw = px+rd.dx*endS*(cEdge+5.2), szw = pz+rd.dz*endS*(cEdge+5.2)
        if (outsideQ(sxw-rd.nx*(rd.halfW-.35),szw-rd.nz*(rd.halfW-.35),sxw+rd.nx*(rd.halfW-.35),szw+rd.nz*(rd.halfW-.35))) {
          addQuad(
            dashVertices,dashIndices,
            new T.Vector3(sxw-rd.dx*.2-rd.nx*(rd.halfW-.35),yMark,szw-rd.dz*.2-rd.nz*(rd.halfW-.35)),
            new T.Vector3(sxw-rd.dx*.2+rd.nx*(rd.halfW-.35),yMark,szw-rd.dz*.2+rd.nz*(rd.halfW-.35)),
            new T.Vector3(sxw+rd.dx*.2+rd.nx*(rd.halfW-.35),yMark,szw+rd.dz*.2+rd.nz*(rd.halfW-.35)),
            new T.Vector3(sxw+rd.dx*.2-rd.nx*(rd.halfW-.35),yMark,szw+rd.dz*.2-rd.nz*(rd.halfW-.35)),
          )
        }
        // Cross-street center & edge lines continuing out into the city (outside track walls only).
        if (rd.isAmber) {
          for (const off of [-.17,.17]) {
            const x0 = ax+rd.dx*endS*3.8+rd.nx*off, z0 = az+rd.dz*endS*3.8+rd.nz*off
            const x1 = bx+rd.nx*off, z1 = bz+rd.nz*off
            if (!outsideQ(x0,z0,x1,z1)) continue
            addQuad(
              amberVertices,amberIndices,
              new T.Vector3(x0-rd.nx*.055,yMark,z0-rd.nz*.055),
              new T.Vector3(x0+rd.nx*.055,yMark,z0+rd.nz*.055),
              new T.Vector3(x1+rd.nx*.055,yMark,z1+rd.nz*.055),
              new T.Vector3(x1-rd.nx*.055,yMark,z1-rd.nz*.055),
            )
          }
        }
        // Phase-locked dashed lane lines matching uniform 1.80 m lane spacing.
        const segA = Math.min(dCross+endS*(cEdge+5.6), dCross+endS*bEnd)
        const segB = Math.max(dCross+endS*(cEdge+5.6), dCross+endS*bEnd)
        const firstDash = 4 + Math.ceil((segA-4)/9)*9
        for (let d=firstDash; d<=segB; d+=9) {
          const d1 = Math.min(segB,d+3.4)
          if (d1-d<.4) continue
          for (let off=rd.isAmber?laneWidth:laneWidth*.5; off<rd.halfW-.6; off+=laneWidth) {
            for (const sg of [-1,1]) {
              const ox = sg*off
              const x0 = rd.ax+rd.dx*d+rd.nx*ox, z0 = rd.az+rd.dz*d+rd.nz*ox
              const x1 = rd.ax+rd.dx*d1+rd.nx*ox, z1 = rd.az+rd.dz*d1+rd.nz*ox
              if (!outsideQ(x0,z0,x1,z1)) continue
              addQuad(
                dashVertices,dashIndices,
                new T.Vector3(x0-rd.nx*.055,yMark,z0-rd.nz*.055),
                new T.Vector3(x0+rd.nx*.055,yMark,z0+rd.nz*.055),
                new T.Vector3(x1+rd.nx*.055,yMark,z1+rd.nz*.055),
                new T.Vector3(x1-rd.nx*.055,yMark,z1-rd.nz*.055),
              )
            }
          }
        }
        for (const sideS of [-1,1]) {
          const eo = sideS*(rd.halfW-.35)
          const x0 = ax+rd.nx*eo, z0 = az+rd.nz*eo
          const x1 = bx+rd.nx*eo, z1 = bz+rd.nz*eo
          if (!outsideQ(x0,z0,x1,z1)) continue
          addQuad(
            dashVertices,dashIndices,
            new T.Vector3(x0-rd.nx*.065,yMark,z0-rd.nz*.065),
            new T.Vector3(x0+rd.nx*.065,yMark,z0+rd.nz*.065),
            new T.Vector3(x1+rd.nx*.065,yMark,z1+rd.nz*.065),
            new T.Vector3(x1-rd.nx*.065,yMark,z1-rd.nz*.065),
          )
        }
      }
      // Faint dotted guide lines inside the intersection box locked to 1.80 m lane spacing.
      const iStart = crossS - boxHalf + 1.8
      const iEnd = crossS + boxHalf - 1.8
      const firstTrackDash = Math.ceil(iStart/9)*9
      for (let sd=firstTrackDash; sd<=iEnd; sd+=9) {
        const s1 = Math.min(iEnd, sd+3.0)
        if (s1-sd<.5) continue
        for (let lx=laneWidth; lx<cEdge-.5; lx+=laneWidth) {
          for (const sg of [-1,1]) {
            const ox = sg*lx
            addQuad(
              dashVertices,dashIndices,
              at(sd,ox-.05,.016),at(sd,ox+.05,.016),
              at(s1,ox+.05,.016),at(s1,ox-.05,.016),
            )
          }
        }
      }
      break
    }
  }
  lighting.setCrossings(crossingRanges)

  // Build 3 road UNDERPASSES where the elevated track crosses above a real city street.
  for (const s of underpasses) {
    const c = point(s), n = right(s)
    const f = new T.Vector3(n.z,0,-n.x)
    const deckW = 16.4, deckLen = 30
    // City street passing cleanly underneath the track viaduct.
    pushCityRoad(c.x,c.z,Math.atan2(n.z,n.x),240,6.2,true)
    // Concrete viaduct deck slab & coping girders pitched cleanly underneath the asphalt.
    const deckPitch = pitchAt(s)
    const deck = new T.Mesh(new T.BoxGeometry(deckW,.95,deckLen),concrete)
    deck.position.set(c.x,c.y-.62,c.z)
    deck.rotation.order = 'YXZ'
    deck.rotation.y = heading(s)
    deck.rotation.x = deckPitch
    scene.add(deck)
    for (const sideX of [-8.3,8.3]) {
      const beamG = new T.Mesh(new T.BoxGeometry(.45,1.25,deckLen+2),concrete)
      beamG.position.set(c.x+n.x*sideX,c.y-.2,c.z+n.z*sideX)
      beamG.rotation.order = 'YXZ'
      beamG.rotation.y = heading(s)
      beamG.rotation.x = deckPitch
      scene.add(beamG)
    }
    // Concrete bridge piers flanking the underpass street (clear vertical headroom).
    for (const sideX of [-6.8,6.8]) {
      for (const sideZ of [-10.5,10.5]) {
        const pierH = c.y-.3
        const pier = new T.Mesh(new T.BoxGeometry(1.4,pierH,1.4),concrete)
        pier.position.set(
          c.x+n.x*sideX+f.x*sideZ,
          pierH*.5-.4,
          c.z+n.z*sideX+f.z*sideZ,
        )
        pier.rotation.y = heading(s)
        scene.add(pier)
      }
    }
  }

  // Iconic Suzuka-style figure-8 crossover bridge: upper track sweeps over
  // the lower straight with concrete deck, side girders, and outer piers.
  {
    const cOver = point(crossover.over), nOver = right(crossover.over)
    const cUnder = point(crossover.under), nUnder = right(crossover.under)
    const deckW = 18.8, deckLen = 68
    const deck = new T.Mesh(new T.BoxGeometry(deckW,.95,deckLen),concrete)
    deck.position.set(cOver.x,cOver.y-.62,cOver.z)
    deck.rotation.order = 'YXZ'
    deck.rotation.y = heading(crossover.over)
    deck.rotation.x = pitchAt(crossover.over)
    scene.add(deck)
    for (const sideX of [-9.4,9.4]) {
      const girder = new T.Mesh(new T.BoxGeometry(.48,1.35,deckLen+2),concrete)
      girder.position.set(cOver.x+nOver.x*sideX,cOver.y-.18,cOver.z+nOver.z*sideX)
      girder.rotation.y = heading(crossover.over)
      scene.add(girder)
      const fascia = new T.Mesh(new T.BoxGeometry(.16,.5,deckLen+2),archMats[0])
      fascia.position.set(cOver.x+nOver.x*(sideX+Math.sign(sideX)*.26),cOver.y-.2,cOver.z+nOver.z*(sideX+Math.sign(sideX)*.26))
      fascia.rotation.y = heading(crossover.over)
      scene.add(fascia)
    }
    // Support piers positioned cleanly outside the lower track's barrier walls.
    const fUnder = new T.Vector3(nUnder.z,0,-nUnder.x)
    const pierH = cOver.y-.4
    for (const sideAcross of [-10.6,10.6]) {
      for (const sideAlong of [-12,12]) {
        const pier = new T.Mesh(new T.BoxGeometry(1.7,pierH,1.7),concrete)
        pier.position.set(
          cUnder.x+nUnder.x*sideAcross+fUnder.x*sideAlong,
          pierH*.5-.4,
          cUnder.z+nUnder.z*sideAcross+fUnder.z*sideAlong,
        )
        pier.rotation.y = heading(crossover.under)
        scene.add(pier)
      }
    }
    // Extended viaduct deck slabs, side girders, crossbeams, and support piers
    // along BOTH elevated overpass ramps (replacing floating grass curtains),
    // skipping any pier location that would land on the lower track or a city road.
    const spanStep = 22
    for (let ds=-242;ds<=242;ds+=spanStep) {
      if (Math.abs(ds)<36) continue // central 68 m bridge deck already covers this span
      const s = (crossover.over + ds + length) % length
      const c = point(s), n = right(s)
      if (c.y < 1.0) continue
      const dp = pitchAt(s)
      const wSeg = roadHalfAt(s)*2 + 3.8
      const dMesh = new T.Mesh(new T.BoxGeometry(wSeg,.9,spanStep+1.2),concrete)
      dMesh.position.set(c.x,c.y-.62,c.z)
      dMesh.rotation.order = 'YXZ'
      dMesh.rotation.y = heading(s)
      dMesh.rotation.x = dp
      scene.add(dMesh)
      for (const sx of [-1,1]) {
        const gx = sx*(wSeg*.5+.2)
        const gMesh = new T.Mesh(new T.BoxGeometry(.42,1.25,spanStep+1.2),concrete)
        gMesh.position.set(c.x+n.x*gx,c.y-.2,c.z+n.z*gx)
        gMesh.rotation.order = 'YXZ'
        gMesh.rotation.y = heading(s)
        gMesh.rotation.x = dp
        scene.add(gMesh)
        const fMesh = new T.Mesh(new T.BoxGeometry(.14,.45,spanStep+1.2),archMats[0])
        fMesh.position.set(c.x+n.x*(gx+sx*.24),c.y-.22,c.z+n.z*(gx+sx*.24))
        fMesh.rotation.order = 'YXZ'
        fMesh.rotation.y = heading(s)
        fMesh.rotation.x = dp
        scene.add(fMesh)
      }
      // Bent cap crossbeam + twin columns grounded cleanly beneath the viaduct.
      if (c.y > 1.5 && Math.abs(ds)%44===0) {
        const cap = new T.Mesh(new T.BoxGeometry(wSeg-1.0,.95,1.5),concrete)
        cap.position.set(c.x,c.y-1.2,c.z)
        cap.rotation.y = heading(s)
        scene.add(cap)
        for (const sx of [-1,1]) {
          const pOff = sx*(wSeg*.5-2.0)
          const px = c.x+n.x*pOff, pz = c.z+n.z*pOff
          tmpPt.set(px,0,pz)
          // Never drop a viaduct pier onto a neighboring city road or the lower track.
          if (onCityRoad(tmpPt,2.6)) continue
          const dUnder = Math.hypot(px-cUnder.x,pz-cUnder.z)
          if (dUnder<20) continue
          const pH = c.y - .4
          const col = new T.Mesh(new T.BoxGeometry(1.45,pH,1.45),concrete)
          col.position.set(px,pH*.5-.55,pz)
          col.rotation.y = heading(s)
          scene.add(col)
        }
      }
    }
  }

  // Build hairpin ROUNDABOUT islands using the exact circular arc center and
  // radius from raceRoute so islands, curbs, and radiating streets align
  // concentrically with both the track and the surrounding city roads.
  for (const hp of hairpins) {
    if (await maybeYield()) { dispose(); return null }
    const {cx,cz,radius,y:cy,incoming,outgoing} = hp
    const islandR = Math.max(2.6,radius-8.6)
    const curb = new T.Mesh(new T.RingGeometry(islandR,islandR+.7,48),concrete)
    curb.rotation.x = -Math.PI/2
    curb.position.set(cx,cy+.16,cz)
    scene.add(curb)
    const island = new T.Mesh(new T.CylinderGeometry(islandR,islandR+.18,.32,36),islandGrass)
    island.position.set(cx,cy+.0,cz)
    scene.add(island)
    const plinth = new T.Mesh(new T.CylinderGeometry(1.1,1.4,.85,12),concrete)
    plinth.position.set(cx,cy+.55,cz)
    scene.add(plinth)
    // Align radiating city streets cleanly along the corner's incoming and
    // outgoing directions (matching road colour via streetMat at y = cy - .015).
    for (const dir of [incoming, outgoing.clone().negate()]) {
      const stubLen = 84, hw = 5.6
      const ax = cx + dir.x*(radius+8.2), az = cz + dir.z*(radius+8.2)
      const bx = ax + dir.x*stubLen, bz = az + dir.z*stubLen
      const nx = -dir.z, nz = dir.x
      addQuad(
        streetVertices,streetIndices,
        new T.Vector3(ax-nx*hw,cy-.015,az-nz*hw),
        new T.Vector3(ax+nx*hw,cy-.015,az+nz*hw),
        new T.Vector3(bx+nx*hw,-.018,bz+nz*hw),
        new T.Vector3(bx-nx*hw,-.018,bz-nz*hw),
      )
      cityRoads.push({ax,az,bx,bz,dx:dir.x,dz:dir.z,nx,nz,len:stubLen,halfW:hw,isAmber:true})
      for (const off of [-.17,.17]) {
        const ax0 = ax+nx*(off-.055), az0 = az+nz*(off-.055)
        const bx0 = bx+nx*(off+.055), bz0 = bz+nz*(off+.055)
        if (!outsideTrack(ax0,az0,.4) || !outsideTrack(bx0,bz0,.4)) continue
        addQuad(
          amberVertices,amberIndices,
          new T.Vector3(ax0,cy-.004,az0),
          new T.Vector3(ax+nx*(off+.055),cy-.004,az+nz*(off+.055)),
          new T.Vector3(bx0,-.009,bz0),
          new T.Vector3(bx+nx*(off-.055),-.009,bz+nz*(off-.055)),
        )
      }
      for (let d=4;d<stubLen-4;d+=9) {
        const d1 = Math.min(stubLen-2,d+3.4)
        const t0 = d/stubLen, t1 = d1/stubLen
        const y0 = T.MathUtils.lerp(cy-.004,-.009,t0)
        const y1 = T.MathUtils.lerp(cy-.004,-.009,t1)
        for (let off=laneWidth;off<hw-.6;off+=laneWidth) {
          for (const sg of [-1,1]) {
            const ox = sg*off
            const px0 = ax+dir.x*d+nx*ox, pz0 = az+dir.z*d+nz*ox
            const px1 = ax+dir.x*d1+nx*ox, pz1 = az+dir.z*d1+nz*ox
            if (!outsideTrack(px0,pz0,.4) || !outsideTrack(px1,pz1,.4)) continue
            addQuad(
              dashVertices,dashIndices,
              new T.Vector3(px0-nx*.055,y0,pz0-nz*.055),
              new T.Vector3(px0+nx*.055,y0,pz0+nz*.055),
              new T.Vector3(px1+nx*.055,y1,pz1+nz*.055),
              new T.Vector3(px1-nx*.055,y1,pz1-nz*.055),
            )
          }
        }
      }
    }
  }

  // Build FORK-IN-THE-ROAD corners where the incoming straight continues past
  // the outer barrier wall as a normal city street with chevron gore markings.
  const forks:[number,number][] = [[590,1],[2840,1]]
  for (const [s,sideOut] of forks) {
    const c = point(s), n = right(s)
    const f = new T.Vector3(n.z,0,-n.x)
    const stubLen = 68, hw = 5.8
    const ax = c.x+f.x*8, az = c.z+f.z*8
    const bx = ax+f.x*stubLen, bz = az+f.z*stubLen
    const fy = c.y>0.6 ? c.y : -.015
    addQuad(
      streetVertices,streetIndices,
      new T.Vector3(ax-n.x*hw,fy,az-n.z*hw),
      new T.Vector3(ax+n.x*hw,fy,az+n.z*hw),
      new T.Vector3(bx+n.x*hw,-.018,bz+n.z*hw),
      new T.Vector3(bx-n.x*hw,-.018,bz-n.z*hw),
    )
    cityRoads.push({ax,az,bx,bz,dx:f.x,dz:f.z,nx:n.x,nz:n.z,len:stubLen,halfW:hw,isAmber:false})
    for (let d=6;d<stubLen-6;d+=9) {
      const d1 = Math.min(stubLen-2,d+3.4)
      addQuad(
        dashVertices,dashIndices,
        new T.Vector3(ax+f.x*d-n.x*.06,fy+.01,az+f.z*d-n.z*.06),
        new T.Vector3(ax+f.x*d+n.x*.06,fy+.01,az+f.z*d+n.z*.06),
        new T.Vector3(ax+f.x*d1+n.x*.06,-.008,az+f.z*d1+n.z*.06),
        new T.Vector3(ax+f.x*d1-n.x*.06,-.008,az+f.z*d1-n.z*.06),
      )
    }
    // Painted white chevron gore stripes inside the fork split triangle.
    for (let g=0;g<4;g++) {
      const d = 2+g*2.3
      const spread = (g+1)*.75
      const gx = ax+f.x*d+n.x*sideOut*spread
      const gz = az+f.z*d+n.z*sideOut*spread
      addQuad(
        dashVertices,dashIndices,
        new T.Vector3(gx-n.x*.9,fy+.016,gz-n.z*.9),
        new T.Vector3(gx+n.x*.9,fy+.016,gz+n.z*.9),
        new T.Vector3(gx+f.x*.45+n.x*.9,fy+.016,gz+f.z*.45+n.z*.9),
        new T.Vector3(gx+f.x*.45-n.x*.9,fy+.016,gz+f.z*.45-n.z*.9),
      )
    }
  }

  // Non-flat undulating terrain mesh around the circuit & city districts.
  // Kept smoothly flat (y = 0) under the bay, track corridor, and city streets.
  const terrainY = (x:number,z:number) => {
    const raw = 7.2*(.5+.5*Math.sin(x*.0038+.4)*Math.cos(z*.0041-.7))
      + 4.6*(.5+.5*Math.sin((x+z)*.0029+1.3))
      + 2.4*(.5+.5*Math.cos(x*.0073-z*.0061))
    // Flatten smoothly near track corridor, waterfront, and city streets.
    let minTrackD2 = 135*135
    nearStations(x,z,135,i=>{
      const c = stations[i].center
      const d2 = (x-c.x)**2+(z-c.z)**2
      if (d2<minTrackD2) minTrackD2 = d2
    })
    const trackMask = T.MathUtils.smoothstep(Math.sqrt(minTrackD2),46,135)
    if (trackMask<=0) return 0
    tmpPt.set(x,0,z)
    if (!dry(tmpPt,40)) return 0
    if (onCityRoad(tmpPt,18)) return 0
    return raw*trackMask
  }
  const terrainGeo = new T.PlaneGeometry(3000,3000,76,76)
  terrainGeo.rotateX(-Math.PI/2)
  const tPos = terrainGeo.attributes.position as T.BufferAttribute
  const tCol = new Float32Array(tPos.count*3)
  for (let i=0;i<tPos.count;i++) {
    if ((i & 127) === 0 && await maybeYield()) { dispose(); return null }
    const x = tPos.getX(i), z = tPos.getZ(i)
    const y = terrainY(x,z)
    tPos.setY(i,y-.045)
    // Gentle shading variation so terrain undulations read clearly.
    const shade = .88 + .22*T.MathUtils.clamp(y/12,0,1)
    tCol[i*3] = shade*.96
    tCol[i*3+1] = shade
    tCol[i*3+2] = shade*(1.02-.04*T.MathUtils.clamp(y/12,0,1))
  }
  terrainGeo.setAttribute('color',new T.BufferAttribute(tCol,3))
  terrainGeo.computeVertexNormals()
  scene.add(new T.Mesh(terrainGeo,grass))
  const addCrosswalk = (s:number,stopDir=1) => {
    const edge = roadHalfAt(s)
    for (let x=-(edge-.7);x<=edge-.7;x+=.95) {
      addQuad(
        dashVertices,dashIndices,
        at(s-.9,x-.22,.012),at(s-.9,x+.22,.012),
        at(s+.9,x+.22,.012),at(s+.9,x-.22,.012),
      )
    }
    // White stop bar on the outer approach side of the crosswalk.
    const sb = s - stopDir*2.4
    addQuad(
      dashVertices,dashIndices,
      at(sb-.22,-(edge-.35),.012),at(sb-.22,edge-.35,.012),
      at(sb+.22,edge-.35,.012),at(sb+.22,-(edge-.35),.012),
    )
  }
  // USA-accurate pavement arrows scaled to fit cleanly inside each 1.80 m lane
  // (±0.58 m max lateral extent, leaving >=0.32 m clearance from lane dividers).
  // travelDir: +1 for forward (+s) lanes, -1 for oncoming (-s) lanes.
  // turnDir: 0 = straight, -1 = driver's left, +1 = driver's right.
  const addRoadArrow = (s:number,laneX:number,turnDir:number,travelDir=1) => {
    const fwd = (ds:number) => s + travelDir*ds
    const lat = (dx:number) => laneX + travelDir*dx
    const q = (s0:number,x0:number,s1:number,x1:number) => {
      const sa = fwd(s0), sb = fwd(s1)
      const xa = lat(x0), xb = lat(x1)
      addQuad(
        dashVertices,dashIndices,
        at(sa,xa,.012),at(sa,xb,.012),
        at(sb,xb,.012),at(sb,xa,.012),
      )
    }
    // Centered slim stem.
    q(-1.6,-.075,.52,.075)
    if (turnDir===0) {
      // Compact straight arrowhead inside ±0.30 m.
      const j = dashVertices.length/3
      const a = at(fwd(.52),lat(-.30),.012)
      const b = at(fwd(.52),lat(.30),.012)
      const c = at(fwd(1.62),lat(0),.012)
      dashVertices.push(a.x,a.y,a.z, b.x,b.y,b.z, c.x,c.y,c.z)
      dashIndices.push(j,j+1,j+2)
    } else {
      // Short lateral turn arm + crisp arrowhead staying strictly within ±0.58 m.
      const dir = turnDir
      q(.08,dir*.02,.46,dir*.32)
      const j = dashVertices.length/3
      const a = at(fwd(-.14),lat(dir*.30),.012)
      const b = at(fwd(.68),lat(dir*.30),.012)
      const c = at(fwd(.27),lat(dir*.58),.012)
      dashVertices.push(a.x,a.y,a.z, b.x,b.y,b.z, c.x,c.y,c.z)
      dashIndices.push(j,j+1,j+2)
    }
  }
  // Place crosswalks strictly at real intersections — cityRoad crossings already
  // have paired crosswalks above, so here we frame the urban marker-free street
  // segment transitions (including s=0 between the Castle exit and start/finish
  // straight, skipping the freeway straight, starting grid, and underpasses).
  for (const sBreak of [0,680,1040,1540,1900,2640,5260,6310]) {
    if (nearUnderpass(sBreak,22)) continue
    if (crossingRanges.some(cr=>nearSpan(sBreak,cr.s,cr.halfLen+18))) continue
    addCrosswalk(sBreak-9.5,1)
    addCrosswalk(sBreak+9.5,-1)
  }
  // Place USA-accurate turn arrows ONLY ahead of actual connected city-road
  // intersections so every turn arrow leads directly to a real regular road.
  const segIndexOf = (s:number) => {
    const u = (s%length+length)%length
    let idx = 0
    if (u>680) idx=1
    if (u>1040) idx=2
    if (u>1540) idx=3
    if (u>1900) idx=4
    if (u>2640) idx=5
    if (u>3460) idx=6
    if (u>4560) idx=7
    if (u>5260) idx=8
    if (u>6310) idx=9
    if (u>6965) idx=10
    return idx
  }
  const laneCentersAt = (s:number) => {
    const lanes = segLanesAt(s)
    const half = lanes*laneWidth*.5
    return Array.from({length:lanes},(_,k)=>-half+(k+.5)*laneWidth)
  }
  for (const cr of crossingRanges) {
    const seg = segIndexOf(cr.s)
    if (seg===6) continue // Freeway overpass straight: no crosswalks or turn arrows.
    const twoWay = seg===0 || seg===1 || seg===3 || seg===7 || seg===9
    const divX = seg===9 ? .90 : 0
    const sFwd = (cr.s - cr.halfLen - 11 + length) % length
    if (!(sFwd>=134 && sFwd<=324) && !nearUnderpass(sFwd,20)) {
      const centers = laneCentersAt(sFwd)
      const fwdLanes = twoWay ? centers.filter(x=>x>divX) : centers
      fwdLanes.forEach((lx,idx)=>{
        if (Math.abs(lx)>=roadHalfAt(sFwd)-.6) return
        const isLeftmost = idx===0
        const isRightmost = idx===fwdLanes.length-1
        const turnDir = isLeftmost && cr.hasLeft ? -1
          : isRightmost && cr.hasRight ? 1 : 0
        addRoadArrow(sFwd,lx,turnDir,1)
      })
    }
    if (twoWay) {
      const sRev = (cr.s + cr.halfLen + 11) % length
      if (!(sRev>=134 && sRev<=324) && !nearUnderpass(sRev,20)) {
        const centers = laneCentersAt(sRev)
        const revLanes = centers.filter(x=>x<divX)
        revLanes.forEach((lx,idx)=>{
          if (Math.abs(lx)>=roadHalfAt(sRev)-.6) return
          // From oncoming (-s) driver perspective: rightmost lane is index 0 (outer left edge),
          // leftmost lane next to double yellow is index revLanes.length-1.
          const isDriverLeft = idx===revLanes.length-1
          const isDriverRight = idx===0
          const turnDir = isDriverLeft && cr.hasRight ? -1
            : isDriverRight && cr.hasLeft ? 1 : 0
          addRoadArrow(sRev,lx,turnDir,-1)
        })
      }
    }
  }
  // Freeway overpass straight (seg 6): straight-only arrows (no connected cross streets).
  for (const s of [3640,3880]) {
    const centers = laneCentersAt(s)
    for (const lx of centers) {
      addRoadArrow(s,lx,0,lx>0?1:-1)
    }
  }
  type BuildingPad = {
    pos:T.Vector3, yaw:number, padW:number, padD:number,
  }
  const buildingPads:BuildingPad[] = [
    // Shared concrete plaza around the waterfront hotel.
    {pos:new T.Vector3(243,0,-222),yaw:0,padW:114,padD:42},
  ]
  const addTower = (
    pos:T.Vector3, yaw:number, side:number, h:number, kind:number,
    accent:T.MeshBasicMaterial, scaleW:number, scaleD:number,
    canopy?:{s:number,offset:number},
  ) => {
    const baseW = kind===0 ? 15 : kind===1 ? 21 : kind===2 ? 14 : kind===3 ? 17 : 18
    const baseD = kind===0 ? 15 : kind===1 ? 21 : kind===2 ? 20 : kind===3 ? 20 : 19
    buildingPads.push({
      pos:pos.clone(),
      yaw,
      padW:baseW*scaleW+7.5,
      padD:baseD*scaleD+7.5,
    })
    // Anchor tall towers cleanly down to y = 0 so elevated areas never leave them floating.
    const skirt = Math.max(0,pos.y)+.5
    const tower = (mat:T.Material,y:number,w:number,height:number,d:number,along=0,across=0)=>{
      const pose = new T.Object3D()
      pose.position.copy(pos).setY(pos.y+y)
      pose.rotation.y = yaw
      pose.translateX(side*across*scaleW)
      pose.translateZ(along*scaleD)
      pose.scale.set(w*scaleW,height,d*scaleD)
      pose.updateMatrix()
      pushInstance(mat,pose.matrix)
    }
    if (skirt>.5) tower(base,-skirt*.5,19,skirt,19)
    if (kind===0) {
      // Circular observation tower and illuminated crown.
      tower(roundGlass,h*.45,15,h*.9,15)
      tower(roundGlass,h*.94,21,h*.13,21)
      tower(accent,h+1,1.3,3,1.3)
      tower(steel,h+5,.45,8,.45)
    } else if (kind===1) {
      // Setback hotel with terraces.
      for(let j=0;j<3;j++) {
        const w=21-j*5
        tower(city.glass,(j+.5)*h/3,w,h/3,w)
        tower(j===1 ? accent : paint,(j+1)*h/3,w+.6,.65,w+.6)
      }
    } else if (kind===2) {
      for(const dz of [-6,6]) tower(city.glass,h*.5,14,h,8,dz)
      tower(steel,h*.74,13,4,20)
      tower(accent,h*.74,13.3,.7,20)
    } else if (kind===3) {
      tower(city.glass,h*.25,17,h*.5,20)
      tower(city.glass,h*.75,11,h*.5,11,4)
      tower(accent,h*.5,17.4,.9,20.4)
      tower(steel,h+4,.45,8,.45,4)
    } else {
      tower(city.glass,h*.5,18,h,19)
      for(const dz of [-8,8]) tower(accent,h*.5,.45,h,.85,dz,-9.1)
    }
    if (canopy) {
      // Street-level illuminated canopies light the road and bodywork.
      const level = 5+kind
      const front = -9*scaleW
      tower(steel,level-.5,7/scaleW,.65,12/scaleD,0,front/scaleW)
      tower(accent,level,.7/scaleW,.55,12/scaleD,0,(front-3.2)/scaleW)
      lighting.add(canopy.s,at(canopy.s,side*(canopy.offset+front-3.2),level),accent.color,true)
    }
  }
  const addBushCluster = (pos:T.Vector3, count=2) => {
    for (let k=0;k<count;k++) {
      const a = rand()*Math.PI*2
      const dist = k ? 1.1+rand()*1.8 : 0
      const w = 1.5+rand()*1.9
      const h = .8+rand()*.9
      const shade = .82+rand()*.34
      const tint = new T.Color(shade*(.9+rand()*.1), shade, shade*(.88+rand()*.1))
      const pose = new T.Object3D()
      pose.position.set(pos.x+Math.cos(a)*dist, pos.y+h*.34, pos.z+Math.sin(a)*dist)
      pose.rotation.set((rand()-.5)*.16, rand()*Math.PI*2, (rand()-.5)*.16)
      pose.scale.set(w, h, w*(.82+rand()*.35))
      pose.updateMatrix()
      pushInstance(shrub, pose.matrix, tint)
    }
  }
  const addTree = (pos:T.Vector3, kind:number) => {
    treeSites.push(pos.clone())
    const yaw = rand()*Math.PI*2
    const tintVal = .84 + rand()*.32
    const tint = new T.Color(tintVal, tintVal*(.95+rand()*.1), tintVal)
    const trunkMat = trunk
    if (kind===0) {
      // Palm tree with leaning trunk and radiating fronds.
      const h = 4.6 + rand()*3.8
      const leanX = (rand()-.5)*.14
      const leanZ = (rand()-.5)*.14
      const trunkPose = new T.Object3D()
      trunkPose.position.copy(pos).setY(pos.y+h*.5)
      trunkPose.rotation.set(leanX,yaw,leanZ)
      trunkPose.scale.set(.34+rand()*.12,h,.34+rand()*.12)
      trunkPose.updateMatrix()
      pushInstance(trunkMat,trunkPose.matrix)
      const top = pos.clone().setY(pos.y+h)
      top.x += Math.sin(leanZ)*h*-.45
      top.z += Math.sin(leanX)*h*.45
      const frondCount = 7 + Math.floor(rand()*4)
      const frondScale = .82 + rand()*.38
      for(let k=0;k<frondCount;k++) {
        const pose = new T.Object3D()
        pose.position.copy(top)
        pose.rotation.y = yaw + k*2*Math.PI/frondCount + (rand()-.5)*.22
        pose.rotation.z = (k%2 ? .42 : -.22) + (rand()-.5)*.16
        pose.translateX(1.46*frondScale)
        pose.scale.set(3.8*frondScale,.64*frondScale,1.26*frondScale)
        pose.updateMatrix()
        pushInstance(palm,pose.matrix,tint)
      }
    } else if (kind===1) {
      // Tiered conifer / pine tree.
      const trunkH = 1.8 + rand()*1.4
      const trunkPose = new T.Object3D()
      trunkPose.position.copy(pos).setY(pos.y+trunkH*.5)
      trunkPose.scale.set(.36+rand()*.14,trunkH,.36+rand()*.14)
      trunkPose.updateMatrix()
      pushInstance(trunkMat,trunkPose.matrix)
      const baseW = 4.2 + rand()*2.2
      const tierH = 3.1 + rand()*1.8
      for(let tier=0;tier<3;tier++) {
        const scale = 1 - tier*.26
        const pose = new T.Object3D()
        pose.position.copy(pos).setY(pos.y+trunkH + tier*tierH*.58 + tierH*.42)
        pose.rotation.y = yaw + tier*.55
        pose.scale.set(baseW*scale,tierH*(.95+tier*.08),baseW*scale)
        pose.updateMatrix()
        pushInstance(pine,pose.matrix,tint)
      }
    } else if (kind===2) {
      // Tall slender cypress.
      const trunkH = 1.3 + rand()*.9
      const trunkPose = new T.Object3D()
      trunkPose.position.copy(pos).setY(pos.y+trunkH*.5)
      trunkPose.scale.set(.3+rand()*.1,trunkH,.3+rand()*.1)
      trunkPose.updateMatrix()
      pushInstance(trunkMat,trunkPose.matrix)
      const h = 7.2 + rand()*4.2
      const w = 1.9 + rand()*1.1
      const pose = new T.Object3D()
      pose.position.copy(pos).setY(pos.y+trunkH + h*.46)
      pose.rotation.set((rand()-.5)*.08,yaw,(rand()-.5)*.08)
      pose.scale.set(w,h,w)
      pose.updateMatrix()
      pushInstance(pine,pose.matrix,tint)
    } else if (kind===3) {
      // Wide flat-crowned umbrella tree.
      const trunkH = 3.4 + rand()*2.1
      const trunkPose = new T.Object3D()
      trunkPose.position.copy(pos).setY(pos.y+trunkH*.5)
      trunkPose.scale.set(.4+rand()*.14,trunkH,.4+rand()*.14)
      trunkPose.updateMatrix()
      pushInstance(trunkMat,trunkPose.matrix)
      const w = 6.2 + rand()*3.8
      const h = 2.4 + rand()*1.4
      const pose = new T.Object3D()
      pose.position.copy(pos).setY(pos.y+trunkH + h*.38)
      pose.rotation.set((rand()-.5)*.12,yaw,(rand()-.5)*.12)
      pose.scale.set(w,h,w*(.85+rand()*.28))
      pose.updateMatrix()
      pushInstance(palm,pose.matrix,tint)
    } else {
      // Clustered rounded broadleaf tree.
      const trunkH = 2.6 + rand()*2.2
      const crownW = 4.6 + rand()*4.2
      const crownH = 4.2 + rand()*3.4
      const crownPose = new T.Object3D()
      crownPose.position.copy(pos).setY(pos.y+trunkH + crownH*.4)
      crownPose.rotation.set((rand()-.5)*.18,yaw,(rand()-.5)*.18)
      crownPose.scale.set(crownW,crownH,crownW*(.85+rand()*.3))
      crownPose.updateMatrix()
      pushInstance(trees,crownPose.matrix,tint)
      if (rand() < .55) {
        const lobe = new T.Object3D()
        const a = rand()*Math.PI*2
        lobe.position.copy(pos).setY(pos.y+trunkH + crownH*(.28+rand()*.25))
        lobe.position.x += Math.cos(a)*crownW*.26
        lobe.position.z += Math.sin(a)*crownW*.26
        const lw = crownW*(.52+rand()*.22)
        lobe.scale.set(lw,crownH*(.58+rand()*.2),lw)
        lobe.updateMatrix()
        pushInstance(trees,lobe.matrix,tint)
      }
      const trunkPose = new T.Object3D()
      trunkPose.position.copy(pos).setY(pos.y+trunkH*.5)
      trunkPose.scale.set(.38+rand()*.16,trunkH,.38+rand()*.16)
      trunkPose.updateMatrix()
      pushInstance(trunkMat,trunkPose.matrix)
    }
  }
  const pickTreeKind = (palmBias:boolean) => {
    const r = rand()
    if (palmBias) {
      return r<.38 ? 0 : r<.56 ? 1 : r<.7 ? 2 : r<.84 ? 3 : 4
    }
    return r<.2 ? 0 : r<.42 ? 1 : r<.58 ? 2 : r<.73 ? 3 : 4
  }
  const isCoast = (s:number) => s>=shore.start && s<=shore.end
  for (const side of [-1,1]) {
    // Trackside buildings with jittered spacing, setback, scale, and angle.
    for (let s = rand()*22; s < length; s += 26 + rand()*34) {
      if (await maybeYield()) { dispose(); return null }
      if (isCoast(s) && side===-1) continue
      if (rand() < .1) continue
      const offset = 33 + rand()*21
      const pos = at(s, side*offset)
      pos.y = groundAt(offset,pos.y)
      const scaleW = .8 + rand()*.42
      const scaleD = .8 + rand()*.45
      const r = 13.5 * Math.max(scaleW, scaleD)
      if (nearLandmark(pos, r) || !clearPos(pos, r+16) || !dry(pos, r+3) || onCityRoad(pos, r+3)) continue
      if (!towerSites.every(site=>site.p.distanceToSquared(pos) > (site.r+r+4)**2)) continue
      towerSites.push({p:pos,r})
      const h = 18 + rand()*48
      const kind = Math.floor(rand()*5)
      const accent = city.neon[Math.floor(rand()*3)]
      const yaw = heading(s) + (rand()-.5)*.28
      addTower(pos,yaw,side,h,kind,accent,scaleW,scaleD,offset<47 ? {s,offset} : undefined)
    }

    // Deeper skyline layer scattered organically behind the front row.
    for (let s = rand()*30; s < length; s += 22 + rand()*34) {
      if (await maybeYield()) { dispose(); return null }
      if (isCoast(s) && side===-1) continue
      const count = 1 + (rand() < .55 ? 1 : 0)
      for (let k=0; k<count; k++) {
        const sj = (s + (rand()-.5)*28 + length) % length
        if (isCoast(sj) && side===-1) continue
        const offset = 64 + rand()*105
        const pos = at(sj, side*offset)
        pos.y = terrainY(pos.x,pos.z)
        const scaleW = .85 + rand()*.7
        const scaleD = .85 + rand()*.7
        const r = 13.5 * Math.max(scaleW, scaleD)
        if (nearLandmark(pos, r+4) || !clearPos(pos, r+24) || !dry(pos, r+5) || onCityRoad(pos, r+4)) continue
        if (!towerSites.every(site=>site.p.distanceToSquared(pos) > (site.r+r+5)**2)) continue
        towerSites.push({p:pos,r})
        const h = 26 + rand()*72
        const kind = Math.floor(rand()*5)
        const accent = city.neon[Math.floor(rand()*3)]
        const yaw = heading(sj) + (rand()-.5)*Math.PI
        addTower(pos,yaw,side,h,kind,accent,scaleW,scaleD)
      }
    }

    // Lightly scattered trees near the track so vegetation frames the circuit
    // without crowding into a dense wall beside the barriers.
    for (let s = rand()*28; s < length; s += 38 + rand()*48) {
      if (await maybeYield()) { dispose(); return null }
      if (rand() < .35) continue
      const c = point(s)
      const strip = c.z>195 && c.x>80
      const palmBias = isCoast(s) || strip
      const kind = pickTreeKind(palmBias)
      const offset = 21 + rand()*26
      const pos = at(s, side*offset)
      pos.y = Math.max(groundAt(offset,pos.y), terrainY(pos.x,pos.z))
      if (nearLandmark(pos, 5) || !clearPos(pos, 18) || !dry(pos, 5) || onCityRoad(pos, 5)) continue
      if (!towerSites.every(site=>site.p.distanceToSquared(pos) > (site.r+6)**2)) continue
      addTree(pos, kind)
    }
  }
  // Populate urban building frontages and sidewalk trees directly along the
  // city road corridors so streets run cleanly between buildings and trees.
  const pendingRoadBushes:{pos:T.Vector3,count:number}[] = []
  const pendingSidewalkTrees:{pos:T.Vector3,kind:number}[] = []
  for (const rd of cityRoads) {
    if (await maybeYield()) { dispose(); return null }
    const roadYaw = Math.atan2(rd.dx,rd.dz)
    for (const sideS of [-1,1]) {
      // Street-facing urban blocks along each side of the road.
      for (let d=18+rand()*20;d<rd.len-18;d+=30+rand()*26) {
        if (rand()<.18) continue
        const scaleW = .72+rand()*.5
        const scaleD = .75+rand()*.55
        const r = 13.5*Math.max(scaleW,scaleD)
        const setback = rd.halfW + r + 3.8 + rand()*4.5
        const pos = new T.Vector3(
          rd.ax+rd.dx*d+rd.nx*sideS*setback,
          0,
          rd.az+rd.dz*d+rd.nz*sideS*setback,
        )
        pos.y = terrainY(pos.x,pos.z)
        if (nearLandmark(pos,r+4) || !clearPos(pos,r+20) || !dry(pos,r+4) || onCityRoad(pos,r+2.5)) continue
        if (!towerSites.every(site=>site.p.distanceToSquared(pos)>(site.r+r+4)**2)) continue
        towerSites.push({p:pos,r})
        const h = 16+rand()*56
        const kind = Math.floor(rand()*5)
        const accent = city.neon[Math.floor(rand()*3)]
        const yaw = roadYaw + (rand()-.5)*.08
        addTower(pos,yaw,sideS,h,kind,accent,scaleW,scaleD)
      }
      // Green grass verge strip alongside regular city roads.
      for (let d=6;d<rd.len-6;d+=28) {
        const d1 = Math.min(rd.len-4,d+28)
        const vIn = rd.halfW+.2, vOut = rd.halfW+6.5
        const midX = rd.ax+rd.dx*(d+d1)*.5+rd.nx*sideS*((vIn+vOut)*.5)
        const midZ = rd.az+rd.dz*(d+d1)*.5+rd.nz*sideS*((vIn+vOut)*.5)
        tmpPt.set(midX,0,midZ)
        if (!clearPos(tmpPt,11.5) || !dry(tmpPt,3) || onCityRoad(tmpPt,.8)) continue
        addQuad(
          vergeVertices,vergeIndices,
          new T.Vector3(rd.ax+rd.dx*d+rd.nx*sideS*vIn,-.026,rd.az+rd.dz*d+rd.nz*sideS*vIn),
          new T.Vector3(rd.ax+rd.dx*d+rd.nx*sideS*vOut,-.026,rd.az+rd.dz*d+rd.nz*sideS*vOut),
          new T.Vector3(rd.ax+rd.dx*d1+rd.nx*sideS*vOut,-.026,rd.az+rd.dz*d1+rd.nz*sideS*vOut),
          new T.Vector3(rd.ax+rd.dx*d1+rd.nx*sideS*vIn,-.026,rd.az+rd.dz*d1+rd.nz*sideS*vIn),
        )
      }
      // Low bushes & shrubs nestled in the roadside green strips.
      for (let d=12+rand()*14;d<rd.len-12;d+=24+rand()*26) {
        if (rand()<.35) continue
        const setback = rd.halfW + 1.8 + rand()*2.2
        const pos = new T.Vector3(
          rd.ax+rd.dx*d+rd.nx*sideS*setback,
          0,
          rd.az+rd.dz*d+rd.nz*sideS*setback,
        )
        if (!clearPos(pos,12.5) || !dry(pos,3.5) || onCityRoad(pos,1.5)) continue
        if (!towerSites.every(site=>site.p.distanceToSquared(pos)>(site.r+2.2)**2)) continue
        pendingRoadBushes.push({pos,count:1+Math.floor(rand()*2)})
      }
      // Sidewalk trees neatly tucked between the curb and the buildings.
      for (let d=14+rand()*16;d<rd.len-14;d+=30+rand()*28) {
        if (rand()<.35) continue
        const setback = rd.halfW + 3.4 + rand()*2.0
        const pos = new T.Vector3(
          rd.ax+rd.dx*d+rd.nx*sideS*setback,
          0,
          rd.az+rd.dz*d+rd.nz*sideS*setback,
        )
        if (nearLandmark(pos,5) || !clearPos(pos,16) || !dry(pos,5) || onCityRoad(pos,2.8)) continue
        if (!towerSites.every(site=>site.p.distanceToSquared(pos)>(site.r+5.2)**2)) continue
        pendingSidewalkTrees.push({pos,kind:pickTreeKind(false)})
      }
      // Much dimmer urban streetlights strictly beside real ground-level roads.
      if (rd.isBridge) continue
      for (let d=22;d<rd.len-18;d+=58) {
        if (sideS>0 && d%116<58) continue // alternate sides
        const setback = rd.halfW + 1.2
        const pos = new T.Vector3(
          rd.ax+rd.dx*d+rd.nx*sideS*setback,
          0,
          rd.az+rd.dz*d+rd.nz*sideS*setback,
        )
        if (!clearPos(pos,12.5) || !dry(pos,3) || onCityRoad(pos,.2)) continue
        if (!towerSites.every(site=>site.p.distanceToSquared(pos)>(site.r+1.5)**2)) continue
        const pole = new T.Object3D()
        pole.position.set(pos.x,3.6,pos.z)
        pole.scale.set(.14,7.2,.14)
        pole.updateMatrix()
        pushInstance(steel,pole.matrix)
        const head = new T.Object3D()
        head.position.set(pos.x-rd.nx*sideS*.6,7.15,pos.z-rd.nz*sideS*.6)
        head.rotation.y = roadYaw
        head.scale.set(.5, .22, .95)
        head.updateMatrix()
        pushInstance(cityLamp,head.matrix)
        // Soft dim warm pool beneath the city streetlamp.
        const pool = new T.Object3D()
        pool.position.set(pos.x-rd.nx*sideS*1.8,-.002,pos.z-rd.nz*sideS*1.8)
        pool.rotation.x = -Math.PI/2
        pool.scale.set(9.5,9.5,1)
        pool.updateMatrix()
        pushInstance(cityGlow,pool.matrix)
      }
    }
  }
  // Sample ground elevation including both undulating terrain and track embankments.
  // Exact bilinear height of the 76x76 terrain mesh so concrete rings and
  // walkways always sit cleanly on top of coarse terrain triangles.
  const terrainMeshY = (x:number,z:number) => {
    const segs = 76, span = 3000, cell = span/segs
    const fx = T.MathUtils.clamp((x+span*.5)/cell,0,segs-.001)
    const fz = T.MathUtils.clamp((z+span*.5)/cell,0,segs-.001)
    const ix = Math.floor(fx), iz = Math.floor(fz)
    const ux = fx-ix, uz = fz-iz
    const stride = segs+1
    const h00 = tPos.getY(iz*stride+ix)
    const h10 = tPos.getY(iz*stride+ix+1)
    const h01 = tPos.getY((iz+1)*stride+ix)
    const h11 = tPos.getY((iz+1)*stride+ix+1)
    return T.MathUtils.lerp(T.MathUtils.lerp(h00,h10,ux),T.MathUtils.lerp(h01,h11,ux),uz)
  }
  const groundHeight = (x:number,z:number) => {
    let bestD2 = 46*46, bestI = -1
    nearStations(x,z,46,i=>{
      const c = stations[i].center
      const d2 = (x-c.x)**2+(z-c.z)**2
      if (d2<bestD2) { bestD2=d2; bestI=i }
    })
    let emb = 0
    if (bestI>=0) {
      const bestS = bestI*length/segments
      const dist = Math.sqrt(bestD2)
      emb = (dist>8.1 && nearUnderpass(bestS,18)) ? 0 : groundAt(dist,stations[bestI].center.y)
    }
    return Math.max(terrainY(x,z), terrainMeshY(x,z)+.045, emb)
  }

  // Build elevated pedestrian arches with piers anchored directly into the
  // real ground height and welded continuously up through the bridge deck so
  // sides can never float off the ground or detach from the main span.
  const archStations = [startLineS,3760,length-400]
  archStations.forEach((s,archIdx) => {
    const bodyMat = archMats[archIdx % archMats.length]
    const trimMat = archSoftMats[archIdx % archSoftMats.length]
    const yawS = heading(s)
    const cS = point(s), nS = right(s)
    const deckTop = cS.y + 10.45
    const pierX = 16.0
    for (const side of [-1,1]) {
      const px = cS.x + nS.x*side*pierX
      const pz = cS.z + nS.z*side*pierX
      const gy = groundHeight(px,pz)
      const footBot = Math.min(gy,cS.y,0) - .8
      const pierH = deckTop - footBot
      const pierMidY = footBot + pierH*.5
      const addAt = (mat:T.Material,y:number,w:number,h:number,d:number) => {
        const pose = new T.Object3D()
        pose.position.set(px,y,pz)
        pose.rotation.y = yawS
        pose.scale.set(w,h,d)
        pose.updateMatrix()
        pushInstance(mat,pose.matrix)
      }
      // Solid footing buried below terrain + visible concrete collar flush at ground level.
      addAt(plazaCurbMat,footBot+.85,2.6,1.7,5.2)
      addAt(plazaCurbMat,gy+.05,2.6,1.1,5.2)
      // Continuous side column running from footing straight into the deck & arch base.
      addAt(bodyMat,pierMidY,1.35,pierH,3.95)
      addAt(paint,pierMidY,1.45,Math.max(.5,pierH-.5),.72)
      // Gusset cap uniting the pier seamlessly with the bridge deck & arch rib.
      addAt(trimMat,cS.y+10.22,1.65,.55,4.3)
    }
    // Main bridge span overlapping solidly past both pier columns (±17.2 vs ±16.0).
    block(paint,s,0,8.1,34.8,.55,4.15)
    block(bodyMat,s,0,9.2,34.8,1.9,4.0)
    block(paint,s,0,10.22,35.2,.32,4.38)
    block(city.cyan,s,0,7.85,35.0,.16,4.24)
    block(city.gold,s,0,10.42,35.0,.16,4.24)
    for (let x=-14;x<=14;x+=2.8) block(paint,s,x,9.2,.16,1.65,4.12)
    // Sweeping arched steel portal rib anchored firmly inside both pier tops.
    const ribSegs = 18
    const halfSpan = pierX
    const archBaseY = 10.12, archRise = 3.95
    for (let i=0;i<ribSegs;i++) {
      const t0 = -1 + 2*i/ribSegs
      const t1 = -1 + 2*(i+1)/ribSegs
      const x0 = t0*halfSpan, y0 = archBaseY + archRise*(1-t0*t0)
      const x1 = t1*halfSpan, y1 = archBaseY + archRise*(1-t1*t1)
      const mx = (x0+x1)*.5, my = (y0+y1)*.5
      const segL = Math.hypot(x1-x0,y1-y0)+.14
      const slope = Math.atan2(y1-y0,x1-x0)
      for (const dz of [-1.62,1.62]) {
        const pose = new T.Object3D()
        pose.position.copy(at(s,mx,my))
        pose.rotation.order = 'YXZ'
        pose.rotation.y = yawS
        pose.translateZ(dz)
        pose.rotation.z = slope
        pose.scale.set(segL,.62,.54)
        pose.updateMatrix()
        pushInstance(bodyMat,pose.matrix)
        const capPose = new T.Object3D()
        capPose.position.copy(at(s,mx,my+.33))
        capPose.rotation.order = 'YXZ'
        capPose.rotation.y = yawS
        capPose.translateZ(dz)
        capPose.rotation.z = slope
        capPose.scale.set(segL,.18,.6)
        capPose.updateMatrix()
        pushInstance(trimMat,capPose.matrix)
      }
      if (i>0 && i%2===0) {
        const hLen = Math.max(.25,y0-archBaseY+.2)
        for (const dz of [-1.62,1.62]) {
          const pose = new T.Object3D()
          pose.position.copy(at(s,x0,archBaseY+hLen*.5-.1))
          pose.rotation.y = yawS
          pose.translateZ(dz)
          pose.scale.set(.14,hLen,.14)
          pose.updateMatrix()
          pushInstance(paint,pose.matrix)
        }
      }
    }
  })

  // Place a hollow square-shaped concrete ring surrounding every building and
  // cement walkways connecting each ring to street roads and nearby buildings.
  const walkwayVertices:number[] = [], walkwayIndices:number[] = []
  const walkwaySegs:{ax:number,az:number,bx:number,bz:number,len2:number}[] = []
  const linkedPairs = new Set<string>()
  const onWalkway = (pos:T.Vector3,pad=0) => {
    for (const seg of walkwaySegs) {
      const rx = seg.bx-seg.ax, rz = seg.bz-seg.az
      const t = T.MathUtils.clamp(((pos.x-seg.ax)*rx+(pos.z-seg.az)*rz)/seg.len2,0,1)
      const px = seg.ax+rx*t, pz = seg.az+rz*t
      if ((pos.x-px)**2+(pos.z-pz)**2 < pad*pad) return true
    }
    return false
  }
  const onBuildingRing = (pos:T.Vector3,pad=0) => {
    for (const bp of buildingPads) {
      const cosY = Math.cos(bp.yaw), sinY = Math.sin(bp.yaw)
      const dx = pos.x-bp.pos.x, dz = pos.z-bp.pos.z
      const lx = dx*cosY - dz*sinY
      const lz = dx*sinY + dz*cosY
      const outHW = bp.padW*.5 + 1.8 + pad
      const outHD = bp.padD*.5 + 1.8 + pad
      if (Math.abs(lx)<outHW && Math.abs(lz)<outHD) return true
    }
    return false
  }
  const addWalkwayRibbon = (ax:number,az:number,bx:number,bz:number,halfW=1.2) => {
    const len = Math.hypot(bx-ax,bz-az)
    if (len<1.2) return
    const dx = (bx-ax)/len, dz = (bz-az)/len
    const nx = -dz, nz = dx
    const steps = Math.max(2,Math.ceil(len/4.2))
    const baseIdx = walkwayVertices.length/3
    for (let i=0;i<=steps;i++) {
      const t = i/steps
      const x = ax + (bx-ax)*t
      const z = az + (bz-az)*t
      const yL = groundHeight(x-nx*halfW,z-nz*halfW) + .14
      const yR = groundHeight(x+nx*halfW,z+nz*halfW) + .14
      walkwayVertices.push(x-nx*halfW,yL,z-nz*halfW, x+nx*halfW,yR,z+nz*halfW)
      if (i>0) {
        const j = baseIdx + i*2
        walkwayIndices.push(j-2,j-1,j, j,j-1,j+1)
      }
    }
    walkwaySegs.push({ax,az,bx,bz,len2:len*len})
  }
  const ringData = buildingPads.map(bp => {
    const cosY = Math.cos(bp.yaw), sinY = Math.sin(bp.yaw)
    const inHW = bp.padW*.5 - .7
    const inHD = bp.padD*.5 - .7
    const ringW = 2.5
    const outHW = inHW + ringW
    const outHD = inHD + ringW
    return {bp,cosY,sinY,inHW,inHD,outHW,outHD,ringW}
  })
  if (vergeIndices.length) {
    const vg = new T.BufferGeometry()
    vg.setAttribute('position',new T.Float32BufferAttribute(vergeVertices,3))
    vg.setIndex(vergeIndices)
    scene.add(new T.Mesh(vg,vergeMat))
  }
  if (streetIndices.length) {
    const sg = new T.BufferGeometry()
    sg.setAttribute('position',new T.Float32BufferAttribute(streetVertices,3))
    sg.setIndex(streetIndices)
    scene.add(new T.Mesh(sg,streetMat))
  }
  if (dashIndices.length) {
    const dg = new T.BufferGeometry()
    dg.setAttribute('position',new T.Float32BufferAttribute(dashVertices,3))
    dg.setIndex(dashIndices)
    scene.add(new T.Mesh(dg,streetLine))
  }
  if (amberIndices.length) {
    const ag = new T.BufferGeometry()
    ag.setAttribute('position',new T.Float32BufferAttribute(amberVertices,3))
    ag.setIndex(amberIndices)
    scene.add(new T.Mesh(ag,streetAmber))
  }
  // Share placement and collision data between both passes. Only create
  // nearby paths, foliage, terrain shading and GPU instances before the lights.
  for (const local of [true,false]) {
    for (let bIdx=0;bIdx<ringData.length;bIdx++) {
      if (await maybeYield()) { dispose(); return null }
      const {bp,cosY,sinY,inHW,inHD,outHW,ringW} = ringData[bIdx]
      if (nearGrid(bp.pos.x,bp.pos.z)!==local) continue
      const barDefs = [
        {lx:0, lz:inHD+ringW*.5, w:outHW*2, d:ringW},
        {lx:0, lz:-(inHD+ringW*.5), w:outHW*2, d:ringW},
        {lx:inHW+ringW*.5, lz:0, w:ringW, d:inHD*2},
        {lx:-(inHW+ringW*.5), lz:0, w:ringW, d:inHD*2},
      ]
      for (const bar of barDefs) {
        const wx = bp.pos.x + bar.lx*cosY + bar.lz*sinY
        const wz = bp.pos.z - bar.lx*sinY + bar.lz*cosY
        const ex = bar.w*.5, ez = bar.d*.5
        let maxY = bp.pos.y, minY = bp.pos.y
        for (const sx of [-ex,0,ex]) {
          for (const sz of [-ez,0,ez]) {
            const gy = groundHeight(wx+sx*cosY+sz*sinY, wz-sx*sinY+sz*cosY)
            if (gy>maxY) maxY = gy
            if (gy<minY) minY = gy
          }
        }
        const topY = maxY + .16
        const botY = Math.max(topY-5.5, minY-.75)
        const h = Math.max(.45, topY-botY)
        const pose = new T.Object3D()
        pose.position.set(wx, botY+h*.5, wz)
        pose.rotation.y = bp.yaw
        pose.scale.set(bar.w, h, bar.d)
        pose.updateMatrix()
        pushInstance(plazaMat, pose.matrix)
        const curbPose = new T.Object3D()
        curbPose.position.set(wx, botY+(h-.02)*.5, wz)
        curbPose.rotation.y = bp.yaw
        curbPose.scale.set(bar.w+.45, Math.max(.35,h-.02), bar.d+.45)
        curbPose.updateMatrix()
        pushInstance(plazaCurbMat, curbPose.matrix)
      }

      const exitRing = (rd:{bp:BuildingPad,cosY:number,sinY:number,outHW:number,outHD:number}, tx:number, tz:number) => {
        const dx = tx-rd.bp.pos.x, dz = tz-rd.bp.pos.z
        const lx = dx*rd.cosY - dz*rd.sinY
        const lz = dx*rd.sinY + dz*rd.cosY
        const denom = Math.max(Math.abs(lx)/rd.outHW, Math.abs(lz)/rd.outHD)
        if (denom<.001) return null
        const t = .96/denom
        return {
          x: rd.bp.pos.x + lx*t*rd.cosY + lz*t*rd.sinY,
          z: rd.bp.pos.z - lx*t*rd.sinY + lz*t*rd.cosY,
        }
      }
      const pathClear = (ax:number,az:number,bx:number,bz:number,ignoreIdx=-1,halfW=1.25) => {
        const dist = Math.hypot(bx-ax,bz-az)
        if (dist<1.2) return false
        const dx = (bx-ax)/dist, dz = (bz-az)/dist
        const nx = -dz, nz = dx
        // Dense sampling of both outer edges + center so no walkway corner can
        // ever cut across a tight corner apex or enter inside the barrier walls.
        const samples = Math.max(4,Math.ceil(dist/1.5))
        for (let k=0;k<=samples;k++) {
          const t = k/samples
          const cx = ax+(bx-ax)*t, cz = az+(bz-az)*t
          for (const sideOff of [-halfW,0,halfW]) {
            const sx = cx+nx*sideOff, sz = cz+nz*sideOff
            tmpPt.set(sx,0,sz)
            if (!dry(tmpPt,1.5) || !outsideTrack(sx,sz,.9)) return false
          }
          if (k===0 || k===samples) continue
          tmpPt.set(cx,0,cz)
          for (let m=0;m<towerSites.length;m++) {
            const site = towerSites[m]
            if ((site.p.x-bp.pos.x)**2+(site.p.z-bp.pos.z)**2<1) continue
            if (ignoreIdx>=0) {
              const other = ringData[ignoreIdx].bp.pos
              if ((site.p.x-other.x)**2+(site.p.z-other.z)**2<1) continue
            }
            if (site.p.distanceToSquared(tmpPt)<(site.r*.72)**2) return false
          }
        }
        return true
      }

      // 1) Connect every building ring to the nearest reachable ground-level street road.
      let bestRoad:{ex:number,ez:number,sx:number,sz:number,dist:number}|null = null
      for (const rd of cityRoads) {
        if (rd.isBridge) continue
        const rx = rd.bx-rd.ax, rz = rd.bz-rd.az
        const t = T.MathUtils.clamp(((bp.pos.x-rd.ax)*rx+(bp.pos.z-rd.az)*rz)/(rd.len*rd.len),0,1)
        const rxp = rd.ax+rx*t, rzp = rd.az+rz*t
        const dCenter = Math.hypot(bp.pos.x-rxp,bp.pos.z-rzp)
        const edgeDist = dCenter - rd.halfW
        if (edgeDist < .4 || edgeDist > 125) continue
        if (bestRoad && edgeDist >= bestRoad.dist) continue
        const ux = (bp.pos.x-rxp)/dCenter, uz = (bp.pos.z-rzp)/dCenter
        const ex = rxp + ux*(rd.halfW-.15)
        const ez = rzp + uz*(rd.halfW-.15)
        const start = exitRing(ringData[bIdx],ex,ez)
        if (!start) continue
        if (!pathClear(start.x,start.z,ex,ez)) continue
        bestRoad = {ex,ez,sx:start.x,sz:start.z,dist:edgeDist}
      }
      if (bestRoad) {
        addWalkwayRibbon(bestRoad.sx,bestRoad.sz,bestRoad.ex,bestRoad.ez,1.25)
      }

      // 2) Connect building rings to nearby neighboring buildings so blocks form a network.
      const candidates:{j:number,dist:number}[] = []
      for (let j=0;j<ringData.length;j++) {
        if (j===bIdx) continue
        const d = bp.pos.distanceTo(ringData[j].bp.pos)
        if (d<95) candidates.push({j,dist:d})
      }
      candidates.sort((a,b)=>a.dist-b.dist)
      let linked = 0
      for (const {j} of candidates) {
        if (linked>=2) break
        const key = bIdx<j ? `${bIdx}:${j}` : `${j}:${bIdx}`
        if (linkedPairs.has(key)) { linked++; continue }
        const other = ringData[j]
        const start = exitRing(ringData[bIdx],other.bp.pos.x,other.bp.pos.z)
        const end = exitRing(other,bp.pos.x,bp.pos.z)
        if (!start || !end) continue
        if (!pathClear(start.x,start.z,end.x,end.z,j,1.15)) continue
        linkedPairs.add(key)
        addWalkwayRibbon(start.x,start.z,end.x,end.z,1.15)
        linked++
      }

      // 3) If still isolated near the circuit, connect cleanly to the trackside perimeter wall.
      if (!bestRoad && !linked) {
        let nearD2 = 85*85, nearI = -1
        nearStations(bp.pos.x,bp.pos.z,85,i=>{
          const c = stations[i].center
          const d2 = (bp.pos.x-c.x)**2+(bp.pos.z-c.z)**2
          if (d2<nearD2) { nearD2=d2; nearI=i }
        })
        const dist = nearI>=0 ? Math.sqrt(nearD2) : 999
        if (nearI>=0 && dist>11 && dist<85) {
          const st = stations[nearI]
          const sideS = (bp.pos.x-st.center.x)*st.normal.x + (bp.pos.z-st.center.z)*st.normal.z >= 0 ? 1 : -1
          const wallR = wallDistance(nearI*length/segments,sideS) + 2.15
          const ex = st.center.x + st.normal.x*sideS*wallR
          const ez = st.center.z + st.normal.z*sideS*wallR
          const start = exitRing(ringData[bIdx],ex,ez)
          if (start && pathClear(start.x,start.z,ex,ez,-1,1.15)) {
            addWalkwayRibbon(start.x,start.z,ex,ez,1.15)
          }
        }
      }
    }

    // Place sidewalk trees & spread mixed groves evenly across the entire city map,
    // avoiding all roads, track, water, concrete rings, and walkways.
    for (const {pos,kind} of pendingSidewalkTrees) {
      if (await maybeYield()) { dispose(); return null }
      if (nearGrid(pos.x,pos.z)!==local) continue
      if (onBuildingRing(pos,2.2) || onWalkway(pos,2.6)) continue
      pos.y = groundHeight(pos.x,pos.z)
      addTree(pos,kind)
    }
    for (let gx=-1180;gx<=1420;gx+=68) {
      for (let gz=-1360;gz<=1400;gz+=68) {
        if (nearGrid(gx,gz)!==local) continue
        if (await maybeYield()) { dispose(); return null }
        const x = gx + (rand()-.5)*56
        const z = gz + (rand()-.5)*56
        const pos = new T.Vector3(x,0,z)
        if (nearLandmark(pos,7) || !clearPos(pos,19) || !dry(pos,6) || onCityRoad(pos,5.5)) continue
        if (onBuildingRing(pos,3.5) || onWalkway(pos,3.0)) continue
        pos.y = groundHeight(x,z)
        const palmBias = x>80 && z>195
        addTree(pos,pickTreeKind(palmBias))
        // Occasional small natural cluster in wide open parks/hills far from the track.
        if (rand()<.28 && clearPos(pos,55)) {
          const x2 = x + (rand()-.5)*22
          const z2 = z + (rand()-.5)*22
          const p2 = new T.Vector3(x2,0,z2)
          if (!nearLandmark(p2,7) && clearPos(p2,22) && dry(p2,6) && !onCityRoad(p2,5.5)
            && !onBuildingRing(p2,3.5) && !onWalkway(p2,3.0)) {
            p2.y = groundHeight(x2,z2)
            addTree(p2,pickTreeKind(palmBias))
          }
        }
      }
    }

    for (const {pos,count} of pendingRoadBushes) {
      if (nearGrid(pos.x,pos.z)!==local) continue
      if (onWalkway(pos,2.2) || onBuildingRing(pos,1.2)) continue
      addBushCluster(pos,count)
    }

    // Scatter additional bush clusters around trees in low-building parkland areas,
    // and tint the terrain mesh green where trees gather and buildings are sparse.
    for (const tp of treeSites) {
      if (await maybeYield()) { dispose(); return null }
      if (nearGrid(tp.x,tp.z)!==local) continue
      if (rand()>.28) continue
      let nearTowers = 0
      for (const site of towerSites) {
        if (site.p.distanceToSquared(tp)<62**2) nearTowers++
      }
      if (nearTowers>2) continue
      const bp = new T.Vector3(tp.x+(rand()-.5)*6, tp.y, tp.z+(rand()-.5)*6)
      if (!clearPos(bp,12.5) || !dry(bp,3.5) || onCityRoad(bp,2.0) || onWalkway(bp,2.3) || onBuildingRing(bp,1.2)) continue
      if (!towerSites.every(site=>site.p.distanceToSquared(bp)>(site.r+2.0)**2)) continue
      addBushCluster(bp,1+Math.floor(rand()*3))
    }
    const tColAttr = terrainGeo.attributes.color as T.BufferAttribute
    for (let i=0;i<tPos.count;i++) {
      if ((i & 63) === 0 && await maybeYield()) { dispose(); return null }
      const x = tPos.getX(i), z = tPos.getZ(i)
      if (nearGrid(x,z)!==local) continue
      const y = tPos.getY(i)+.045
      let buildingLoad = 0
      for (const site of towerSites) {
        const d2 = (x-site.p.x)**2+(z-site.p.z)**2
        if (d2<95**2) buildingLoad += Math.exp(-d2/(62*62))
      }
      let treeLoad = 0
      for (let k=0;k<treeSites.length;k+=2) {
        const tp = treeSites[k]
        const d2 = (x-tp.x)**2+(z-tp.z)**2
        if (d2<70**2) treeLoad += Math.exp(-d2/(42*42))
      }
      const urban = T.MathUtils.clamp(buildingLoad*.52,0,1)
      const green = T.MathUtils.clamp(1-urban*.72+treeLoad*.3,0,1)
      const shade = .86 + .22*T.MathUtils.clamp(y/12,0,1)
      tColAttr.setXYZ(
        i,
        shade*T.MathUtils.lerp(.98,.78,green),
        shade*T.MathUtils.lerp(.96,1.10,green),
        shade*T.MathUtils.lerp(1.02,.72,green),
      )
    }
    tColAttr.needsUpdate = true
    if (walkwayIndices.length) {
      const wg = new T.BufferGeometry()
      wg.setAttribute('position',new T.Float32BufferAttribute(walkwayVertices,3))
      wg.setIndex(walkwayIndices)
      wg.computeVertexNormals()
      scene.add(new T.Mesh(wg,walkwayMat))
      walkwayVertices.length = walkwayIndices.length = 0
    }
    if (!local) break
    if (!await flushBatches(localBatches)) { dispose(); return null }
    gridRendered = true
    await compileAsync()
    if (isDisposed()) { dispose(); return null }
    draw(0,initialPhase,0,0,0)
    onGridReady()
    await yieldSlice()
    if (isDisposed()) { dispose(); return null }
    strip(-8.15,8.15,asphalt,0,gridEnd,segments)
    scene.add(makeKerbs(paint,blue))
    strip(-shore.outer,-shore.inner,city.water,-.006,Math.ceil(shore.start*segments/length)-1,Math.floor(shore.end*segments/length),true)
    for (const side of [-1,1]) {
      for (let i=gridEnd;i<segments;i+=2) {
        if ((i & 63) === 0 && await maybeYield()) { dispose(); return null }
        buildBarrier(i,side)
      }
      for (let i=0;i<segments;i+=3) {
        const s=i*length/segments
        if (i>=gridEnd && i%24===0) buildLamp(i,side)
        const {x} = stations[i].center
        if (isCoast(s) && side===-1) {
          // Sailboats moored out in the open bay clear of the shoreline.
          if (i%72===0 && x>470) {
            block(paint,s,-67,.65,4,1.3,12)
            block(steel,s,-67,7,.14,14,.14)
            const sail = new T.BufferGeometry()
            sail.setAttribute('position',new T.Float32BufferAttribute([0,2,0,0,2,6,0,14,0,0,2,-1,0,12,-1,0,2,-5],3))
            const boat = new T.Mesh(sail,new T.MeshBasicMaterial({color:0xfff6de,side:T.DoubleSide}))
            boat.position.copy(at(s,-67))
            boat.rotation.y = heading(s)+.3
            scene.add(boat)
          }
        }
      }

    }
  }
  // Braking meter boards (200 / 150 / 100 / 50 m) cantilevered over the outside
  // edge of the track, above the catch fence and well below the 10 m floodlights.
  // The 100 m board uses a distinct bright blue background.
  const boardTextures = new Map<number,T.CanvasTexture>()
  const boardMats = new Map<number,T.MeshBasicMaterial>()
  const boardGeo = new T.BoxGeometry(2.05,1.02,.10)
  const gantryPostGeo = new T.BoxGeometry(.15,6.15,.15)
  const gantryArmGeo = new T.BoxGeometry(1,.14,.14)
  const boardHangerGeo = new T.BoxGeometry(.08,.36,.08)
  for (const {station,metres,side} of brakingBoards) {
    let mat = boardMats.get(metres)
    if (!mat) {
      const c = document.createElement('canvas')
      c.width = 256
      c.height = 140
      const ctx = c.getContext('2d')!
      const is100 = metres === 100
      ctx.fillStyle = is100 ? '#1868f2' : '#091529'
      ctx.fillRect(0,0,c.width,c.height)
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = is100 ? 12 : 10
      ctx.strokeRect(7,7,c.width-14,c.height-14)
      if (!is100) {
        ctx.fillStyle = '#1f64d8'
        ctx.fillRect(12,12,c.width-24,18)
      }
      ctx.fillStyle = '#ffffff'
      ctx.font = '900 88px Arial, Helvetica, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(String(metres),c.width/2,c.height/2+(is100?4:11))
      const tex = new T.CanvasTexture(c)
      tex.colorSpace = T.SRGBColorSpace
      tex.anisotropy = Math.min(8,renderer.capabilities.getMaxAnisotropy())
      boardTextures.set(metres,tex)
      mat = new T.MeshBasicMaterial({map:tex})
      boardMats.set(metres,mat)
    }
    const wall = wallDistance(station,side)
    const postX = side*(wall+.34)
    const boardX = side*(wall-1.35)
    const armLen = Math.abs(postX-boardX)+1.45
    const signGroup = new T.Group()
    signGroup.position.copy(at(station,0,0))
    signGroup.rotation.y = heading(station)
    // Vertical post anchored outside the barrier; cantilever reaches inward over the side of the track.
    const post = new T.Mesh(gantryPostGeo,steel)
    post.position.set(postX,3.05,0)
    signGroup.add(post)
    const arm = new T.Mesh(gantryArmGeo,steel)
    arm.scale.x = armLen
    arm.position.set((postX+boardX)*.5,6.05,0)
    signGroup.add(arm)
    // Hang the meter board above the 4.64 m catch fence and well below the 10 m track lights.
    const panel = new T.Mesh(boardGeo,[steel,steel,steel,steel,mat,steel])
    panel.position.set(boardX,5.42,.04)
    signGroup.add(panel)
    for (const hx of [-.65,.65]) {
      const hanger = new T.Mesh(boardHangerGeo,steel)
      hanger.position.set(boardX+hx,5.88,0)
      signGroup.add(hanger)
    }
    scene.add(signGroup)
  }

  // Straight-Mode (SM) activation lines across the asphalt + cantilevered SM boards
  // styled identically to the standard (non-100 m) braking meter boards.
  const smCanvas = document.createElement('canvas')
  smCanvas.width = 256
  smCanvas.height = 140
  const smCtx = smCanvas.getContext('2d')!
  smCtx.fillStyle = '#091529'
  smCtx.fillRect(0,0,smCanvas.width,smCanvas.height)
  smCtx.strokeStyle = '#ffffff'
  smCtx.lineWidth = 10
  smCtx.strokeRect(7,7,smCanvas.width-14,smCanvas.height-14)
  smCtx.fillStyle = '#1f64d8'
  smCtx.fillRect(12,12,smCanvas.width-24,18)
  smCtx.fillStyle = '#ffffff'
  smCtx.font = '900 88px Arial, Helvetica, sans-serif'
  smCtx.textAlign = 'center'
  smCtx.textBaseline = 'middle'
  smCtx.fillText('SM',smCanvas.width/2,smCanvas.height/2+11)
  const smTex = new T.CanvasTexture(smCanvas)
  smTex.colorSpace = T.SRGBColorSpace
  smTex.anisotropy = Math.min(8,renderer.capabilities.getMaxAnisotropy())
  const smBoardMat = new T.MeshBasicMaterial({map:smTex})
  const smLineMat = new T.MeshBasicMaterial({color:0x3aa0ff,side:T.DoubleSide})
  const smLineVerts:number[] = [], smLineInds:number[] = []
  const smEdgeVerts:number[] = [], smEdgeInds:number[] = []
  for (const {start,side} of straightZones) {
    const hw = roadHalfAt(start)
    // Transverse electric-blue SM line flanked by crisp white edges.
    addQuad(
      smLineVerts,smLineInds,
      at(start-.30,-hw,.017),at(start-.30,hw,.017),
      at(start+.30,hw,.017),at(start+.30,-hw,.017),
    )
    for (const off of [-.42,.30]) {
      addQuad(
        smEdgeVerts,smEdgeInds,
        at(start+off,-hw,.017),at(start+off,hw,.017),
        at(start+off+.12,hw,.017),at(start+off+.12,-hw,.017),
      )
    }
    // Cantilevered SM board overhanging the side of the track at the exact activation line.
    const wall = wallDistance(start,side)
    const postX = side*(wall+.34)
    const boardX = side*(wall-1.35)
    const armLen = Math.abs(postX-boardX)+1.45
    const signGroup = new T.Group()
    signGroup.position.copy(at(start,0,0))
    signGroup.rotation.y = heading(start)
    const post = new T.Mesh(gantryPostGeo,steel)
    post.position.set(postX,3.05,0)
    signGroup.add(post)
    const arm = new T.Mesh(gantryArmGeo,steel)
    arm.scale.x = armLen
    arm.position.set((postX+boardX)*.5,6.05,0)
    signGroup.add(arm)
    const panel = new T.Mesh(boardGeo,[steel,steel,steel,steel,smBoardMat,steel])
    panel.position.set(boardX,5.42,.04)
    signGroup.add(panel)
    for (const hx of [-.65,.65]) {
      const hanger = new T.Mesh(boardHangerGeo,steel)
      hanger.position.set(boardX+hx,5.88,0)
      signGroup.add(hanger)
    }
    scene.add(signGroup)
  }
  if (smLineInds.length) {
    const smGeo = new T.BufferGeometry()
    smGeo.setAttribute('position',new T.Float32BufferAttribute(smLineVerts,3))
    smGeo.setIndex(smLineInds)
    scene.add(new T.Mesh(smGeo,smLineMat))
  }
  if (smEdgeInds.length) {
    const smEGeo = new T.BufferGeometry()
    smEGeo.setAttribute('position',new T.Float32BufferAttribute(smEdgeVerts,3))
    smEGeo.setIndex(smEdgeInds)
    scene.add(new T.Mesh(smEGeo,checkWhiteMat))
  }

  if (!await flushBatches(distantBatches)) { dispose(); return null }

  function draw(dt:number,phase:number,rain:number,lineWater:number,standingWater:number,input?:DriveInput,elapsed=dt,weatherDt=dt,resetToken=0) {
    if (!!input !== !!driver || input?.reset || resetToken!==lastResetToken) {
      lastResetToken = resetToken
      distance = poleS
      launchSpeed = 0
      launching = true
      gridBlend = 1
      driver = input ? new Driver(poleS,poleLaneOffset,barriers) : undefined
      aero = new ActiveAero()
      stoppedTime = 0
      reported = false
      chaseScale = 1
      dnfItems = []
      dnfAnim = 0
      lap = 1
      lapTime = lastLap = elapsed = 0
      lapTimes = []
      sector = 0
      sectorStartTime = 0
      currentSectors = [null,null,null]
      sectorStates = ['active','none','none']
      lastLapSectors = [null,null,null]
      lastSectorStates = ['none','none','none']
      bestSectors = [null,null,null]
      lapSectors = []
      lapPace = targetLapPace = sampleLapPace()
      sectorPhase = Math.random()*Math.PI*2
      cornerPhase = Math.random()*Math.PI*2
      topSpeed = 0
      totalDistance = 0
      wallHits = 0
      hitCooldown = 0
      progress = poleS
      resetSuspension()
      damage.reset()
      weather.resetParticles()
      follow = createDrone(camera,distance)
      dt = 0
    }
    // As standing water lingers off-line after the groove dries, the car
    // continues easing back onto the full dry line and pushing harder.
    const carWet = T.MathUtils.lerp(lineWater,standingWater,.4)
    // Vary autopilot pace per lap and smoothly across sectors without changing manual driving.
    if (!driver && dt>0) {
      const progressNorm = progress/length
      const rawPace = targetLapPace
        + .004*Math.sin(progressNorm*Math.PI*2+sectorPhase)
        + .0025*Math.sin(progressNorm*Math.PI*6+cornerPhase)
      lapPace += (rawPace-lapPace)*(1-Math.exp(-dt/1.5))
    }
    const autoPace = driver ? 1 : lapPace
    // Standing start launch: accelerate briskly off the line until matching race pace.
    const targetSpeed = speedAt(distance,carWet)*autoPace
    const previous = distance
    let speed:number
    if (driver && input) {
      if (input.brake) {
        driver.straightMode = false
        driver.rearAeroOpen = false
      }
      driver.step(input,dt,carWet)
      distance = driver.station
      speed = driver.speed
    } else if (launching) {
      if (dt>0) {
        // Match the calibrated F1 dry launch curve (wet scales traction grip).
        const grip = 1-.28*carWet
        const launchCap = Math.min(16.2,10.2+.005*launchSpeed*launchSpeed)*grip
        const powerThrust = 930/Math.max(launchSpeed,10)
        const accel = Math.max(0,Math.min(launchCap,powerThrust)-(.55+.00105*launchSpeed*launchSpeed))
        launchSpeed += accel*dt
        if (launchSpeed >= targetSpeed) { launchSpeed = targetSpeed; launching = false }
      }
      speed = Math.min(launchSpeed, targetSpeed)
    } else {
      // Midpoint speed keeps braking distances consistent across frame rates.
      speed = speedAt(advance(distance,targetSpeed*dt/2,carWet),carWet)*autoPace
    }
    if (!driver && dt>0) distance = advance(distance,speed*dt,carWet)
    // Count wall time from lights out, even when waiting at the grid. Track
    // signed progress so reversing over the stripe cannot award another lap.
    const delta = distance-previous
    const travel = delta-length*Math.round(delta/length)
    progress += travel
    if (travel>0 && dt>0) totalDistance += travel
    if (dt>0 && speed>topSpeed) topSpeed = speed
    hitCooldown = Math.max(0,hitCooldown-dt)
    if (driver?.impact && driver.impact.severity>2 && hitCooldown<=0) {
      wallHits++
      hitCooldown = .35
    }
    if (!driver?.retired) lapTime += elapsed
    if (!driver?.retired && travel>0) {
      while (sector<2) {
        const split = startLineS+(lap-1)*length+(sector+1)*sectorLength
        if (progress<split) break
        const remainder = elapsed*(progress-split)/travel
        const splitAt = lapTime-remainder
        recordSector(sector,Math.max(0,splitAt-sectorStartTime))
        sectorStartTime = splitAt
        sector = (sector+1) as 0|1|2
      }
      const finish = startLineS+lap*length
      if (progress>=finish) {
        const remainder = elapsed*(progress-finish)/travel
        const finishedLapTime = lapTime-remainder
        recordSector(2,Math.max(0,finishedLapTime-sectorStartTime))
        lastLap = finishedLapTime
        lapTimes.push(lastLap)
        lapSectors.push([...currentSectors] as SectorTriple)
        lastLapSectors = [...currentSectors] as SectorTriple
        lastSectorStates = [...sectorStates] as SectorStateTriple
        currentSectors = [null,null,null]
        sectorStates = ['active','none','none']
        sectorStartTime = 0
        sector = 0
        lapTime = remainder
        lap++
        if (!driver) {
          targetLapPace = sampleLapPace()
          sectorPhase = Math.random()*Math.PI*2
          cornerPhase = Math.random()*Math.PI*2
        }
      }
    }
    const target = driver ? point(distance).setX(driver.position.x).setZ(driver.position.y) : positionAt(distance,carWet)
    if (!driver && gridBlend>0) {
      const rawMoved = (distance-poleS+length)%length
      const moved = rawMoved > length*.5 ? 0 : rawMoved
      gridBlend = moved>120 ? 0 : 1 - T.MathUtils.smootherstep(moved,0,120)
      const gridPos = at(distance,poleLaneOffset,0)
      target.lerp(gridPos,gridBlend)
    }
    car.position.copy(target)
    const trackYaw = heading(distance)
    const yaw = driver ? -driver.yaw : trackYaw
    const direction = driver ? new T.Vector3(-Math.sin(yaw),0,-Math.cos(yaw)) : carHeading(distance,carWet)
    const lineYaw = Math.atan2(-direction.x,-direction.z)
    car.rotation.y = driver ? yaw : T.MathUtils.lerp(lineYaw,trackYaw,gridBlend)
    car.rotation.x = pitchAt(distance)
    const steering = driver ? driver.wheelAngle
      : -Math.atan(3.4*carHeading(distance-2,carWet).cross(carHeading(distance+2,carWet)).y/4)
    const impact = updateSuspension(distance,(driver?.rollingSpeed ?? speed)*dt,dt,carWet,steering,driver && {target,direction,speed})
    const debrisDt = reported ? Math.min(elapsed,.05) : dt
    const damageState = damage.update(debrisDt,target,driver?.contacts,driver?.retired ? speed : undefined)
    if (driver) driver.applyDamage(damageState)

    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (!width || !height) return

    let triggeredDnf:DamageItem[] | undefined
    if (driver && !reported) {
      stoppedTime = driver.stopped ? stoppedTime+dt : 0
      if (stoppedTime>=.45) {
        reported = true
        dnfItems = damage.items()
        triggeredDnf = dnfItems
        dnfAnim = 0
        dnfStartPos.copy(camera.position)
        dnfStartLook.copy(camLook)
        dnfStartFov = camera.fov
        planDnfCamera(distance,target,yaw,dnfItems,width,height)
      }
    }

    // Keep the wings visible on portrait displays; zoom smoothly on DNF.
    const driveFov = driver ? T.MathUtils.clamp(2*Math.atan(.33*height/width)*180/Math.PI,40,100) : 40
    if (driver && reported) {
      // Smooth glide from the chase camera to the zoomed DNF angle, wall-clamped every frame.
      dnfAnim = Math.min(1,dnfAnim+Math.min(elapsed,.05)/dnfDuration)
      const k = 1-(1-dnfAnim)**3
      const fov = T.MathUtils.lerp(dnfStartFov,dnfEndFov,k)
      if (camera.aspect !== width / height || Math.abs(camera.fov - fov) > .01) {
        camera.fov = fov
        camera.aspect = width / height
        camera.updateProjectionMatrix()
      }
      const rawX = T.MathUtils.lerp(dnfStartPos.x,dnfEndPos.x,k)
      const rawY = T.MathUtils.lerp(dnfStartPos.y,dnfEndPos.y,k)
      const rawZ = T.MathUtils.lerp(dnfStartPos.z,dnfEndPos.z,k)
      carPivot2.set(target.x,target.z)
      camDesired2.set(rawX,rawZ)
      const clipped = barriers.clipCamera(distance,carPivot2,camDesired2,.45)
      const lift = (1-clipped.t)*1.4
      camera.position.set(clipped.point.x,Math.max(target.y+1.15,rawY+lift),clipped.point.y)
      camLook.lerpVectors(dnfStartLook,dnfEndLook,k)
      camera.lookAt(camLook)
    } else {
      if (camera.aspect !== width / height || camera.fov !== driveFov) {
        camera.fov = driveFov
        camera.aspect = width / height
        camera.updateProjectionMatrix()
      }
      if (driver) {
        // Horizontal chase boom follows car yaw without pitching into asphalt.
        const sinY = Math.sin(yaw), cosY = Math.cos(yaw)
        const boomDist = 8.6
        const desiredX = target.x + sinY*boomDist
        const desiredZ = target.z + cosY*boomDist
        carPivot2.set(target.x,target.z)
        camDesired2.set(desiredX,desiredZ)
        const clipped = barriers.clipCamera(distance,carPivot2,camDesired2,.6)
        // Pull in immediately to avoid clipping walls; ease back out smoothly once clear.
        if (clipped.t < chaseScale) {
          chaseScale = clipped.t
        } else if (dt>0) {
          chaseScale = T.MathUtils.lerp(chaseScale,clipped.t,1-Math.exp(-dt*5))
        }
        const useT = Math.min(clipped.t,chaseScale)
        const camX = target.x + (desiredX-target.x)*useT
        const camZ = target.z + (desiredZ-target.z)*useT
        const camY = target.y + 3.25 + (1-useT)*2.15
        camera.position.set(camX,camY,camZ)
        const lookAhead = 2.0*(.45+.55*useT)
        camLook.set(target.x-sinY*lookAhead,target.y+.85,target.z-cosY*lookAhead)
        camera.lookAt(camLook)
      } else follow(distance,dt,carWet)
    }
    const pixels=height*Math.min(window.devicePixelRatio,2)/(2*Math.tan(camera.fov*Math.PI/360))
    const flash=weather.update(dt,rain,lineWater,standingWater,carWet,phase,distance,speed,impact,target,direction,camera,pixels,driver?.impact,weatherDt)
    setWeather(lineWater,flash)
    const braking = input ? input.brake>0 : !launching && speedAt(distance+3,carWet)<speedAt(distance,carWet)-.05
    const straight = aero.update(distance,braking,travel>=0)
    // In rain/wet conditions only the front wing enters straight mode; the rear wing stays closed.
    const rearStraight = straight && rain <= .005 && lineWater <= .25
    if (driver) {
      driver.straightMode = straight
      driver.rearAeroOpen = rearStraight
    }
    setAero(straight ? 1 : 0,dt,rearStraight ? 1 : 0)
    const twilight = Math.min(1,phase*3,(1-phase)*3)
    fog.color.copy(day).lerp(night,phase).lerp(dusk,twilight)
    fog.far=330-165*rain
    fog.color.multiplyScalar(1-.38*rain)
    sky(camera,sun,fog,phase,rain)
    city.update(phase)
    grass.color.setHex(0x4c8a62).lerp(darkGrass,phase)
    islandGrass.color.setHex(0x3e8855).lerp(darkGrass,phase)
    concrete.color.setHex(0x778392).multiplyScalar(1-.62*phase)
    plazaMat.color.setHex(0xaab4c0).multiplyScalar(1-.58*phase)
    plazaCurbMat.color.setHex(0x84909e).multiplyScalar(1-.6*phase)
    walkwayMat.color.setHex(0xb2bcc8).multiplyScalar(1-.58*phase)
    archMats.forEach((mat,i)=>mat.color.setHex(archColors[i]).multiplyScalar(1-.48*phase))
    archSoftMats.forEach((mat,i)=>mat.color.setHex(archSoftColors[i]).multiplyScalar(1-.38*phase))
    asphalt.color.setHex(0x6b7587).lerp(darkRoad,phase)
    streetMat.color.setHex(0x6b7587).lerp(darkStreet,phase)
    streetLine.color.setHex(0xedf3fa).multiplyScalar(1-.34*phase)
    streetAmber.color.setHex(0xf2b92e).multiplyScalar(1-.34*phase)
    checkWhiteMat.color.setHex(0xffffff).multiplyScalar(1-.25*phase)
    checkBlackMat.color.setHex(0x030406)
    lamp.color.setHex(0x647891).lerp(lit,T.MathUtils.smoothstep(phase,.48,.9))
    cityLamp.color.setHex(0x4b5666).lerp(dimCityLit,T.MathUtils.smoothstep(phase,.45,.92))
    cityGlow.opacity=.065*T.MathUtils.smoothstep(phase,.46,.94)
    lighting.update(distance,phase,lineWater,standingWater)
    glow.opacity=.045*T.MathUtils.smoothstep(phase,.46,.94)
    paint.color.setHex(0xe9f6ff).multiplyScalar(1-.44*phase)
    blue.color.setHex(0x205fc0).multiplyScalar(1-.45*phase)
    trees.color.setHex(0x347e69).multiplyScalar(1-.8*phase)
    palm.color.setHex(0x2f8a6e).multiplyScalar(1-.8*phase)
    pine.color.setHex(0x1f5f54).multiplyScalar(1-.8*phase)
    shrub.color.setHex(0x2d8650).multiplyScalar(1-.8*phase)
    vergeMat.color.setHex(0x3e8855).lerp(darkGrass,phase)
    sun.intensity=(2.2-phase*.9)*(1-.48*rain)
    ambient.intensity=1.85-phase*.45
    // Resizing clears WebGL. Only change the buffer immediately before painting it.
    const ratio = Math.min(window.devicePixelRatio, 2)
    if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio)) {
      renderer.setDrawingBufferSize(width, height, ratio)
    }
    renderer.render(scene,camera)
    const markers = reported ? projectMarkers(dnfItems,width,height) : undefined
    const animating = reported && (dnfAnim<1 || damage.hasMovingDebris())
    return {
      speed,
      rollingSpeed:driver?.rollingSpeed ?? speed,
      damageCost:driver?.damageCost ?? 0,
      retired:driver?.retired ?? false,
      lap,lapTime,lastLap,
      bestLap:lapTimes.length ? Math.min(...lapTimes) : null,
      sector,
      sectorElapsed:Math.max(0,lapTime-sectorStartTime),
      sectors:[...currentSectors] as SectorTriple,
      sectorStates:[...sectorStates] as SectorStateTriple,
      lastSectors:[...lastLapSectors] as SectorTriple,
      lastSectorStates:[...lastSectorStates] as SectorStateTriple,
      dnf:triggeredDnf,
      markers,
      animating,
    }
  }
  function dispose() {
    const resources = new Set<T.BufferGeometry|T.Material>()
    scene.traverse(node=>{
      if (node instanceof T.Mesh || node instanceof T.Points || node instanceof T.LineSegments) {
        resources.add(node.geometry)
        if (Array.isArray(node.material)) node.material.forEach(mat=>resources.add(mat))
        else resources.add(node.material)
        if (node instanceof T.InstancedMesh) node.dispose()
      }
    })
    resources.forEach(resource=>resource.dispose())
    boardTextures.forEach(tex=>tex.dispose())
    smTex.dispose()
    fenceTex.dispose()
    renderer.dispose()
  }
  function compile() {
    renderer.compile(scene,camera)
  }
  async function compileAsync() {
    await renderer.compileAsync(scene,camera)
  }
  function warmup(phase:number) {
    renderer.compile(scene,camera)
    draw(0,phase,0,0,0)
    draw(0,phase,0,0,0)
  }
  function getStats() {
    return {
      mode: (driver ? 'Drive' : 'Auto') as 'Drive' | 'Auto',
      lap,
      lapTime,
      laps: [...lapTimes],
      bestLap: lapTimes.length ? Math.min(...lapTimes) : null,
      bestSectors: [...bestSectors] as SectorTriple,
      lapSectors: lapSectors.map(s=>[...s] as SectorTriple),
      currentSectors: [...currentSectors] as SectorTriple,
      topSpeedKmh: topSpeed*3.6,
      distanceKm: totalDistance/1000,
      damageCost: driver?.damageCost ?? 0,
      damageItems: damage.items(),
      wallHits,
    }
  }
  return {draw,getStats,compile,compileAsync,warmup,dispose}
}
