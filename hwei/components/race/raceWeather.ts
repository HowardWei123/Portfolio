import type { Contact } from './driver'
import * as T from 'three'
import {positionAt,straightWeight,sweeperLoad} from './raceRoute'

// All particles stay in world space once emitted, including through turns.
function pool(scene:T.Scene,count:number,glowing:boolean) {
  const geometry = new T.BufferGeometry()
  const position = new T.BufferAttribute(new Float32Array(count*3),3)
  const size = new T.BufferAttribute(new Float32Array(count*2),2)
  geometry.setAttribute('position',position)
  geometry.setAttribute('particle',size)
  const material = new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    blending:glowing ? T.AdditiveBlending : T.NormalBlending,
    uniforms:{pixels:{value:1},tint:{value:new T.Color()}},
    vertexShader:`
      attribute vec2 particle;
      uniform float pixels;
      varying float alpha;
      void main(){
        vec4 view = modelViewMatrix*vec4(position,1.);
        gl_Position = projectionMatrix*view;
        gl_PointSize = clamp(pixels*particle.x/max(.1,-view.z),1.,110.);
        alpha = particle.y*smoothstep(.7,3.,-view.z);
      }`,
    fragmentShader:`
      uniform vec3 tint;
      varying float alpha;
      void main(){
        vec2 uv = gl_PointCoord*2.-1.;
        float falloff = max(0.,1.-dot(uv,uv));
        gl_FragColor = vec4(tint,alpha*falloff*falloff);
        #include <colorspace_fragment>
      }`
  })
  const mesh = new T.Points(geometry,material)
  mesh.frustumCulled = false
  mesh.renderOrder = glowing?4:2
  scene.add(mesh)
  const particles = Array.from({length:count},()=>({
    p:new T.Vector3(),v:new T.Vector3(),age:0,life:0,radius:0,opacity:0,ground:0
  }))
  let cursor=0
  function spawn() {
    const particle=particles[cursor]
    cursor=(cursor+1)%count
    particle.age=0
    particle.ground=0
    return particle
  }
  function update(dt:number,pixels:number,phase:number) {
    material.uniforms.pixels.value=pixels
    material.uniforms.tint.value.setHex(glowing?0xffac45:0xe1efff)
      .multiplyScalar(glowing ? 1+phase : 1-.38*phase)
    let active=0
    for(const item of particles) {
      if(item.age>=item.life) continue
      item.age=Math.min(item.life,item.age+dt)
      const t=item.age/item.life
      const {p,v}=item
      p.addScaledVector(v,dt)
      v.y-=dt*(glowing?16:5)
      if(glowing && p.y<item.ground+.025) {
        p.y=item.ground+.025
        v.y=Math.abs(v.y)*.48
      }
      position.setXYZ(active,p.x,p.y,p.z)
      size.setXY(active,item.radius*(glowing?1:1+3*t),item.opacity*(1-t))
      active++
    }
    geometry.setDrawRange(0,active)
    mesh.visible=active>0
    position.needsUpdate=size.needsUpdate=true
  }
  return {spawn,update,particles}
}

