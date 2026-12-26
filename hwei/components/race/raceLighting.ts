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
      ? 'attribute float lineOffset; attribute vec2 roadUV; attribute float trackEdge; varying float lane; varying vec2 streetCoord; varying float edgeHalf;\n'
      : ''
    shader.vertexShader = roadVertex+'varying vec3 surface;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`
        #include <begin_vertex>
        surface = (modelMatrix * vec4(position,1.)).xyz;
        ${road ? 'lane = lineOffset; streetCoord = roadUV; edgeHalf = trackEdge;' : ''}
      `)
    shader.fragmentShader = `
      varying vec3 surface;
      uniform vec4 emitters[${count}];
      uniform vec3 radiance[${count}];
      uniform vec4 sparkPositions[${reflectors.length}], tailLight;
      ${road ? `varying float lane; varying vec2 streetCoord; varying float edgeHalf; uniform vec2 water; uniform vec2 crossRanges[${maxCrossings}];` : ''}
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
        if (rs>6965.) seg=10.;
        float bDist = min(rs, ${length.toFixed(1)}-rs);
        bDist = min(bDist, min(abs(rs-680.), abs(rs-1040.)));
        bDist = min(bDist, min(abs(rs-1540.), abs(rs-1900.)));
        bDist = min(bDist, min(abs(rs-2640.), abs(rs-3460.)));
        bDist = min(bDist, min(abs(rs-4560.), abs(rs-5260.)));
        bDist = min(bDist, min(abs(rs-6310.), abs(rs-6965.)));
        float inRoad = smoothstep(8.,15.,bDist);
        // Keep uniform 1.80 m street markings through the Baku Castle section;
        // only clear the starting grid and start/finish line merge.
        float inStartMerge = 1.-smoothstep(14.,30.,min(rs,${length.toFixed(1)}-rs));
        float inGrid = smoothstep(134.,140.,rs)*(1.-smoothstep(314.,320.,rs));
        float clearOuter = max(inGrid, inStartMerge);
        inRoad *= (1.-clearOuter);
        for(int c=0;c<${maxCrossings};c++){
          if(crossRanges[c].y<=0.) continue;
          float ds = abs(rs-crossRanges[c].x);
          ds = min(ds, ${length.toFixed(1)}-ds);
          inRoad *= smoothstep(crossRanges[c].y-1.2,crossRanges[c].y+1.8,ds);
        }
        float wMask = 0., yMask = 0.;
        // Normalize ALL single-car lanes across the entire circuit to a constant
        // 1.80 m width (slightly narrower than the 1.87 m F1 car). Track width
        // changes smoothly via edgeHalf while lane lines stay at fixed 1.80 m intervals.
        const float LANE = 1.80;
        float insideLane = 1.-smoothstep(edgeHalf-.62, edgeHalf-.32, ax);
        float edgeSolid = 1.-smoothstep(.065-fwX,.065+fwX,abs(ax-(edgeHalf-.22)));
        float evenPhase = abs(fract(ax/LANE+.5)-.5)*LANE;
        float oddPhase = abs(fract((ax-.5*LANE)/LANE+.5)-.5)*LANE;
        float evenLines = (1.-smoothstep(.05-fwX,.05+fwX,evenPhase))*step(.5*LANE,ax);
        float oddLines = 1.-smoothstep(.05-fwX,.05+fwX,oddPhase);
        if (seg<0.5 || (seg>0.5 && seg<1.5) || (seg>2.5 && seg<3.5) || (seg>6.5 && seg<7.5)) {
          // Even-lane two-way avenues (8 or 6 lanes): double solid yellow center + 1.80 m dashed white lanes.
          yMask = 1.-smoothstep(.052-fwX,.052+fwX,abs(ax-.14));
          wMask = max(evenLines*dash*insideLane, edgeSolid*.92);
        } else if (seg>5.5 && seg<6.5) {
          // Overpass freeway straight (8 lanes): USA double solid yellow divider + 1.80 m dashed white lanes.
          yMask = 1.-smoothstep(.055-fwX,.055+fwX,abs(ax-.14));
          wMask = max(evenLines*dashWide*insideLane, edgeSolid*.92);
        } else if (seg>3.5 && seg<5.5) {
          // Waterfront corniche & sweepers (7 lanes): uniform 1.80 m one-way dashed lanes.
          wMask = max(oddLines*dashWide*insideLane, edgeSolid*.92);
        } else if (seg>8.5 && seg<9.5) {
          // Underpass return straight (7 lanes): 4+3 split with double solid yellow divider on a 1.80 m lane boundary.
          yMask = 1.-smoothstep(.05-fwX,.05+fwX,abs(abs(rx-.90)-.12));
          float cleanOdd = oddLines*smoothstep(.24,.38,abs(rx-.90));
          wMask = max(cleanOdd*dash*insideLane, edgeSolid*.92);
        } else if (seg>9.5) {
          // Narrow Baku Castle Section: two-way street with one lane per side
          // divided by a double solid yellow center line.
          yMask = 1.-smoothstep(.055-fwX,.055+fwX,abs(ax-.14));
          wMask = edgeSolid*.92;
        } else {
          // Narrow 5-lane urban connector: uniform 1.80 m lanes.
          wMask = max(oddLines*dash*insideLane, edgeSolid*.92);
        }
        float wear = (.76+.20*grit)*(.82+.18*smoothstep(.4,1.8,abs(lane)))*inRoad;
        float edgeWear = (.76+.20*grit)*(.82+.18*smoothstep(.4,1.8,abs(lane)));
        float markDim = 1.-.34*nightRace;
        // High-contrast linear-space white & traffic-yellow markings matching
        // streetLine (0xedf3fa) and streetAmber (0xf2b92e) in both day and night.
        vec3 whiteMark = vec3(.84,.90,.96)*markDim;
        vec3 amberMark = vec3(.88,.58,.06)*markDim;
        // Keep outer track edge lines crisp across the starting grid & final roundabout merge.
        outgoingLight = mix(outgoingLight,amberMark,yMask*wear*.90);
        outgoingLight = mix(outgoingLight,whiteMark,max(wMask*wear, edgeSolid*.92*edgeWear*clearOuter)*.88);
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
