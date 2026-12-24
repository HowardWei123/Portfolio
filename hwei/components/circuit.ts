import * as T from 'three'
import { makeCar } from './raceCar'

import {length,point,right,at,heading,positionAt,carHeading,speedAt,advance,pitchAt} from './raceRoute'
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
  const {car,updateSuspension,setWeather} = makeCar(lighting.paint)
  scene.add(car)

  const grass = new T.MeshBasicMaterial()
  const ground = new T.Mesh(new T.PlaneGeometry(3000,3000),grass)
  ground.rotation.x = -Math.PI/2
  ground.position.y = -.04
  scene.add(ground)
  const {asphalt} = lighting
  const paint = new T.MeshBasicMaterial({color:0xe9f6ff})
  const blue = new T.MeshBasicMaterial({color:0x205fc0})
  const steel = new T.MeshBasicMaterial({color:0x354560})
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
    const vertices:number[] = [], triangles:number[] = []
    stations.forEach(({center,normal},i)=>{
      vertices.push(center.x+normal.x*inner,center.y-.045,center.z+normal.z*inner)
      vertices.push(center.x+normal.x*outer,-.042,center.z+normal.z*outer)
      if (!i) return
      const j = i*2
      if (outer>inner) triangles.push(j-2,j-1,j,j,j-1,j+1)
      else triangles.push(j-2,j,j-1,j-1,j,j+1)
    })
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
    geometry.setIndex(triangles)
    scene.add(new T.Mesh(geometry,grass))
  }
  embankment(8.1,42)
  embankment(-8.1,-42)
  scene.add(makeKerbs(paint,blue))

  // Reserve the complete shoreline, including the end caps. The water and
  // footprint tests use the same cross sections, not a building's nearest bend.
  const shore = {start:1540,end:2280,inner:15,outer:125}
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
  const trunk = new T.MeshLambertMaterial({color:0x805344})
  const clearPos = (pos:T.Vector3,r:number) =>
    stations.every(({center}) => center.distanceToSquared(pos) > r*r)
  const nearLandmark = (pos:T.Vector3,pad=0) =>
    (Math.abs(pos.x-111)<38+pad && Math.abs(pos.z-327)<38+pad)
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
  globe.position.set(111,13,327)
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
  const fenceMeshMat = new T.MeshBasicMaterial({
    map:fenceTex,transparent:true,opacity:.32,depthWrite:false,side:T.DoubleSide
  })
  const streetMat = new T.MeshBasicMaterial({color:0x667082,side:T.DoubleSide})
  const streetLine = new T.MeshBasicMaterial({color:0xc9d7e6,transparent:true,opacity:.68,side:T.DoubleSide})
  const streetVertices:number[] = [], streetIndices:number[] = []
  const dashVertices:number[] = [], dashIndices:number[] = []
  const addQuad = (
    verts:number[], inds:number[],
    p0:T.Vector3, p1:T.Vector3, p2:T.Vector3, p3:T.Vector3,
  ) => {
    const j = verts.length/3
    verts.push(p0.x,p0.y,p0.z, p1.x,p1.y,p1.z, p2.x,p2.y,p2.z, p3.x,p3.y,p3.z)
    inds.push(j,j+1,j+2, j,j+2,j+3)
  }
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
  const addTree = (pos:T.Vector3, kind:number) => {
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
    // Join neighbouring wall sections with the same endpoints even in hairpins.
    // Match the kerbs' white/blue colour scheme with much longer 24 m blocks.
    for(let i=0;i<segments;i+=2) {
      const s=i*length/segments
      const a=barrier(s)
      const b=barrier(Math.min(i+2,segments)*length/segments)
      const mid=a.clone().lerp(b,.5)
      const pose = new T.Object3D()
      pose.rotation.y=Math.atan2(b.x-a.x,b.z-a.z)
      const panel = (mat:T.Material,y:number,h:number,w:number)=>{
        pose.position.copy(mid).setY(mid.y+y)
        pose.scale.set(w,h,a.distanceTo(b)+.1)
        pose.updateMatrix()
        pushInstance(mat,pose.matrix)
      }
      const stripeMat = Math.floor(s/24)%2===0 ? paint : blue
      panel(steel,.91,1.82,.38)
      panel(base,.18,.36,.52)
      panel(stripeMat,.96,1.22,.48)
      panel(mid.z>195 && mid.x>80 ? city.cyan : cap,1.72,.16,.5)
      // Tall see-through FIA-style catch fence perched on top of the barrier.
      panel(fenceMeshMat,3.22,2.85,.03)
      panel(steel,4.64,.07,.08)
      panel(steel,3.25,.05,.05)
      if (i%4===0) {
        pose.position.copy(a).setY(a.y+3.2)
        pose.scale.set(.09,2.9,.09)
        pose.updateMatrix()
        pushInstance(steel,pose.matrix)
      }
    }
    // Adjacent city streets separated just outside the barriers (street-circuit feel).
    for (let i=0;i<segments;i+=4) {
      const s0 = i*length/segments
      const s1 = Math.min(i+4,segments)*length/segments
      if (isCoast(s0) && side===-1) continue
      const inner = 11.2, outer = 22.8, midOff = 17
      const e0 = stations[i].center.y
      const e1 = stations[Math.min(i+4,segments)].center.y
      const p0i = at(s0,side*inner,groundAt(inner,e0)-e0+.008)
      const p0o = at(s0,side*outer,groundAt(outer,e0)-e0+.008)
      const p1o = at(s1,side*outer,groundAt(outer,e1)-e1+.008)
      const p1i = at(s1,side*inner,groundAt(inner,e1)-e1+.008)
      if (!clearPos(p0o,11.5) || !dry(p0o,4)) continue
      addQuad(streetVertices,streetIndices,p0i,p0o,p1o,p1i)
      if (i%8===0) {
        const dy0 = groundAt(midOff,e0)-e0+.02
        const dy1 = groundAt(midOff,e1)-e1+.02
        const d0l = at(s0,side*(midOff-.16),dy0), d0r = at(s0,side*(midOff+.16),dy0)
        const d1r = at(s1,side*(midOff+.16),dy1), d1l = at(s1,side*(midOff-.16),dy1)
        addQuad(dashVertices,dashIndices,d0l,d0r,d1r,d1l)
      }
    }
    for (let i=0;i<segments;i+=3) {
      const s=i*length/segments
      if(i%24===0) {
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
      if (nearLandmark(pos, r) || !clearPos(pos, r+16) || !dry(pos, r+3)) continue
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
        pos.y = 0
        const scaleW = .85 + rand()*.7
        const scaleD = .85 + rand()*.7
        const r = 13.5 * Math.max(scaleW, scaleD)
        if (nearLandmark(pos, r+4) || !clearPos(pos, r+24) || !dry(pos, r+5)) continue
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
        pos.y = groundAt(offset,pos.y)
        if (nearLandmark(pos, 5) || !clearPos(pos, 14) || !dry(pos, 4.5)) continue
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
        pos.y = groundAt(offset,pos.y)
        if (nearLandmark(pos, 6) || !clearPos(pos, 15.5) || !dry(pos, 5)) continue
        if (!towerSites.every(site=>site.p.distanceToSquared(pos) > (site.r+5)**2)) continue
        addTree(pos, pickTreeKind(strip))
      }
    }
    // Perpendicular side streets branching away from the adjacent avenues.
    for (let s=45+rand()*60;s<length;s+=145+rand()*120) {
      if (isCoast(s) && side===-1) continue
      const t = new T.Vector3(Math.sin(-heading(s)),0,Math.cos(-heading(s)))
      const n = right(s)
      const start = at(s,side*22)
      start.y = groundAt(22,start.y)+.008
      const run = 48+rand()*65
      const end = start.clone().addScaledVector(n,side*run).setY(-.025)
      const midPt = start.clone().lerp(end,.5)
      if (nearLandmark(midPt,14) || !dry(midPt,12) || !clearPos(end,18)) continue
      const halfW = 5.4
      addQuad(
        streetVertices,streetIndices,
        start.clone().addScaledVector(t,-halfW),
        start.clone().addScaledVector(t,halfW),
        end.clone().addScaledVector(t,halfW),
        end.clone().addScaledVector(t,-halfW),
      )
      for (let d=6;d<run-6;d+=12) {
        const a0 = start.clone().lerp(end,d/run)
        const a1 = start.clone().lerp(end,Math.min(1,(d+5)/run))
        addQuad(
          dashVertices,dashIndices,
          a0.clone().addScaledVector(t,-.14).setY(a0.y+.01),
          a0.clone().addScaledVector(t,.14).setY(a0.y+.01),
          a1.clone().addScaledVector(t,.14).setY(a1.y+.01),
          a1.clone().addScaledVector(t,-.14).setY(a1.y+.01),
        )
      }
    }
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
  const cube = new T.BoxGeometry()
  for (const [material,{matrices,colors}] of batches) {
    const shape = material === roundGlass ? new T.CylinderGeometry(.5,.5,1,24)
      : material === pine ? new T.ConeGeometry(.55,1,8)
      : material === fenceMeshMat ? new T.PlaneGeometry(1,1)
      : material === trees || material === palm ? new T.IcosahedronGeometry(.55,1) : cube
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
  const darkGrass = new T.Color(0x101d2b)
  const darkRoad = new T.Color(0x29344c)
  const darkStreet = new T.Color(0x232d42)
  const lit = new T.Color(0xf4ffff)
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
    const twilight = Math.min(1,phase*3,(1-phase)*3)
    fog.color.copy(day).lerp(night,phase).lerp(dusk,twilight)
    fog.far=330-165*rain
    fog.color.multiplyScalar(1-.38*rain)
    sky(camera,sun,fog,phase,rain)
    city.update(phase)
    grass.color.setHex(0x4e5c6b).lerp(darkGrass,phase)
    asphalt.color.setHex(0x747e90).lerp(darkRoad,phase)
    streetMat.color.setHex(0x667082).lerp(darkStreet,phase)
    streetLine.color.setHex(0xc9d7e6).multiplyScalar(1-.48*phase)
    lamp.color.setHex(0x647891).lerp(lit,T.MathUtils.smoothstep(phase,.48,.9))
    lighting.update(distance,phase,lineWater,standingWater)
    glow.opacity=.045*T.MathUtils.smoothstep(phase,.46,.94)
    paint.color.setHex(0xe9f6ff).multiplyScalar(1-.44*phase)
    blue.color.setHex(0x205fc0).multiplyScalar(1-.45*phase)
    trees.color.setHex(0x347e69).multiplyScalar(1-.8*phase)
    palm.color.setHex(0x2f8a6e).multiplyScalar(1-.8*phase)
    pine.color.setHex(0x1f5f54).multiplyScalar(1-.8*phase)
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
