import * as T from 'three'

// Car coordinates are in metres, with the nose pointing down the negative Z axis.
export function makeCar(reflections: (shader:T.WebGLProgramParametersWithUniforms)=>void) {
  const body = new T.Group()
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
  const rubber = new T.MeshPhongMaterial({color: 0x141a24, shininess: 10, specular: 0x282d38})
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
  box(trim,0,.18,-2.41,1.73,.026,.145).rotation.x = -.22
  box(blue,0,.22,-2.31,1.65,.027,.12).rotation.x = -.32
  box(carbon,0,.174,1.94,1.13,.095,.46).rotation.x = -.2
  // A cambered main plane and separated upper flap span the rear endplates.
  shell([[1.78,.658,.777,.752],[1.86,.658,.787,.722],
    [1.98,.658,.806,.746],[2.075,.658,.849,.827]],blue)
  box(blue,0,.875,2.08,1.32,.033,.18).rotation.x = -.49
  box(trim,0,.924,2.156,1.32,.014,.026)
  box(new T.MeshBasicMaterial({color:0xff3422}),0,.29,2.18,.125,.15,.035)

  const wheels: T.Group[] = []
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
      const tire = new T.Mesh(new T.CylinderGeometry(.35,.35,width,32),rubber)
      tire.rotation.z = Math.PI/2
      wheel.add(tire)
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
      for (const angle of [-.38,.38]) {
        box(carbon,.48*side,.31,z,.86,.055,.056).rotation.y = angle
      }
      wheels.push(wheel)
      body.add(wheel)
    }
  }
  const shadow = new T.Mesh(new T.CircleGeometry(1,32),
    new T.MeshBasicMaterial({color:0x03081a, transparent:true,opacity:.52}))
  shadow.rotation.x = -Math.PI/2
  shadow.scale.set(1.03,2.64,1)
  shadow.position.y=.023
  body.add(shadow)
  return {body,wheels}
}
