import * as T from 'three'
import {length} from './raceRoute'

type Emitter = {station:number, position:T.Vector3, color:T.Color, neon:boolean}

// Share a small set of active light sources between paint and road. Each source
// fades out before leaving the window so a change of lights doesn't pop.
export function raceLighting() {
  const sources:Emitter[] = []
  const count = 20
  const positions = Array.from({length:count},()=>new T.Vector4())
  const colors = Array.from({length:count},()=>new T.Color(0))
  const asphalt = new T.MeshBasicMaterial()
  function add(station:number,position:T.Vector3,color:T.Color,neon=false) {
    sources.push({station,position,color,neon})
  }

  function apply(shader:T.WebGLProgramParametersWithUniforms, road:boolean) {
    shader.uniforms.emitters={value:positions}
    shader.uniforms.radiance={value:colors}
    shader.vertexShader = 'varying vec3 surface;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`
        #include <begin_vertex>
        surface = (modelMatrix * vec4(position,1.)).xyz;
      `)
    shader.fragmentShader = `
      varying vec3 surface;
      uniform vec4 emitters[${count}];
      uniform vec3 radiance[${count}];
    `+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 eye = normalize(cameraPosition-surface);
      vec3 n = ${road ? 'vec3(0.,1.,0.)' : 'inverseTransformDirection(normal, viewMatrix)'};
      vec3 reflected = reflect(-eye,n);
      float edge = 1.-clamp(dot(n,eye),0.,1.);
      ${road ? `
        vec3 p = fract(vec3(surface.xzx)*vec3(14.13,17.73,21.39));
        p += dot(p,p.yzx+19.19);
        float grit = fract((p.x+p.y)*p.z);
        outgoingLight *= .92 + .16*grit;
      ` : ''}
      for(int i=0;i<${count};i++) {
        vec3 delta = emitters[i].xyz-surface;
        float neon = emitters[i].w;
        float dist2 = max(dot(delta,delta),.1);
        vec3 l = delta*inversesqrt(dist2);
        vec3 energy = radiance[i] * (mix(135.,1150.,neon)/dist2);
        float spec = max(dot(reflected,l),0.);
        ${road ? `
          // Rough asphalt stretches the reflected lights along the viewing ray.
          float streak = spec;
          float side = reflected.x*l.z-reflected.z*l.x;
          float sheen = pow(max(streak,0.),5.) * exp(-side*side*65.);
          outgoingLight += energy * (.048*l.y + (.13+.79*edge)*sheen*(.56+.54*grit));
        ` : `
          outgoingLight += energy * (max(dot(n,l),0.)*vec3(.009,.032,.14)
            + pow(spec,32.)*(.22+.58*edge) + pow(spec,108.)*.82);
        `}
      }
      #include <opaque_fragment>
    `)
  }
  asphalt.onBeforeCompile = shader=>apply(shader,true)
  function update(s:number,phase:number) {
    const power = T.MathUtils.smoothstep(phase,.29,.88)
    let i=0
    for(const source of sources) {
      const delta = (source.station-s+1.5*length)%length-length/2
      if(delta < -52 || delta > 95) continue
      const fade = T.MathUtils.smoothstep(delta,-52,-25)*(1-T.MathUtils.smoothstep(delta,60,95))
      const {x,y,z} = source.position
      positions[i].set(x,y,z,Number(source.neon))
      colors[i].copy(source.color).multiplyScalar(power*fade*(source.neon ? .86 : 1.25))
      if(++i===count) break
    }
    for(;i<count;i++) colors[i].setScalar(0)
  }
  return {asphalt,add,update,paint:(shader:T.WebGLProgramParametersWithUniforms)=>apply(shader,false)}
}
