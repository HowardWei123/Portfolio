import * as T from 'three'
import {advance,carHeading,positionAt,speedAt} from './raceRoute'
import {wheelLift} from './raceKerbs'

// Car coordinates are in metres, with the nose pointing down the negative Z axis.
export function makeCar(reflections: (shader:T.WebGLProgramParametersWithUniforms)=>void) {
  const car = new T.Group()
  const body = new T.Group()
  car.add(body)
  const blue = new T.MeshPhongMaterial({color: 0x041448, shininess: 78, specular: 0x4166bd})
  // A blue edge reflection follows the viewing angle on the curved bodywork.
  blue.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float grazing = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
      outgoingLight += vec3(.003,.038,.235) * pow(grazing, 2.6);
      #include <opaque_fragment>
    `)
    reflections(shader)
  }
  const carbon = new T.MeshPhongMaterial({color: 0x10182d})
  const trim = new T.MeshPhongMaterial({color: 0x164396, specular: 0x70aeff})
  const tread = {value:0}
  const wetBlue = new T.Color(0x168bff)
  const stripe = new T.MeshBasicMaterial({color:0xf0f4fc})
  const wetRubber = new T.MeshPhongMaterial({color:0x212938,shininess:24,specular:0x435067})
  // Circumferential channels in the tyre profile, with angled drainage cuts.
  wetRubber.onBeforeCompile = shader=>{
    shader.uniforms.treadDepth=tread
    shader.vertexShader = 'varying vec2 treadUV;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\n treadUV=uv;')
    shader.fragmentShader = 'varying vec2 treadUV; uniform float treadDepth;\n'+shader.fragmentShader.replace(
      '#include <opaque_fragment>',`
        float cut=abs(fract(36.*treadUV.x-1.8*abs(treadUV.y-.5))-.5);
        outgoingLight *= mix(1.-.78*treadDepth,1.,smoothstep(.055,.14,cut));
        #include <opaque_fragment>`)
  }
  const tyres:T.Mesh[] = []
  const silver = new T.MeshPhongMaterial({color: 0xd7edff})
  const cube = new T.BoxGeometry()
  function box(mat: T.Material, x:number,y:number,z:number,w:number,h:number,d:number) {
    const part = new T.Mesh(cube, mat)
    part.position.set(x,y,z)
    part.scale.set(w,h,d)
    body.add(part)
    return part
  }

  // Cross sections define the taper of the nose, sidepods and engine cowling.
  function shell(sections: number[][], mat: T.Material) {
    const points: number[] = [], indices: number[] = []
    sections.forEach(([z,w,h,base], i) => {
      const ring = [[-.72,0],[-.94,.32],[-1,.68],[-.92,.86],[-.63,.97],
        [0,1],[.63,.97],[.92,.86],[1,.68],[.94,.32],[.72,0]]
      ring.forEach(([x,y], j) => {
        points.push(x*w,base+y*(h-base),z)
        const count = ring.length
        if (j>0 && j<count-1) {
          const k = i*count
          if (!i) indices.push(k,k+j,k+j+1)
          if (i===sections.length-1) indices.push(k,k+j+1,k+j)
        }
        if (!i) return
        const a = i*count+j, b = i*count+(j+1)%count
        indices.push(a-count,a,b,b,b-count,a-count)
      })
    })
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(points,3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    body.add(new T.Mesh(geometry,mat))
  }

  // Slim nose, raised sidepod shoulders and a pinched waist ahead of the diffuser.
  box(carbon,0,.105,.34,1.53,.075,3.16)
  shell([[-2.72,.076,.18,.115],[-2.38,.107,.24,.145],[-1.45,.185,.435,.225],
    [-.79,.27,.53,.19],[-.43,.31,.56,.14],[-.29,.6,.56,.23],[-.13,.66,.585,.17],
    [.22,.625,.525,.13],[.75,.46,.39,.13],[1.28,.275,.3,.13],[1.92,.18,.27,.13]],blue)
  shell([[.01,.18,.56,.32],[.19,.176,.94,.38],[.34,.18,.974,.37],
    [.66,.192,.9,.29],[1.25,.157,.69,.23],[1.88,.09,.53,.2]],blue)
  box(carbon,0,.83,.176,.215,.115,.04)
  box(carbon,0,.6,-.29,.51,.12,.67)
  const helmet = new T.Mesh(new T.SphereGeometry(.195,20,12),silver)
  helmet.position.set(0,.663,-.3)
  body.add(helmet)
  const halo = new T.Mesh(new T.TorusGeometry(.325,.034,8,32),carbon)
  halo.rotation.x = Math.PI/2
  halo.position.set(0,.78,-.29)
  body.add(halo)
  box(carbon,0,.66,-.6,.05,.24,.05)
  box(blue,0,.13,-2.53,1.76,.05,.39)
  // Front wing active aero flaps hinged at the mainplane trailing edge;
  // in Straight Mode they drop flat to shed front downforce and drag.
  const frontFlap = new T.Group()
  frontFlap.position.set(0,.145,-2.48)
  const fw1 = new T.Mesh(cube,trim)
  fw1.position.set(0,.035,.07)
  fw1.scale.set(1.73,.026,.145)
  fw1.rotation.x = -.22
  const fw2 = new T.Mesh(cube,blue)
  fw2.position.set(0,.075,.17)
  fw2.scale.set(1.65,.027,.12)
  fw2.rotation.x = -.32
  frontFlap.add(fw1,fw2)
  body.add(frontFlap)
  box(carbon,0,.174,1.94,1.13,.095,.46).rotation.x = -.2
  // A cambered main plane and separated active upper flap span the rear endplates.
  shell([[1.78,.658,.777,.752],[1.86,.658,.787,.722],
    [1.98,.658,.806,.746],[2.075,.658,.849,.827]],blue)
  // Rear wing upper flap hinged near the trailing edge like the 2026 RB22;
  // in Straight Mode it rotates upward/open to flatten the profile and cut drag.
  const rearFlap = new T.Group()
  rearFlap.position.set(0,.924,2.156)
  const rwMain = new T.Mesh(cube,blue)
  rwMain.position.set(0,-.049,-.076)
  rwMain.scale.set(1.32,.033,.18)
  rwMain.rotation.x = -.49
  const rwTrim = new T.Mesh(cube,trim)
  rwTrim.scale.set(1.32,.014,.026)
  rearFlap.add(rwMain,rwTrim)
  body.add(rearFlap)
  const rainLight = new T.MeshBasicMaterial({color:0xff3422})
  box(rainLight,0,.29,2.18,.125,.15,.035)
  const wingLights = [-1,1].map(side=>box(rainLight,.66*side,.75,2.18,.063,.27,.03))

  const suspension: {
    wheel:T.Group, arms:T.Mesh[], tread:number, displacement:number, velocity:number
  }[] = []
  for (const side of [-1,1]) {
    box(blue,side*.66,.746,1.98,.028,.375,.39)
    box(carbon,side*.24,.5,1.96,.055,.53,.12)
    box(carbon,side*.51,.17,2,.025,.18,.41)
    box(blue,side*.87,.2,-2.53,.03,.185,.41)
    box(carbon,side*.46,.44,-.285,.245,.085,.04)
    box(carbon,side*.26,.166,2,.02,.155,.41)
    box(blue,side*.48,.64,-.64,.22,.093,.12)
    box(carbon,side*.4,.54,-.64,.035,.2,.04)
    for (const z of [-1.7,1.7]) {
      const wheel = new T.Group()
      const width = z > 0 ? .36 : .30
      wheel.position.set(.755*side,.35,z)
      const profile = [new T.Vector2(0,-width/2),new T.Vector2(.34,-width/2)]
      for(const channel of [-.29,0,.29]) {
        for(const [offset,radius] of [[-.042,.35],[-.031,.315],[.031,.315],[.042,.35]]) {
          profile.push(new T.Vector2(radius,(channel+offset)*width))
        }
      }
      profile.push(new T.Vector2(.34,width/2),new T.Vector2(0,width/2))
      const grooved = new T.LatheGeometry(profile,64)
      const slick = new T.LatheGeometry(profile.map(p=>
        new T.Vector2(p.x===.315 ? .35 : p.x,p.y)),64)
      slick.morphAttributes.position=[grooved.attributes.position]
      slick.morphAttributes.normal=[grooved.attributes.normal]
      const tyre = new T.Mesh(slick,wetRubber)
      tyre.rotation.z = Math.PI/2
      wheel.add(tyre)
      tyres.push(tyre)
      const ring = new T.Mesh(new T.TorusGeometry(.311,.021,8,40),stripe)
      ring.rotation.y = Math.PI/2
      ring.position.x = side*width/2
      wheel.add(ring)
      const rim = new T.Mesh(new T.TorusGeometry(.245,.012,6,24),silver)
      rim.rotation.y = Math.PI/2
      rim.position.x = side*width/2
      wheel.add(rim)
      for (let i=0;i<5;i++) {
        const spoke = new T.Mesh(cube,carbon)
        spoke.scale.set(.014,.46,.038)
        spoke.position.x = side*width/2
        spoke.rotation.x = i*Math.PI/5
        wheel.add(spoke)
      }
      const arms = [-.38,.38].map(angle=>{
        const arm = box(carbon,.48*side,.31,z,.86,.055,.056)
        arm.rotation.set(0,angle,0,'YZX')
        return arm
      })
      suspension.push({wheel,arms,tread:wheel.position.x+side*width/2,displacement:0,velocity:0})
      car.add(wheel)
    }
  }
  const shadow = new T.Mesh(new T.CircleGeometry(1,32),
    new T.MeshBasicMaterial({color:0x03081a, transparent:true,opacity:.52}))
  shadow.rotation.x = -Math.PI/2
  shadow.scale.set(1.03,2.64,1)
  shadow.position.y=.023
  car.add(shadow)

  const contact = new T.Vector3()
  const lateral = new T.Vector3()
  const dimRed = new T.Color(0x640710)
  function setWeather(rain:number,flash:number) {
    tread.value=rain
    stripe.color.setHex(0xf0f4fc).lerp(wetBlue,rain)
    tyres.forEach(mesh=>mesh.morphTargetInfluences![0]=rain)
    wingLights.forEach(mesh=>mesh.scale.y=.27*rain)
    rainLight.color.setHex(0xff3422).lerp(dimRed,rain)
    rainLight.color.r += flash*2
  }
  // Keep the shadow and the wheel hubs independent of sprung chassis motion.
  function updateSuspension(station:number,travel:number,dt:number,rain:number) {
    const steps = Math.max(1,Math.ceil(dt*180))
    const h = dt/steps
    for(let i=1;i<=steps;i++) {
      const s = advance(station,travel*(i/steps-1),rain)
      const center = positionAt(s,rain)
      const forward = carHeading(s,rain)
      lateral.set(-forward.z,0,forward.x)
      let heave = 0, pitch = 0, roll = 0
      for(const spring of suspension) {
        const hub = spring.wheel.position
        contact.copy(center).addScaledVector(forward,-hub.z).addScaledVector(lateral,spring.tread)
        const lift = wheelLift(s,contact)
        hub.y = .35+lift
        // Damped spring at each corner, integrated in small time steps so
        // front and rear impacts remain separated even on a slow frame.
        spring.velocity += (660*(lift-spring.displacement)-19*spring.velocity)*h
        spring.displacement += spring.velocity*h
        heave += spring.displacement/4
        pitch -= spring.displacement/(4*hub.z)
        roll += spring.displacement/(4*hub.x)
      }
      body.position.y = heave
      body.rotation.set(pitch,0,roll)
    }
    // Aero load compresses both axles as speed builds on the straights.
    body.position.y -= .032*(speedAt(station,rain)/90)**2
    let impact = 0
    for(const {wheel,arms} of suspension) {
      wheel.rotation.x -= travel/.35
      const hub = wheel.position
      const ride = body.position.y + hub.x*body.rotation.z - hub.z*body.rotation.x
      const compression = hub.y-.35-ride
      impact = Math.max(impact,compression)
      for(const arm of arms) {
        arm.position.y = .31+compression/2
        arm.rotation.z = Math.sign(hub.x)*Math.atan2(compression,.86)
      }
    }
    return impact
  }
  let aeroState = 0
  function setAero(target:number,dt:number) {
    aeroState = dt>0 ? T.MathUtils.damp(aeroState,target,10,dt) : target
    // Rear flap flips upward/open (+X rotation lifts its leading edge); front flaps drop flat.
    rearFlap.rotation.x = .64*aeroState
    frontFlap.rotation.x = .29*aeroState
  }
  return {car,updateSuspension,setWeather,setAero}
}