export function createWeather(scene:T.Scene) {
  const spray=pool(scene,720,false)
  const sparks=pool(scene,96,true)
  const streaks=new T.BufferGeometry()
  const tails=new T.BufferAttribute(new Float32Array(96*6),3)
  streaks.setAttribute('position',tails)
  const gold=new T.LineBasicMaterial({color:0xffc460,transparent:true,depthWrite:false,blending:T.AdditiveBlending})
  const trails=new T.LineSegments(streaks,gold)
  trails.frustumCulled=false
  trails.renderOrder=3
  scene.add(trails)

  // Repeat a volume around the drone, wrapping only beyond the near field.
  const drops=new T.BufferGeometry()
  const seeds=Array.from({length:1900},()=>new T.Vector3(Math.random()*40,Math.random()*13,Math.random()*40))
  const lines=new T.BufferAttribute(new Float32Array(seeds.length*6),3)
  drops.setAttribute('position',lines)
  const rain=new T.LineSegments(drops,new T.LineBasicMaterial({
    color:0xc8e2ff,transparent:true,opacity:.26,depthWrite:false
  }))
  rain.frustumCulled=false
  rain.renderOrder=5
  scene.add(rain)

  const across=new T.Vector3()
  const previous=new T.Vector3()
  const reflectors=Array.from({length:6},()=>new T.Vector4(0,0,0,0))
  const tailLight=new T.Vector4()
  let time=0, rainTime=0, volume=0, mist=0, burst=0, cooldown=0, sparkRate=0, embers=0
  function update(dt:number,rainfall:number,lineWater:number,standingWater:number,carWet:number,
    phase:number,station:number,speed:number,impact:number,
    car:T.Vector3,forward:T.Vector3,camera:T.PerspectiveCamera,pixels:number,contact?:Contact,rainDt=dt) {
    time+=dt
    rainTime+=rainDt
    across.set(-forward.z,0,forward.x)
    const flash=lineWater*T.MathUtils.smoothstep(Math.cos(time*10),.12,.68)
    tailLight.set(car.x-2.2*forward.x,car.y+.32,car.z-2.2*forward.z,flash)
    rain.visible=rainfall>0
    rain.material.opacity=.26*Math.sqrt(rainfall)
    drops.setDrawRange(0,2*Math.round(seeds.length*Math.sqrt(rainfall)))
    if(rain.visible) {
      const {x,y,z}=camera.position
      seeds.forEach((seed,i)=>{
        const px=x+T.MathUtils.euclideanModulo(seed.x+rainTime*1.5-x,40)-20
        const pz=z+T.MathUtils.euclideanModulo(seed.z-z,40)-20
        const py=y-4+T.MathUtils.euclideanModulo(seed.y-rainTime*12,13)
        lines.setXYZ(2*i,px,py,pz)
        lines.setXYZ(2*i+1,px+.023,py-.18,pz)
      })
      lines.needsUpdate=true
    }

    // Check each tyre side against the same drying groove geometry used by
    // the asphalt shader so spray appears whenever either side clips wet road.
    const dryCenter = positionAt(station,0)
    const lateralOffset = (car.x-dryCenter.x)*across.x + (car.z-dryCenter.z)*across.z
    const tyreWet = (side:number) => {
      const tx = car.x + across.x*side*.935
      const tz = car.z + across.z*side*.935
      const patchiness = Math.sin(tx*.48+tz*.27)*Math.cos(tx*.16-tz*.85)
      const width = 1.2+.85*(1-lineWater)+.26*patchiness
      const shoulder = T.MathUtils.smoothstep(Math.abs(lateralOffset+side*.935),width-.65,width+.75)
      return T.MathUtils.lerp(lineWater,standingWater,shoulder)
    }
    const wetLeft = tyreWet(-1)
    const wetRight = tyreWet(1)
    const wet = Math.max(wetLeft,wetRight)
    const wetAvg = (wetLeft+wetRight)/2
    const wetTotal = wetLeft+wetRight
    volume=T.MathUtils.damp(volume,wet*T.MathUtils.clamp(speed/80,0,1),4,dt)
    if (speed>0) mist+=dt*(140*wetAvg+960*volume**1.5*(wetAvg/Math.max(wet,.001)))
    const count=Math.floor(mist)
    mist-=count
    for(let i=0;i<count;i++) {
      const item=spray.spawn()
      const side=wetTotal>0 ? (Math.random()*wetTotal<wetLeft ? -1 : 1) : (Math.random()<.5?-1:1)
      const sideWet = side<0 ? wetLeft : wetRight
      const front=Math.random()<.23
      const bead=Math.random()<.42
      const wake=!front && !bead && Math.random()<.27
      item.p.lerpVectors(previous,car,(i+Math.random())/count)
        .addScaledVector(across,side*((wake ? .18 : .6)+.32*Math.random()))
        .addScaledVector(forward,front?1.42:-1.98)
      item.p.y=car.y+.10
      item.v.copy(forward).multiplyScalar(speed*(.23+Math.random()*.31))
        .addScaledVector(across,side*(.6+(Math.random()-.32)*volume*13))
      item.v.y=.8+Math.random()*volume*(bead?11:7)
      item.life=.24+.38*volume
      item.radius=bead ? .035+.05*Math.random() : (.22+.52*volume)*(.55+Math.random())
      item.opacity=sideWet*(bead ? .55 : (front || wake ? .085 : .16)*(.54+volume))
      if(wake) item.radius*=1.8
    }
    previous.copy(car)
    if(dt===0) {
      for(const item of spray.particles) item.opacity=Math.min(item.opacity,wet*.55)
    }
    spray.update(dt,pixels,phase)

    cooldown-=dt
    // Sample by elapsed time, not lap position or frame count. A hard
    // compression is more likely to scrape than a loaded straight.
    const scrape = 10*T.MathUtils.smoothstep(impact,.033,.061)
    const bumps = .68*straightWeight(station)*T.MathUtils.smoothstep(speed,68,87)
    const loadedTurn = sweeperLoad(station,speed,carWet)
    const floor = .01*T.MathUtils.smoothstep(speed,42,74)
    const rate = (1.1*(scrape*(1+.6*loadedTurn)+bumps)+2.75*loadedTurn+floor)*(1-.7*wetAvg)
    if(cooldown<=0 && Math.random()<1-Math.exp(-rate*dt)) {
      burst=.065+Math.random()*.21
      cooldown=T.MathUtils.lerp(.8+Math.random()**1.5*5.6,.35+Math.random()**1.5*2.1,loadedTurn)
      sparkRate=95+Math.random()*245
      embers=0
    }
    if(burst>0 && dt>0) {
      embers+=Math.min(dt,burst)*sparkRate
      burst-=dt
      for(;embers>=1;embers--) {
        const item=sparks.spawn()
        item.p.copy(car).addScaledVector(forward,-1.45).addScaledVector(across,Math.random()*.6-.3)
        item.p.y=car.y+.045
        item.ground=car.y
        item.v.copy(forward).multiplyScalar(speed*(Math.random()*.45+.08))
          .addScaledVector(across,Math.random()*7-3.5)
        item.v.y=.6+Math.random()*3.4
        item.life=.15+Math.random()*.21
        item.radius=.08+phase*.08
        item.opacity=.85
      }
    }
    if (contact) {
      const count = Math.min(64,Math.ceil(contact.severity*2+speed*.2))
      for (let i=0;i<count;i++) {
        const item = sparks.spawn()
        item.p.set(contact.position.x,car.y+.24,contact.position.y)
        item.ground = car.y
        item.v.copy(forward).multiplyScalar(speed*Math.random()*.5)
        item.v.addScaledVector(across,Math.random()*9-4.5)
        item.v.y = 1+Math.random()*5
        item.life = .14+Math.random()*.35
        item.radius = .1
        item.opacity = 1
      }
    }
    sparks.update(dt,pixels,phase)
    let n=0
    for(const {p,v,age,life,ground} of sparks.particles) {
      if(age>=life) continue
      const tail=(1-age/life)*.016
      tails.setXYZ(2*n,p.x,p.y,p.z)
      tails.setXYZ(2*n+1,p.x-v.x*tail,Math.max(ground+.02,p.y-v.y*tail),p.z-v.z*tail)
      if(n<reflectors.length) reflectors[n].set(p.x,p.y,p.z,1-age/life)
      n++
    }
    for(let i=n;i<reflectors.length;i++) reflectors[i].w=0
    streaks.setDrawRange(0,n*2)
    tails.needsUpdate=true
    gold.opacity=.64+.36*phase
    trails.visible=n>0
    return flash
  }
  function resetParticles() {
    volume=mist=burst=cooldown=embers=0
    for (const pool of [sparks,spray]) for (const p of pool.particles) p.age=p.life
  }
  return {update,reflectors,tailLight,resetParticles}
}
