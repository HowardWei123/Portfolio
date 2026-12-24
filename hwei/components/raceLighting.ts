import * as T from 'three'
import {length} from './raceRoute'

type Emitter = {station:number, position:T.Vector3, color:T.Color, neon:boolean}

// Share a small set of active light sources between paint and road. Each source
// fades out before leaving the window so a change of lights doesn't pop.
export function raceLighting(reflectors:T.Vector4[],tailLight:T.Vector4) {
  const water = {value:new T.Vector2()}
  const night = {value:0}
  const sources:Emitter[] = []
  const count = 48
  const positions = Array.from({length:count},()=>new T.Vector4())
  const colors = Array.from({length:count},()=>new T.Color(0))
  const asphalt = new T.MeshBasicMaterial()
  function add(station:number,position:T.Vector3,color:T.Color,neon=false) {
    sources.push({station,position,color,neon})
  }

  function apply(shader:T.WebGLProgramParametersWithUniforms, road:boolean) {
    shader.uniforms.emitters={value:positions}
    shader.uniforms.radiance={value:colors}
    shader.uniforms.sparkPositions={value:reflectors}
    shader.uniforms.tailLight={value:tailLight}
    shader.uniforms.water=water
    shader.uniforms.nightRace=night
    const roadVertex = road
      ? 'attribute float lineOffset; attribute vec2 roadUV; varying float lane; varying vec2 streetCoord;\n'
      : ''
    shader.vertexShader = roadVertex+'varying vec3 surface;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`
        #include <begin_vertex>
        surface = (modelMatrix * vec4(position,1.)).xyz;
        ${road ? 'lane = lineOffset; streetCoord = roadUV;' : ''}
      `)
    shader.fragmentShader = `
      varying vec3 surface;
      uniform vec4 emitters[${count}];
      uniform vec3 radiance[${count}];
      uniform vec4 sparkPositions[${reflectors.length}], tailLight;
      ${road ? 'varying float lane; varying vec2 streetCoord; uniform vec2 water;' : ''}
      uniform float nightRace;
    `+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 eye = normalize(cameraPosition-surface);
      vec3 n = ${road ? 'vec3(0.,1.,0.)' : 'inverseTransformDirection(normal, viewMatrix)'};
      vec3 reflected = reflect(-eye,n);
      float edge = 1.-clamp(dot(n,eye),0.,1.);
      ${road ? `
        vec3 p = fract(vec3(surface.xzx)*vec3(14.13,17.73,21.39));
        p += dot(p,p.yzx+19.19);
        float grit = fract((p.x+p.y)*p.z);
        // The signed offset follows both sides of the driven line through
        // each apex. Break up the edges with fixed patches of road texture.
        float patchiness = sin(dot(surface.xz,vec2(.48,.27))) *
                           cos(dot(surface.xz,vec2(.16,-.85)));
        float width = 1.2+.85*(1.-water.x)+.26*patchiness+.12*(grit-.5);
        float shoulder = smoothstep(width-.65,width+.75,abs(lane));
        float wetness = mix(water.x,water.y,shoulder);
        outgoingLight *= .92 + .16*grit;
        // City street markings underneath the temporary race circuit layout.
        // Weathered slightly by tyre grit and rubber along the racing groove.
        float rs = streetCoord.x;
        float rx = streetCoord.y;
        float ax = abs(rx);
        float fwX = max(fwidth(rx),.02);
        float fwS = max(fwidth(rs),.06);
        float dashPhase = mod(rs,9.0);
        float dash = (1.-smoothstep(3.4-fwS,3.4+fwS,dashPhase)) *
                     smoothstep(0.,fwS*1.5,dashPhase);
        float centerDouble = 1.-smoothstep(.055-fwX,.055+fwX,abs(ax-.17));
        float laneDash = (1.-smoothstep(.06-fwX,.06+fwX,abs(ax-3.25)))*dash;
        float edgeSolid = 1.-smoothstep(.065-fwX,.065+fwX,abs(ax-6.15));
        float wear = (.56+.34*grit)*(.78+.22*smoothstep(.4,1.8,abs(lane)));
        float markDim = mix(1.,.55,nightRace);
        vec3 whiteMark = vec3(.79,.84,.89)*markDim;
        vec3 amberMark = vec3(.76,.67,.40)*markDim;
        outgoingLight = mix(outgoingLight,amberMark,centerDouble*wear*.68);
        outgoingLight = mix(outgoingLight,whiteMark,max(laneDash,edgeSolid*.85)*wear*.62);
        outgoingLight *= 1.-.33*wetness;
        outgoingLight += vec3(.055,.084,.12)*wetness*edge*edge*(1.-nightRace);
        vec2 ray = normalize(eye.xz+vec2(.0001));
        // Project each source's mirror image along the viewing ray.
        for(int j=0;j<=${reflectors.length};j++){
          vec4 source = tailLight;
          if(j<${reflectors.length}) source = sparkPositions[j];
          if(source.w<=0.) continue;
          vec2 offset = surface.xz-source.xz-eye.xz*max(source.y-surface.y,.05)/max(eye.y,.12);
          float along = dot(offset,ray);
          float across = dot(offset,vec2(-ray.y,ray.x));
          float blur = 1.+wetness;
          float shine = exp(-(across*across*25.+along*along*2.)/blur);
          vec3 tint = j==${reflectors.length} ? vec3(1.,.005,.001) : vec3(1.,.32,.03);
          outgoingLight += tint*source.w*shine*(.55+.7*grit)*(.35+nightRace*.85)*blur;
        }
      ` : ''}
      for(int i=0;i<${count};i++) {
        if(radiance[i].r+radiance[i].g+radiance[i].b<=0.) continue;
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
          outgoingLight += energy * (.048*l.y + (.13+.79*edge+wetness*.72)*sheen*(.56+.54*grit));
        ` : `
          outgoingLight += energy * (max(dot(n,l),0.)*vec3(.009,.032,.14)
            + pow(spec,32.)*(.22+.58*edge) + pow(spec,108.)*.82);
        `}
      }
      #include <opaque_fragment>
    `)
  }
  asphalt.onBeforeCompile = shader=>apply(shader,true)
  function update(s:number,phase:number,lineWater:number,standingWater:number) {
    water.value.set(lineWater,standingWater)
    night.value=phase
    const power = Math.max(standingWater*.18,T.MathUtils.smoothstep(phase,.29,.88))
    // Keep lights illuminated well beyond the fog horizon so the road ahead
    // is already lit before entering view instead of switching on sequentially.
    const active:{source:Emitter,delta:number,fade:number}[] = []
    for(const source of sources) {
      const delta = (source.station-s+1.5*length)%length-length/2
      if(delta < -60 || delta > 340) continue
      const fade = T.MathUtils.smoothstep(delta,-60,-25)*(1-T.MathUtils.smoothstep(delta,260,340))
      active.push({source,delta,fade})
    }
    if(active.length>count) {
      active.sort((a,b)=>Math.abs(a.delta-110)-Math.abs(b.delta-110))
    }
    const n = Math.min(active.length,count)
    for(let i=0;i<n;i++) {
      const {source,fade} = active[i]
      const {x,y,z} = source.position
      positions[i].set(x,y,z,Number(source.neon))
      colors[i].copy(source.color).multiplyScalar(power*fade*(source.neon ? .86 : 1.25))
    }
    for(let i=n;i<count;i++) colors[i].setScalar(0)
  }
  return {asphalt,add,update,paint:(shader:T.WebGLProgramParametersWithUniforms)=>apply(shader,false)}
}
