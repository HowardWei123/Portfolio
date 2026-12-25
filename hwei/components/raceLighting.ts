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
  const maxCrossings = 24
  const crossRanges = Array.from({length:maxCrossings},()=>new T.Vector2(0,0))
  const positions = Array.from({length:count},()=>new T.Vector4())
  const colors = Array.from({length:count},()=>new T.Color(0))
  const asphalt = new T.MeshBasicMaterial()
  function add(station:number,position:T.Vector3,color:T.Color,neon=false) {
    sources.push({station,position,color,neon})
  }
  function setCrossings(list:{s:number,halfLen:number}[]) {
    for(let i=0;i<maxCrossings;i++) {
      const item = list[i]
      if(item) crossRanges[i].set(item.s,item.halfLen)
      else crossRanges[i].set(0,0)
    }
  }

  function apply(shader:T.WebGLProgramParametersWithUniforms, road:boolean) {
    shader.uniforms.emitters={value:positions}
    shader.uniforms.radiance={value:colors}
    shader.uniforms.sparkPositions={value:reflectors}
    shader.uniforms.tailLight={value:tailLight}
    shader.uniforms.water=water
    shader.uniforms.nightRace=night
    if (road) shader.uniforms.crossRanges={value:crossRanges}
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
      ${road ? `varying float lane; varying vec2 streetCoord; uniform vec2 water; uniform vec2 crossRanges[${maxCrossings}];` : ''}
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
        // Medley of distinct city street marking styles so the circuit feels
        // stitched together from multiple city streets rather than one road.
        float rs = streetCoord.x;
        float rx = streetCoord.y;
        float ax = abs(rx);
        float fwX = max(fwidth(rx),.02);
        float fwS = max(fwidth(rs),.06);
        float dashPhase = mod(rs,9.0);
        float dash = (1.-smoothstep(3.4-fwS,3.4+fwS,dashPhase)) *
                     smoothstep(0.,fwS*1.5,dashPhase);
        float dashWide = (1.-smoothstep(4.2-fwS,4.2+fwS,mod(rs,12.0))) *
                         smoothstep(0.,fwS*1.5,mod(rs,12.0));
        // Distinct street segments & crisp ~20 m intersection breaks between them.
        float seg = 0.;
        if (rs>680.) seg=1.;
        if (rs>1040.) seg=2.;
        if (rs>1540.) seg=3.;
        if (rs>1900.) seg=4.;
        if (rs>2640.) seg=5.;
        if (rs>3460.) seg=6.;
        if (rs>4560.) seg=7.;
        if (rs>5260.) seg=8.;
        if (rs>6310.) seg=9.;
        if (rs>7440.) seg=10.;
        float bDist = 99.;
        bDist = min(bDist, min(abs(rs-680.), abs(rs-1040.)));
        bDist = min(bDist, min(abs(rs-1540.), abs(rs-1900.)));
        bDist = min(bDist, min(abs(rs-2640.), abs(rs-3460.)));
        bDist = min(bDist, min(abs(rs-4560.), abs(rs-5260.)));
        bDist = min(bDist, min(abs(rs-6310.), abs(rs-7440.)));
        float inRoad = smoothstep(8.,15.,bDist);
        for(int c=0;c<${maxCrossings};c++){
          if(crossRanges[c].y<=0.) continue;
          float ds = abs(rs-crossRanges[c].x);
          ds = min(ds, ${length.toFixed(1)}-ds);
          inRoad *= smoothstep(crossRanges[c].y-1.2,crossRanges[c].y+1.8,ds);
        }
        float wMask = 0., yMask = 0.;
        float edgeSolid = 1.-smoothstep(.065-fwX,.065+fwX,abs(ax-6.15));
        if (seg<0.5 || seg>8.5 && seg<9.5) {
          // 4-lane two-way boulevard: double amber center + dashed white lanes.
          yMask = 1.-smoothstep(.055-fwX,.055+fwX,abs(ax-.17));
          wMask = max((1.-smoothstep(.06-fwX,.06+fwX,abs(ax-3.25)))*dash, edgeSolid*.85);
        } else if (seg<1.5 || seg>7.5 && seg<8.5) {
          // One-way 3-lane avenue: offset dashed white lanes, no yellow center.
          float shift = seg<1.5 ? 0. : .45;
          wMask = max((1.-smoothstep(.06-fwX,.06+fwX,abs(abs(rx-shift)-2.15)))*dash, edgeSolid*.8);
        } else if (seg<2.5 || seg>9.5) {
          // Narrow 2-lane downtown road: single dashed amber center line.
          yMask = (1.-smoothstep(.06-fwX,.06+fwX,ax))*dashWide;
          wMask = edgeSolid*.7;
        } else if (seg<3.5) {
          // Asymmetric avenue: shifted double amber divider.
          yMask = 1.-smoothstep(.055-fwX,.055+fwX,abs(abs(rx+1.6)-.17));
          wMask = max((1.-smoothstep(.06-fwX,.06+fwX,abs(rx-2.3)))*dash, edgeSolid*.8);
        } else if (seg<4.5) {
          // Waterfront corniche: dashed white center + wide outer edge line.
          wMask = max((1.-smoothstep(.06-fwX,.06+fwX,ax))*dashWide,
                      1.-smoothstep(.08-fwX,.08+fwX,abs(ax-6.0)));
        } else if (seg<5.5) {
          // Wide rotated 4-lane avenue: dashed white lanes only.
          wMask = max((1.-smoothstep(.06-fwX,.06+fwX,abs(ax-2.9)))*dash,
                      (1.-smoothstep(.06-fwX,.06+fwX,ax))*dash*.7);
        } else if (seg<6.5) {
          // Grand straight boulevard: double white median + outer dashed lanes.
          float dblW = 1.-smoothstep(.06-fwX,.06+fwX,abs(ax-.22));
          float outerD = (1.-smoothstep(.06-fwX,.06+fwX,abs(ax-3.45)))*dashWide;
          wMask = max(max(dblW, outerD), edgeSolid*.88);
        } else {
          // Tight urban connector: single faded white center line.
          wMask = max((1.-smoothstep(.055-fwX,.055+fwX,ax))*.85, edgeSolid*.75);
        }
        float wear = (.50+.30*grit)*(.78+.22*smoothstep(.4,1.8,abs(lane)))*inRoad;
        float markDim = 1.-.48*nightRace;
        // Match linear-space sRGB values of streetLine (0xc9d7e6) and streetAmber (0xd1b96d)
        // so track markings blend seamlessly into the surrounding city streets.
        vec3 whiteMark = vec3(.58,.68,.80)*markDim;
        vec3 amberMark = vec3(.63,.48,.15)*markDim;
        outgoingLight = mix(outgoingLight,amberMark,yMask*wear*.64);
        outgoingLight = mix(outgoingLight,whiteMark,wMask*wear*.66);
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
  return {asphalt,add,setCrossings,update,paint:(shader:T.WebGLProgramParametersWithUniforms)=>apply(shader,false)}
}
