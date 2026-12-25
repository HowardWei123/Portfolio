import * as T from 'three'
import { makeCar } from './raceCar'

import {length,point,right,at,heading,positionAt,carHeading,speedAt,advance,pitchAt,straightAero,crossover,hairpins} from './raceRoute'
import {makeKerbs,wallDistance} from './raceKerbs'
import { createSky } from './raceSky'

import { streetLights } from './streetLights'

import { createDrone } from './raceDrone'
import { raceLighting } from './raceLighting'
import { createWeather } from './raceWeather'

export function createCircuit(canvas: HTMLCanvasElement) {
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
  const {car,updateSuspension,setWeather,setAero} = makeCar(lighting.paint)
  scene.add(car)

  const underpasses = [990,3280]
  const overpasses = [240,1680,5540]
  const nearSpan = (s:number,center:number,pad:number) =>
    Math.min(Math.abs(s-center),length-Math.abs(s-center))<pad
  const nearUnderpass = (s:number,pad=16) =>
    underpasses.some(u=>nearSpan(s,u,pad)) || nearSpan(s,crossover.over,34)
  const grass = new T.MeshBasicMaterial({vertexColors:true})
  const {asphalt} = lighting
  const paint = new T.MeshBasicMaterial({color:0xe9f6ff})
  const blue = new T.MeshBasicMaterial({color:0x205fc0})
  const steel = new T.MeshBasicMaterial({color:0x354560})
  const concrete = new T.MeshPhongMaterial({color:0x778392,shininess:12})
  const islandGrass = new T.MeshBasicMaterial({color:0x3e8855})
  const lamp = new T.MeshBasicMaterial()
  const segments = Math.ceil(length/4)*2
  const stations = Array.from({length:segments+1},(_,i)=>{
    const s = length*i/segments
    return {center:point(s),normal:right(s)}
  })
  // Track surface strips follow road elevation.
  function strip(a:number,b:number,material:T.Material,y:number,from=0,to=length,flat=false) {
    const vertices:number[] = [], triangles:number[] = []
    const lineOffsets:number[] = []
    const roadUVs:number[] = []
    stations.forEach(({center,normal},i)=>{
      const s = i*length/segments
      const line = material===asphalt ? positionAt(s,0).sub(center).dot(normal) : 0
      const baseY = flat ? y : center.y+y
      for (const offset of [a,b]) {
        vertices.push(center.x+normal.x*offset,baseY,center.z+normal.z*offset)
        if(material===asphalt) {
          lineOffsets.push(offset-line)
          roadUVs.push(s,offset)
        }
      }
      if (!i || s < from || s > to) return
      const j = i*2
      triangles.push(j-2,j-1,j,j,j-1,j+1)
    })
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
    if(lineOffsets.length) geometry.setAttribute('lineOffset',new T.Float32BufferAttribute(lineOffsets,1))
    if(roadUVs.length) geometry.setAttribute('roadUV',new T.Float32BufferAttribute(roadUVs,2))
    geometry.setIndex(triangles)
    scene.add(new T.Mesh(geometry,material))
  }
  strip(-8.15,8.15,asphalt,0)
  // Gently sloped verge/embankment connecting elevated track sections to ground.
  const groundAt = (offset:number,elev:number) => {
    const d = Math.abs(offset)
    if (d<=8.1) return elev
    if (d>=42) return 0
    return elev*(1-(d-8.1)/(42-8.1))
  }
  const embankment = (inner:number,outer:number) => {
    const vertices:number[] = [], triangles:number[] = [], colors:number[] = []
    stations.forEach(({center,normal},i)=>{
      vertices.push(center.x+normal.x*inner,center.y-.045,center.z+normal.z*inner)
      vertices.push(center.x+normal.x*outer,-.042,center.z+normal.z*outer)
      colors.push(.72,1.04,.68, .82,1.12,.76)
      if (!i) return
      const s = i*length/segments
      // Leave open gaps beneath elevated track viaduct underpasses.
      if (nearUnderpass(s,15)) return
      const j = i*2
      if (outer>inner) triangles.push(j-2,j-1,j,j,j-1,j+1)
      else triangles.push(j-2,j,j-1,j-1,j,j+1)
    })
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
    geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    geometry.setIndex(triangles)
    scene.add(new T.Mesh(geometry,grass))
  }
  embankment(8.1,42)
  embankment(-8.1,-42)
  scene.add(makeKerbs(paint,blue))

  // Reserve the complete shoreline, including the end caps. The water and
  // footprint tests use the same cross sections, not a building's nearest bend.
  const shore = {start:1900,end:2640,inner:15,outer:125}
  strip(-shore.outer,-shore.inner,city.water,-.01,shore.start,shore.end,true)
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
  const batches = new Map<T.Material,{matrices:T.Matrix4[],colors?:T.Color[]}>()
  const pushInstance = (mat:T.Material,matrix:T.Matrix4,tint?:T.Color) => {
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
  const clearPos = (pos:T.Vector3,r:number) =>
    stations.every(({center}) => center.distanceToSquared(pos) > r*r)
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
  // Elevated pedestrian crossings.
  for (const s of [82,417,length-400]) {
    for (const side of [-1,1]) block(steel,s,side*16,5,1,10,4)
    block(steel,s,0,9,35,2.6,4)
    block(city.cyan,s,0,8,35,.18,4.1)
    block(city.gold,s,0,10,35,.18,4.1)
    for(let x=-16;x<=16;x+=2) block(paint,s,x,9,.14,2,4.1)
  }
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
  const streetLine = new T.MeshBasicMaterial({color:0xc9d7e6,transparent:true,opacity:.56,side:T.DoubleSide})
  const streetAmber = new T.MeshBasicMaterial({color:0xd1b96d,transparent:true,opacity:.54,side:T.DoubleSide})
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

  // Real-world inspired multi-district city road grid: streets cut across the
  // city at distinct angles per district (never hugging parallel to the track),
  // extending underneath the temporary walls and across the circuit itself.
  type CityRoad = {
    ax:number, az:number, bx:number, bz:number,
    dx:number, dz:number, nx:number, nz:number,
    len:number, halfW:number, isAmber:boolean,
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
        const offsets = isAmber ? [-halfW*.5,halfW*.5] : [-halfW*.35,0,halfW*.35]
        for (const off of offsets) {
          if (isAmber && halfW<5.5 && off!==0) continue
          addQuad(
            dashVertices,dashIndices,
            new T.Vector3(ax+dx*d+nx*(off-.06),-.009,az+dz*d+nz*(off-.06)),
            new T.Vector3(ax+dx*d+nx*(off+.06),-.009,az+dz*d+nz*(off+.06)),
            new T.Vector3(ax+dx*d1+nx*(off+.06),-.009,az+dz*d1+nz*(off+.06)),
            new T.Vector3(ax+dx*d1+nx*(off-.06),-.009,az+dz*d1+nz*(off-.06)),
          )
        }
      }
      segStart = null
    }
    for (let t=-totalLen/2;t<=totalLen/2;t+=chunk) {
      tmpPt.set(cx+dx*t,0,cz+dz*t)
      const ok = dry(tmpPt,halfW+2) && !nearLandmark(tmpPt,halfW+2)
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
  const cityLamp = new T.MeshBasicMaterial()
  const cityGlow = new T.MeshBasicMaterial({
    color:0xffd89c,transparent:true,depthWrite:false,blending:T.AdditiveBlending,opacity:0,
  })
  const crossingRanges:{s:number,halfLen:number}[] = []
  const crossings:{px:number,pz:number,halfW:number}[] = []
  for (const rd of cityRoads) {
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
      if (c.y>1.2 || nearUnderpass(crossS,22)) continue
      crossings.push({px,pz,halfW:rd.halfW})
      const boxHalf = Math.min(rd.halfW+3.5,10)
      crossingRanges.push({s:crossS,halfLen:boxHalf})
      const yMark = c.y+.016
      // Zebra crosswalks & stop bars aligned precisely to the refined crossing station.
      for (const sSide of [-1,1]) {
        const sc = (crossS + sSide*(boxHalf-1.2) + length) % length
        for (let x=-5.6;x<=5.6;x+=1.0) {
          addQuad(
            dashVertices,dashIndices,
            at(sc-.75,x-.22,.016),at(sc-.75,x+.22,.016),
            at(sc+.75,x+.22,.016),at(sc+.75,x-.22,.016),
          )
        }
        const sb = (crossS + sSide*(boxHalf+1.1) + length) % length
        addQuad(
          dashVertices,dashIndices,
          at(sb-.22,-6.0,.016),at(sb-.22,6.0,.016),
          at(sb+.22,6.0,.016),at(sb+.22,-6.0,.016),
        )
      }
      // Cross-street crosswalks & phase-locked continuation markings running under both walls.
      const dCross = (px-rd.ax)*rd.dx + (pz-rd.az)*rd.dz
      for (const endS of [-1,1]) {
        const bStart = 7.45
        const bEnd = 26
        const ax = px+rd.dx*endS*bStart, az = pz+rd.dz*endS*bStart
        const bx = px+rd.dx*endS*bEnd, bz = pz+rd.dz*endS*bEnd
        // Zebra stripes right outside each barrier wall.
        for (let x=-rd.halfW+.7;x<=rd.halfW-.7;x+=1.05) {
          const cxw = px+rd.dx*endS*8.9+rd.nx*x, czw = pz+rd.dz*endS*8.9+rd.nz*x
          addQuad(
            dashVertices,dashIndices,
            new T.Vector3(cxw-rd.dx*.75-rd.nx*.22,yMark,czw-rd.dz*.75-rd.nz*.22),
            new T.Vector3(cxw-rd.dx*.75+rd.nx*.22,yMark,czw-rd.dz*.75+rd.nz*.22),
            new T.Vector3(cxw+rd.dx*.75+rd.nx*.22,yMark,czw+rd.dz*.75+rd.nz*.22),
            new T.Vector3(cxw+rd.dx*.75-rd.nx*.22,yMark,czw+rd.dz*.75-rd.nz*.22),
          )
        }
        // Stop bar outside each crosswalk.
        const sxw = px+rd.dx*endS*10.7, szw = pz+rd.dz*endS*10.7
        addQuad(
          dashVertices,dashIndices,
          new T.Vector3(sxw-rd.dx*.2-rd.nx*(rd.halfW-.35),yMark,szw-rd.dz*.2-rd.nz*(rd.halfW-.35)),
          new T.Vector3(sxw-rd.dx*.2+rd.nx*(rd.halfW-.35),yMark,szw-rd.dz*.2+rd.nz*(rd.halfW-.35)),
          new T.Vector3(sxw+rd.dx*.2+rd.nx*(rd.halfW-.35),yMark,szw+rd.dz*.2+rd.nz*(rd.halfW-.35)),
          new T.Vector3(sxw+rd.dx*.2-rd.nx*(rd.halfW-.35),yMark,szw+rd.dz*.2-rd.nz*(rd.halfW-.35)),
        )
        // Cross-street center & edge lines continuing out into the city.
        if (rd.isAmber) {
          for (const off of [-.17,.17]) {
            addQuad(
              amberVertices,amberIndices,
              new T.Vector3(ax+rd.dx*endS*3.8+rd.nx*(off-.055),yMark,az+rd.dz*endS*3.8+rd.nz*(off-.055)),
              new T.Vector3(ax+rd.dx*endS*3.8+rd.nx*(off+.055),yMark,az+rd.dz*endS*3.8+rd.nz*(off+.055)),
              new T.Vector3(bx+rd.nx*(off+.055),yMark,bz+rd.nz*(off+.055)),
              new T.Vector3(bx+rd.nx*(off-.055),yMark,bz+rd.nz*(off-.055)),
            )
          }
        }
        // Phase-locked dashed lane lines matching pushCityRoad's exact (4 + 9n) spacing.
        const dashOffsets = rd.isAmber ? [-rd.halfW*.5,rd.halfW*.5] : [-rd.halfW*.35,0,rd.halfW*.35]
        const segA = Math.min(dCross+endS*11.2, dCross+endS*bEnd)
        const segB = Math.max(dCross+endS*11.2, dCross+endS*bEnd)
        const firstDash = 4 + Math.ceil((segA-4)/9)*9
        for (let d=firstDash; d<=segB; d+=9) {
          const d1 = Math.min(segB,d+3.4)
          if (d1-d<.4) continue
          for (const off of dashOffsets) {
            if (rd.isAmber && rd.halfW<5.5 && off!==0) continue
            addQuad(
              dashVertices,dashIndices,
              new T.Vector3(rd.ax+rd.dx*d+rd.nx*(off-.06),yMark,rd.az+rd.dz*d+rd.nz*(off-.06)),
              new T.Vector3(rd.ax+rd.dx*d+rd.nx*(off+.06),yMark,rd.az+rd.dz*d+rd.nz*(off+.06)),
              new T.Vector3(rd.ax+rd.dx*d1+rd.nx*(off+.06),yMark,rd.az+rd.dz*d1+rd.nz*(off+.06)),
              new T.Vector3(rd.ax+rd.dx*d1+rd.nx*(off-.06),yMark,rd.az+rd.dz*d1+rd.nz*(off-.06)),
            )
          }
        }
        for (const sideS of [-1,1]) {
          const eo = sideS*(rd.halfW-.35)
          addQuad(
            dashVertices,dashIndices,
            new T.Vector3(ax+rd.nx*(eo-.065),yMark,az+rd.nz*(eo-.065)),
            new T.Vector3(ax+rd.nx*(eo+.065),yMark,az+rd.nz*(eo+.065)),
            new T.Vector3(bx+rd.nx*(eo+.065),yMark,bz+rd.nz*(eo+.065)),
            new T.Vector3(bx+rd.nx*(eo-.065),yMark,bz+rd.nz*(eo-.065)),
          )
        }
      }
      // Faint dotted guide lines inside the intersection box locked to mod(rs, 9.0)
      // so the track's own dashed lanes continue seamlessly straight across.
      const iStart = crossS - boxHalf + 1.8
      const iEnd = crossS + boxHalf - 1.8
      const firstTrackDash = Math.ceil(iStart/9)*9
      for (let sd=firstTrackDash; sd<=iEnd; sd+=9) {
        const s1 = Math.min(iEnd, sd+3.0)
        if (s1-sd<.5) continue
        for (const lx of [-3.25, 3.25]) {
          addQuad(
            dashVertices,dashIndices,
            at(sd,lx-.05,.016),at(sd,lx+.05,.016),
            at(s1,lx+.05,.016),at(s1,lx-.05,.016),
          )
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
    // Concrete viaduct deck slab & coping girders under the asphalt.
    const deck = new T.Mesh(new T.BoxGeometry(deckW,.95,deckLen),concrete)
    deck.position.set(c.x,c.y-.52,c.z)
    deck.rotation.y = heading(s)
    scene.add(deck)
    for (const sideX of [-8.3,8.3]) {
      const beamG = new T.Mesh(new T.BoxGeometry(.45,1.25,deckLen+2),concrete)
      beamG.position.set(c.x+n.x*sideX,c.y-.15,c.z+n.z*sideX)
      beamG.rotation.y = heading(s)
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

  // Build elevated road OVERPASSES on low, water-free sections with lane
  // markings on top, railings, dimmer streetlamps, sloping ramps, and
  // continuing ground-level city roads extending out both sides.
  for (const s of overpasses) {
    const c = point(s), n = right(s)
    const spanW = 12.8, spanHalf = 19, rampLen = 58
    const leftTest = new T.Vector3(c.x-n.x*55,0,c.z-n.z*55)
    const rightTest = new T.Vector3(c.x+n.x*55,0,c.z+n.z*55)
    if (!dry(leftTest,35) || !dry(rightTest,35)) continue
    const deckY = c.y + 7.1
    const ang = Math.atan2(n.z,n.x)
    const bridge = new T.Group()
    bridge.position.set(c.x,deckY,c.z)
    bridge.rotation.y = heading(s)
    bridge.add(new T.Mesh(new T.BoxGeometry(spanHalf*2,.95,spanW),concrete))
    const roadTop = new T.Mesh(new T.BoxGeometry(spanHalf*2,.08,spanW-1.2),streetMat)
    roadTop.position.y = .51
    bridge.add(roadTop)
    // Double amber centerline + dashed white edge lines on top of the bridge.
    for (const dz of [-.17,.17]) {
      const line = new T.Mesh(new T.BoxGeometry(spanHalf*2,.03,.11),streetAmber)
      line.position.set(0,.56,dz)
      bridge.add(line)
    }
    for (const dz of [-spanW/2+1.0,spanW/2-1.0]) {
      const edge = new T.Mesh(new T.BoxGeometry(spanHalf*2,.03,.12),streetLine)
      edge.position.set(0,.56,dz)
      bridge.add(edge)
    }
    // Parapet walls & slim bridge rails + dimmer streetlamps.
    for (const sideZ of [-spanW/2+.3,spanW/2-.3]) {
      const parapet = new T.Mesh(new T.BoxGeometry(spanHalf*2,1.15,.55),concrete)
      parapet.position.set(0,.9,sideZ)
      bridge.add(parapet)
      for (const lx of [-12,0,12]) {
        const pole = new T.Mesh(new T.BoxGeometry(.14,4.2,.14),steel)
        pole.position.set(lx,3.4,sideZ)
        bridge.add(pole)
        const head = new T.Mesh(new T.BoxGeometry(.7,.2,.35),cityLamp)
        head.position.set(lx,5.5,sideZ*.88)
        bridge.add(head)
      }
    }
    // Bridge piers grounded neatly outside the catch fences.
    for (const sideX of [-13.5,13.5]) {
      const ph = deckY+.5
      const pier = new T.Mesh(new T.BoxGeometry(1.5,ph,spanW-2.4),concrete)
      pier.position.set(sideX,-ph/2,0)
      bridge.add(pier)
    }
    // Sloping concrete approach ramps descending cleanly to ground level.
    for (const dir of [-1,1]) {
      const rSlope = Math.atan2(deckY,rampLen)
      const rLen = Math.hypot(rampLen,deckY)
      const ramp = new T.Mesh(new T.BoxGeometry(rLen,.95,spanW),concrete)
      ramp.position.set(dir*(spanHalf+rampLen/2),deckY/2-.45,0)
      ramp.rotation.z = -dir*rSlope
      bridge.add(ramp)
      const rampTop = new T.Mesh(new T.BoxGeometry(rLen,.08,spanW-1.2),streetMat)
      rampTop.position.set(dir*(spanHalf+rampLen/2),deckY/2+.06,0)
      rampTop.rotation.z = -dir*rSlope
      bridge.add(rampTop)
      for (const dz of [-.17,.17]) {
        const rLine = new T.Mesh(new T.BoxGeometry(rLen,.03,.11),streetAmber)
        rLine.position.set(dir*(spanHalf+rampLen/2),deckY/2+.11,dz)
        rLine.rotation.z = -dir*rSlope
        bridge.add(rLine)
      }
      // Continue the road straight out beyond each ramp so it connects to the city.
      const extLen = 110
      const extStart = spanHalf + rampLen + extLen/2
      pushCityRoad(c.x+n.x*dir*extStart,c.z+n.z*dir*extStart,ang,extLen,spanW/2-.6,true)
    }
    scene.add(bridge)
    // Reserve the bridge footprint so no trees/buildings poke through the ramps.
    cityRoads.push({
      ax:c.x-n.x*(spanHalf+rampLen),az:c.z-n.z*(spanHalf+rampLen),
      bx:c.x+n.x*(spanHalf+rampLen),bz:c.z+n.z*(spanHalf+rampLen),
      dx:Math.cos(ang),dz:Math.sin(ang),nx:-Math.sin(ang),nz:Math.cos(ang),
      len:(spanHalf+rampLen)*2,halfW:spanW/2+2,isAmber:false,
    })
  }

  // Iconic Suzuka-style figure-8 crossover bridge: upper track sweeps over
  // the lower straight with concrete deck, side girders, and outer piers.
  {
    const cOver = point(crossover.over), nOver = right(crossover.over)
    const cUnder = point(crossover.under), nUnder = right(crossover.under)
    const deckW = 16.6, deckLen = 68
    const deck = new T.Mesh(new T.BoxGeometry(deckW,.95,deckLen),concrete)
    deck.position.set(cOver.x,cOver.y-.52,cOver.z)
    deck.rotation.y = heading(crossover.over)
    scene.add(deck)
    for (const sideX of [-8.4,8.4]) {
      const girder = new T.Mesh(new T.BoxGeometry(.48,1.35,deckLen+2),concrete)
      girder.position.set(cOver.x+nOver.x*sideX,cOver.y-.18,cOver.z+nOver.z*sideX)
      girder.rotation.y = heading(crossover.over)
      scene.add(girder)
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
  }

  // Build hairpin ROUNDABOUT islands using the exact circular arc center and
  // radius from raceRoute so islands, curbs, and radiating streets align
  // concentrically with both the track and the surrounding city roads.
  for (const hp of hairpins) {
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
        addQuad(
          amberVertices,amberIndices,
          new T.Vector3(ax+nx*(off-.055),cy-.004,az+nz*(off-.055)),
          new T.Vector3(ax+nx*(off+.055),cy-.004,az+nz*(off+.055)),
          new T.Vector3(bx+nx*(off+.055),-.009,bz+nz*(off+.055)),
          new T.Vector3(bx+nx*(off-.055),-.009,bz+nz*(off-.055)),
        )
      }
      for (let d=4;d<stubLen-4;d+=9) {
        const d1 = Math.min(stubLen-2,d+3.4)
        const t0 = d/stubLen, t1 = d1/stubLen
        const y0 = T.MathUtils.lerp(cy-.004,-.009,t0)
        const y1 = T.MathUtils.lerp(cy-.004,-.009,t1)
        for (const off of [-hw*.5,hw*.5]) {
          addQuad(
            dashVertices,dashIndices,
            new T.Vector3(ax+dir.x*d+nx*(off-.06),y0,az+dir.z*d+nz*(off-.06)),
            new T.Vector3(ax+dir.x*d+nx*(off+.06),y0,az+dir.z*d+nz*(off+.06)),
            new T.Vector3(ax+dir.x*d1+nx*(off+.06),y1,az+dir.z*d1+nz*(off+.06)),
            new T.Vector3(ax+dir.x*d1+nx*(off-.06),y1,az+dir.z*d1+nz*(off-.06)),
          )
        }
      }
    }
  }

  // Build 4 FORK-IN-THE-ROAD corners where the incoming straight continues past
  // the outer barrier wall as a normal city street with chevron gore markings.
  const forks:[number,number][] = [[590,1],[2840,1],[7424,1]]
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
    let minTrackD2 = Infinity
    for (let i=0;i<stations.length;i+=8) {
      const c = stations[i].center
      const d2 = (x-c.x)**2+(z-c.z)**2
      if (d2<minTrackD2) minTrackD2 = d2
    }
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
  const addCrosswalk = (s:number) => {
    for (let x=-5.6;x<=5.6;x+=.95) {
      addQuad(
        dashVertices,dashIndices,
        at(s-.9,x-.22,.012),at(s-.9,x+.22,.012),
        at(s+.9,x+.22,.012),at(s+.9,x-.22,.012),
      )
    }
    // White stop bar just ahead of the crosswalk.
    addQuad(
      dashVertices,dashIndices,
      at(s-2.6,-6.0,.012),at(s-2.6,6.0,.012),
      at(s-2.15,6.0,.012),at(s-2.15,-6.0,.012),
    )
  }
  const addRoadArrow = (s:number,laneX:number,turnDir:number) => {
    // Stem
    addQuad(
      dashVertices,dashIndices,
      at(s-1.8,laneX-.13,.012),at(s-1.8,laneX+.13,.012),
      at(s+.55,laneX+.13,.012),at(s+.55,laneX-.13,.012),
    )
    if (turnDir===0) {
      // Straight arrowhead
      const j = dashVertices.length/3
      const a = at(s+.55,laneX-.46,.012), b = at(s+.55,laneX+.46,.012), c = at(s+1.85,laneX,.012)
      dashVertices.push(a.x,a.y,a.z, b.x,b.y,b.z, c.x,c.y,c.z)
      dashIndices.push(j,j+1,j+2)
    } else {
      // Turn branch + chevron pointing left (-1) or right (+1)
      addQuad(
        dashVertices,dashIndices,
        at(s+.1,laneX,.012),at(s+.55,laneX,.012),
        at(s+.55,laneX+turnDir*.85,.012),at(s+.1,laneX+turnDir*.85,.012),
      )
      const j = dashVertices.length/3
      const a = at(s-.22,laneX+turnDir*.82,.012), b = at(s+.87,laneX+turnDir*.82,.012), c = at(s+.32,laneX+turnDir*1.42,.012)
      dashVertices.push(a.x,a.y,a.z, b.x,b.y,b.z, c.x,c.y,c.z)
      dashIndices.push(j,j+1,j+2)
    }
  }
  // Place crosswalks at pedestrian bridges and city-avenue intersections.
  for (const s of [82,417,length-400,260,1180,2960,3680,4580,5360]) {
    addCrosswalk(s)
  }
  // Place regular street turn / straight lane arrows on straight approaches & mid-straights.
  const arrowSites:[number,number,number][] = [
    [55,-1.6,0],[55,1.6,0],[55,4.7,1],
    [135,-1.6,0],[135,1.6,1],[135,4.7,1],
    [390,-1.6,-1],[390,1.6,0],[390,4.7,0],
    [760,-1.6,0],[760,1.6,1],[760,4.7,1],
    [1140,-1.6,0],[1140,1.6,0],[1140,4.7,-1],
    [2370,-1.6,0],[2370,1.6,0],[2370,4.7,1],
    [3640,-1.6,0],[3640,1.6,0],[3640,4.7,1],
    [3810,-1.6,-1],[3810,1.6,0],[3810,4.7,1],
    [4540,-1.6,0],[4540,1.6,1],[4540,4.7,1],
    [5320,-1.6,0],[5320,1.6,0],[5320,4.7,0],
    [5710,-1.6,0],[5710,1.6,1],[5710,4.7,1],
  ]
  for (const [s,lx,dir] of arrowSites) addRoadArrow(s,lx,dir)
  const addTower = (
    pos:T.Vector3, yaw:number, side:number, h:number, kind:number,
    accent:T.MeshBasicMaterial, scaleW:number, scaleD:number,
    canopy?:{s:number,offset:number},
  ) => {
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
    const barrier = (s:number)=>at(s,side*wallDistance(s,side))
    // Join neighbouring wall sections smoothly with exact pitch along hills
    // so barriers and catch fences never stair-step or kink jaggedly.
    for(let i=0;i<segments;i+=2) {
      const s=i*length/segments
      const a=barrier(s)
      const b=barrier(Math.min(i+2,segments)*length/segments)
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
    for (let i=0;i<segments;i+=3) {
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
      const {x} = stations[i].center
      if (isCoast(s) && side===-1) {
        // The open side of the corniche faces the water.
        if (i%12===0) block(paint,s,-32,.03,1,.03,5)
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

    // Trackside buildings with jittered spacing, setback, scale, and angle.
    for (let s = rand()*22; s < length; s += 26 + rand()*34) {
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

    // Trackside trees mixed across species in irregular groups with varied setback and height.
    for (let s = rand()*14; s < length; s += 11 + rand()*20) {
      const cluster = rand() < .35 ? 2 : 1
      const c = point(s)
      const strip = c.z>195 && c.x>80
      const palmBias = isCoast(s) || strip
      for (let k=0; k<cluster; k++) {
        const sj = (s + (k ? (rand()-.5)*12 : 0) + length) % length
        const kind = pickTreeKind(palmBias)
        const offset = kind===0 ? 14.5 + rand()*9.5 : 15 + rand()*14.5
        const pos = at(sj, side*offset)
        pos.y = Math.max(groundAt(offset,pos.y), terrainY(pos.x,pos.z))
        if (nearLandmark(pos, 5) || !clearPos(pos, 14) || !dry(pos, 4.5) || onCityRoad(pos, 4.5)) continue
        if (!towerSites.every(site=>site.p.distanceToSquared(pos) > (site.r+4.5)**2)) continue
        addTree(pos, kind)
      }
    }

    // Background groves with mixed tree species nestled between and behind buildings.
    for (let s = rand()*24; s < length; s += 18 + rand()*28) {
      if (isCoast(s) && side===-1) continue
      const c = point(s)
      const strip = c.z>195 && c.x>80
      const grove = 1 + Math.floor(rand()*3)
      for (let k=0; k<grove; k++) {
        const sj = (s + (rand()-.5)*22 + length) % length
        if (isCoast(sj) && side===-1) continue
        const offset = 28 + rand()*88
        const pos = at(sj, side*offset)
        pos.y = Math.max(groundAt(offset,pos.y), terrainY(pos.x,pos.z))
        if (nearLandmark(pos, 6) || !clearPos(pos, 15.5) || !dry(pos, 5) || onCityRoad(pos, 4.5)) continue
        if (!towerSites.every(site=>site.p.distanceToSquared(pos) > (site.r+5)**2)) continue
        addTree(pos, pickTreeKind(strip))
      }
    }
  }
  // Populate urban building frontages and sidewalk trees directly along the
  // city road corridors so streets run cleanly between buildings and trees.
  for (const rd of cityRoads) {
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
        addBushCluster(pos,1+Math.floor(rand()*2))
      }
      // Sidewalk trees neatly tucked between the curb and the buildings.
      for (let d=10+rand()*12;d<rd.len-10;d+=16+rand()*18) {
        if (rand()<.25) continue
        const setback = rd.halfW + 3.4 + rand()*2.0
        const pos = new T.Vector3(
          rd.ax+rd.dx*d+rd.nx*sideS*setback,
          0,
          rd.az+rd.dz*d+rd.nz*sideS*setback,
        )
        if (nearLandmark(pos,5) || !clearPos(pos,15) || !dry(pos,4.5) || onCityRoad(pos,2.6)) continue
        if (!towerSites.every(site=>site.p.distanceToSquared(pos)>(site.r+3.6)**2)) continue
        addTree(pos,pickTreeKind(false))
      }
      // Much dimmer urban streetlights along the regular city roads.
      for (let d=22;d<rd.len-18;d+=58) {
        if (sideS>0 && d%116<58) continue // alternate sides
        const setback = rd.halfW + 1.2
        const pos = new T.Vector3(
          rd.ax+rd.dx*d+rd.nx*sideS*setback,
          0,
          rd.az+rd.dz*d+rd.nz*sideS*setback,
        )
        if (!clearPos(pos,12.5) || !dry(pos,3)) continue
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
  // Scatter additional bush clusters around trees in low-building parkland areas,
  // and tint the terrain mesh green where trees gather and buildings are sparse.
  for (const tp of treeSites) {
    if (rand()>.32) continue
    let nearTowers = 0
    for (const site of towerSites) {
      if (site.p.distanceToSquared(tp)<62**2) nearTowers++
    }
    if (nearTowers>2) continue
    const bp = new T.Vector3(tp.x+(rand()-.5)*6, tp.y, tp.z+(rand()-.5)*6)
    if (!clearPos(bp,12.5) || !dry(bp,3.5) || onCityRoad(bp,2.0)) continue
    if (!towerSites.every(site=>site.p.distanceToSquared(bp)>(site.r+2.0)**2)) continue
    addBushCluster(bp,1+Math.floor(rand()*3))
  }
  const tColAttr = terrainGeo.attributes.color as T.BufferAttribute
  for (let i=0;i<tPos.count;i++) {
    const x = tPos.getX(i), z = tPos.getZ(i)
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
  const cube = new T.BoxGeometry()
  for (const [material,{matrices,colors}] of batches) {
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

  const day = new T.Color(0xc7e7ff), dusk = new T.Color(0xffac81), night = new T.Color(0x23345e)
  const darkGrass = new T.Color(0x0d261e)
  const darkRoad = new T.Color(0x263147)
  const darkStreet = new T.Color(0x263147)
  const lit = new T.Color(0xf4ffff)
  const dimCityLit = new T.Color(0x8e7c5d)
  let distance = 103
  const follow = createDrone(camera,distance)
  car.rotation.order = 'YXZ'
  function draw(dt:number,phase:number,rain:number,lineWater:number,standingWater:number) {
    // As standing water lingers off-line after the groove dries, the car
    // continues easing back onto the full dry line and pushing harder.
    const carWet = T.MathUtils.lerp(lineWater,standingWater,.4)
    // Midpoint speed keeps braking distances consistent across frame rates.
    const speed = speedAt(advance(distance,speedAt(distance,carWet)*dt/2,carWet),carWet)
    distance = advance(distance,speed*dt,carWet)
    const target = positionAt(distance,carWet)
    const direction = carHeading(distance,carWet)
    car.position.copy(target)
    car.rotation.y = Math.atan2(-direction.x,-direction.z)
    car.rotation.x = pitchAt(distance)
    const impact = updateSuspension(distance,speed*dt,dt,carWet)

    follow(distance,dt,carWet)
    const pixels=canvas.clientHeight*Math.min(window.devicePixelRatio,2)/(2*Math.tan(camera.fov*Math.PI/360))
    const flash=weather.update(dt,rain,lineWater,standingWater,carWet,phase,distance,speed,impact,target,direction,camera,pixels)
    setWeather(lineWater,flash)
    setAero(straightAero(distance,carWet),dt)
    const twilight = Math.min(1,phase*3,(1-phase)*3)
    fog.color.copy(day).lerp(night,phase).lerp(dusk,twilight)
    fog.far=330-165*rain
    fog.color.multiplyScalar(1-.38*rain)
    sky(camera,sun,fog,phase,rain)
    city.update(phase)
    grass.color.setHex(0x4c8a62).lerp(darkGrass,phase)
    islandGrass.color.setHex(0x3e8855).lerp(darkGrass,phase)
    concrete.color.setHex(0x778392).multiplyScalar(1-.62*phase)
    asphalt.color.setHex(0x6b7587).lerp(darkRoad,phase)
    streetMat.color.setHex(0x6b7587).lerp(darkStreet,phase)
    streetLine.color.setHex(0xc9d7e6).multiplyScalar(1-.48*phase)
    streetAmber.color.setHex(0xd1b96d).multiplyScalar(1-.48*phase)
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
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (!width || !height) return
    const ratio = Math.min(window.devicePixelRatio, 2)
    if (camera.aspect !== width / height) {
      camera.aspect = width / height
      camera.updateProjectionMatrix()
    }
    if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio)) {
      renderer.setDrawingBufferSize(width, height, ratio)
    }
    renderer.render(scene,camera)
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
    fenceTex.dispose()
    renderer.dispose()
  }
  return {draw,dispose}
}
