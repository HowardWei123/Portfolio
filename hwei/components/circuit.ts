import * as T from 'three'
import { makeCar } from './raceCar'

import {length,wrap,point,right,at,heading,racingLine,carHeading,speedAt,advance,roadEdge,kerbCenter} from './raceRoute'
import { createSky } from './raceSky'

import { streetLights } from './streetLights'

import { createDrone } from './raceDrone'
import { raceLighting } from './raceLighting'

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
  const lighting = raceLighting()
  const {body,wheels} = makeCar(lighting.paint)
  scene.add(body)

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
  function strip(a:number,b:number,material:T.Material,y:number,alternate=false, from=0, to=length) {
    const vertices:number[] = [], triangles:number[] = []
    stations.forEach(({center,normal},i)=>{
      for (const offset of [a,b]) {
        vertices.push(center.x+normal.x*offset,y,center.z+normal.z*offset)
      }
      if (!i || i*length/segments < from || i*length/segments > to || (alternate && i%2)) return
      const j = i*2
      triangles.push(j-2,j-1,j,j,j-1,j+1)
    })
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
    geometry.setIndex(triangles)
    scene.add(new T.Mesh(geometry,material))
  }
  strip(-9.2,9.2,asphalt,0)
  for (const side of [-1,1]) {
    const edge = side*roadEdge
    strip(edge-.14,edge+.14,paint,.004)
    strip(side*kerbCenter-.39,side*kerbCenter+.39,paint,.006)
    strip(side*kerbCenter-.39,side*kerbCenter+.39,blue,.01,true)
  }

  // Reserve the complete shoreline, including the end caps. The water and
  // footprint tests use the same cross sections, not a building's nearest bend.
  const shore = {start:770,end:1450,inner:15,outer:125}
  strip(-shore.outer,-shore.inner,city.water,-.01,false,shore.start,shore.end)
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
  const batches = new Map<T.Material,T.Matrix4[]>()
  function block(mat:T.Material,s:number,x:number,y:number,w:number,h:number,d:number) {
    const pose = new T.Object3D()
    pose.position.copy(at(s,x,y))
    pose.rotation.y=heading(s)
    pose.scale.set(w,h,d)
    pose.updateMatrix()
    if (!batches.has(mat)) batches.set(mat,[])
    batches.get(mat)!.push(pose.matrix)
  }
  const roundGlass = city.glass.clone()
  roundGlass.onBeforeCompile = city.glass.onBeforeCompile
  const glow = new T.MeshBasicMaterial({color:0xaddfff,transparent:true,depthWrite:false,opacity:0})
  const beam = new T.ConeGeometry(6,10,16,1,true)
  const trees = new T.MeshLambertMaterial({color:0x347e69})
  const palm = new T.MeshLambertMaterial({color:0x29856e})
  const trunk = new T.MeshLambertMaterial({color:0x805344})
  const clear = (s:number,x:number,r:number) => {
    const pos = at(s,x)
    return stations.every(({center}) => center.distanceToSquared(pos) > r*r)
  }
  // A stepped waterfront hotel with a shared rooftop terrace.
  for (const x of [205,243,281]) {
    const hotel = new T.Object3D()
    hotel.position.set(x,30,-222)
    hotel.scale.set(25,60,27)
    hotel.updateMatrix()
    if (!batches.has(city.glass)) batches.set(city.glass,[])
    batches.get(city.glass)!.push(hotel.matrix)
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
  const towerSites:T.Vector3[] = []
  const wall = 9.35
  for (const side of [-1,1]) {
    // Join neighbouring wall sections with the same endpoints even in hairpins.
    for(let i=0;i<segments;i+=3) {
      const a=at(i*length/segments,side*wall)
      const b=at(Math.min(i+3,segments)*length/segments,side*wall)
      const mid=a.clone().lerp(b,.5)
      const pose = new T.Object3D()
      pose.rotation.y=Math.atan2(b.x-a.x,b.z-a.z)
      const panel = (mat:T.Material,y:number,h:number,w:number)=>{
        pose.position.copy(mid).setY(y)
        pose.scale.set(w,h,a.distanceTo(b)+.1)
        pose.updateMatrix()
        if(!batches.has(mat)) batches.set(mat,[])
        batches.get(mat)!.push(pose.matrix.clone())
      }
      panel(i%12<6 ? paint : blue,.83,1.66,.42)
      panel(steel,1.74,.16,.47)
      if(mid.z>195 && mid.x>80) panel(side===1 ? city.pink : city.cyan,1.86,.09,.48)
    }
    for (let i=0;i<segments;i+=3) {
      const s=i*length/segments
      if(i%24===0) {
        block(steel,s,side*wall,5,.22,10,.22)
        block(lamp,s,side*8.5,10,2,.65,1.4)
        lighting.add(s,at(s,side*8.5,10),lamp.color)
        const light = new T.Mesh(beam,glow)
        light.position.copy(at(s,side*5.1,5))
        light.rotation.order='YXZ'
        light.rotation.y=heading(s)
        light.rotation.z=-side*.72
        scene.add(light)
      }
      const {x,z} = stations[i].center
      const coast = s>=shore.start && s<=shore.end
      const strip = z>195 && x>80
      const building = at(s,side*42)
      const nearLandmark = (Math.abs(building.x-111)<49 && Math.abs(building.z-327)<48)
        || (Math.abs(building.x-243)<80 && Math.abs(building.z+222)<34)
        || (Math.abs(building.x-57)<48 && Math.abs(building.z+235)<24)
      if (coast && side===-1) {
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
      } else if (!nearLandmark && i%15===0 && clear(s,side*42,30) && dry(building,16)
          && towerSites.every(site=>site.distanceToSquared(building)>28**2)) {
        towerSites.push(building)
        const h = 22 + 42*(.5+.5*Math.sin(i*1.73+side))
        const kind = (i/15 + (side>0 ? 2 : 0)) % 5
        const accent = city.neon[(i/15+(side>0 ? 1 : 0))%3]
        // Keep every tier in the same local frame, even beside a tight turn.
        const tower = (mat:T.Material,y:number,w:number,height:number,d:number,along=0,across=0)=>{
          const pose = new T.Object3D()
          pose.position.copy(building).setY(y)
          pose.rotation.y = heading(s)
          pose.translateX(side*across)
          pose.translateZ(along)
          pose.scale.set(w,height,d)
          pose.updateMatrix()
          if (!batches.has(mat)) batches.set(mat,[])
          batches.get(mat)!.push(pose.matrix)
        }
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
        // Street-level illuminated canopies light the road and bodywork.
        const level = 5+kind
        tower(steel,level-.5,7,.65,12,0,-9)
        tower(accent,level,.7,.55,12,0,-12.2)
        lighting.add(s,at(s,side*29.8,level),accent.color,true)
      }
      if (i%9===0 && clear(s,side*19,16) && dry(at(s,side*19),4)) {
        if (coast || strip) {
          block(trunk,s,side*19,3,.38,6,.38)
          for(let k=0;k<9;k++) {
            const pose = new T.Object3D()
            pose.position.copy(at(s,side*19,6))
            pose.rotation.y = k*2*Math.PI/9
            pose.rotation.z = k%2 ? .47 : -.26
            pose.translateX(1.46)
            pose.scale.set(3.8,.64,1.26)
            pose.updateMatrix()
            if (!batches.has(palm)) batches.set(palm,[])
            batches.get(palm)!.push(pose.matrix)
          }
        } else {
          block(trees,s,side*20,4.6,6,5.6,6)
          block(trunk,s,side*20,1.7,.45,3.4,.45)
        }
      }
    }
  }
  const cube = new T.BoxGeometry()
  for (const [material,matrices] of batches) {
    const shape = material === roundGlass ? new T.CylinderGeometry(.5,.5,1,24)
      : material === trees || material === palm ? new T.IcosahedronGeometry(.55,1) : cube
    const instances = new T.InstancedMesh(shape,material,matrices.length)
    matrices.forEach((matrix,i)=>instances.setMatrixAt(i,matrix))
    scene.add(instances)
  }

  const day = new T.Color(0xc7e7ff), dusk = new T.Color(0xffac81), night = new T.Color(0x23345e)
  const darkGrass = new T.Color(0x142e37)
  const darkRoad = new T.Color(0x29344c)
  const lit = new T.Color(0xf4ffff)
  let distance = 103
  const follow = createDrone(camera,distance)
  function draw(dt:number,phase:number) {
    // Midpoint speed keeps braking distances consistent across frame rates.
    const speed = speedAt(advance(distance,speedAt(distance)*dt/2))
    distance = advance(distance,speed*dt)
    const u = wrap(distance)
    const target = racingLine.getPoint(u)
    const direction = carHeading(distance)
    body.position.copy(target)
    body.rotation.y = Math.atan2(-direction.x,-direction.z)
    for (const wheel of wheels) wheel.rotation.x -= dt*speed/.35

    follow(distance, dt)
    const twilight = Math.min(1,phase*3,(1-phase)*3)
    fog.color.copy(day).lerp(night,phase).lerp(dusk,twilight)
    sky(camera,sun,fog,phase)
    city.update(phase)
    grass.color.setHex(0x637c85).lerp(darkGrass,phase)
    asphalt.color.setHex(0x747e90).lerp(darkRoad,phase)
    lamp.color.setHex(0x647891).lerp(lit,T.MathUtils.smoothstep(phase,.48,.9))
    lighting.update(distance,phase)
    glow.opacity=.045*T.MathUtils.smoothstep(phase,.46,.94)
    paint.color.setHex(0xe9f6ff).multiplyScalar(1-.44*phase)
    blue.color.setHex(0x205fc0).multiplyScalar(1-.45*phase)
    trees.color.setHex(0x347e69).multiplyScalar(1-.8*phase)
    palm.color.copy(trees.color)
    sun.intensity=2.2-phase*.9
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
      if (node instanceof T.Mesh) {
        resources.add(node.geometry)
        resources.add(node.material)
        if (node instanceof T.InstancedMesh) node.dispose()
      }
    })
    resources.forEach(resource=>resource.dispose())
    renderer.dispose()
  }
  return {draw,dispose}
}
