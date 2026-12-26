import * as T from 'three'

// Follow the camera's position only. Sky directions stay fixed in world space.
export function createSky(scene: T.Scene) {
  const phase = { value: 0 }
  const rain = { value: 0 }
  const horizon = { value: new T.Color() }
  const solar = { value: new T.Vector3() }
  const material = new T.ShaderMaterial({
    uniforms: { phase, horizon, solar, rain },
    side: T.BackSide,
    depthWrite: false,
    vertexShader: `
      varying vec3 ray;
      void main() {
        ray = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform float phase, rain;
      uniform vec3 horizon, solar;
      varying vec3 ray;
      float hash(vec2 p) {
        vec3 q = fract(p.xyx * vec3(.1031, .1030, .0973));
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      float noise(vec2 p) {
        vec2 f = fract(p), i = floor(p);
        f = f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
                   mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
      }
      void main() {
        vec3 d = normalize(ray);
        float h = max(d.y,0.);
        float dusk = min(1.,3.*min(phase,1.-phase));
        vec3 top = mix(vec3(.065,.32,.86),vec3(.002,.004,.025),phase);
        top = mix(top,vec3(.095,.049,.24),dusk);
        vec3 sky = mix(horizon,top,1.-exp(-h*8.));
        float night = smoothstep(.6,1.,phase);
        vec2 grid = vec2(atan(d.z,d.x),asin(d.y))*105.;
        float star = step(.974,hash(floor(grid))) * (1.-smoothstep(.03,.21,length(fract(grid)-.5)));
        sky += night*star*smoothstep(.015,.12,h);
        vec3 moon = normalize(vec3(.47,phase*.57-.415,-1.));
        float sunDist = length(d-solar), moonDist = length(d-moon);
        sky += vec3(1.,.64,.24)*(1.-smoothstep(.5,.75,phase))*
          (.46*exp(-13.*sunDist)+2.*(1.-smoothstep(.036,.04,sunDist)));
        sky += vec3(.7,.85,1.)*night*(.18*exp(-22.*moonDist)+1.-smoothstep(.027,.031,moonDist));
        vec2 p = d.xz/(h+.16)*2.;
        float clouds = noise(p)*.6 + noise(p*2.7)*.28 + noise(p*6.)*.12;
        vec3 tint = mix(vec3(1.),vec3(.045,.065,.14),phase);
        sky = mix(sky,tint,.58*smoothstep(.52,.78,clouds)*smoothstep(.02,.13,h));
        sky = mix(sky,horizon*(.55+.64*clouds),rain*.96);

        // Low, overlapping multi-peak mountain ridges with dark heavily vegetated
        // silhouettes: subtle contrast by day, blending into the night sky, and
        // barely visible through rain haze. Kept well below moon and stars.
        float az = atan(d.z,d.x);
        float ridgeFar = .044 + .026*sin(az*3.+.6) + .018*sin(az*7.-1.2) + .010*abs(sin(az*11.+.3));
        float ridgeMid = .029 + .018*sin(az*4.-.9) + .014*abs(cos(az*6.+.8)) + .008*sin(az*15.);
        float ridgeNear = .017 + .009*sin(az*5.+1.7) + .007*cos(az*13.-.4);
        float cityStep = hash(vec2(floor(az*44.),3.7));
        float skyline = .011 + .020*step(.42,cityStep)*cityStep;
        float treeline = .008 + .006*(.5+.5*sin(az*65.))*noise(vec2(az*18.,2.1));
        vec3 colFar = mix(vec3(.19,.25,.26),vec3(.009,.014,.032),phase);
        vec3 colMid = mix(vec3(.11,.17,.16),vec3(.006,.010,.024),phase);
        vec3 colNear = mix(vec3(.06,.11,.095),vec3(.004,.007,.018),phase);
        colFar = mix(colFar,vec3(.035,.048,.062),dusk*.55);
        colMid = mix(colMid,vec3(.022,.034,.046),dusk*.55);
        colNear = mix(colNear,vec3(.014,.024,.032),dusk*.55);
        // Rain haze washes the peaks out until they are just barely visible.
        colFar = mix(colFar,horizon*.94,rain*.92);
        colMid = mix(colMid,horizon*.91,rain*.89);
        colNear = mix(colNear,horizon*.88,rain*.86);
        // Blend slightly with the horizon so daylight reads as forested distance
        // while keeping dark peaks blended cleanly into the night sky.
        float farMix = mix(.74,.96,phase);
        float midMix = mix(.86,.98,phase);
        float nearMix = mix(.92,1.,phase);
        float mFar = smoothstep(ridgeFar+.0022,ridgeFar-.0012,h);
        sky = mix(sky,mix(horizon,colFar,farMix),mFar);
        float mMid = smoothstep(ridgeMid+.0020,ridgeMid-.0010,h);
        sky = mix(sky,mix(horizon,colMid,midMix),mMid);
        float nearH = max(max(ridgeNear,skyline),treeline);
        float mNear = smoothstep(nearH+.0016,nearH-.0009,h);
        sky = mix(sky,mix(horizon,colNear,nearMix),mNear);
        // Keep only a whisper of crest definition in dry daylight.
        float eVis = (1.-phase)*(1.-rain*.9)*.14;
        sky = mix(sky,colMid*.7,smoothstep(.0024,0.,abs(h-ridgeMid))*eVis);
        sky = mix(sky,colFar*.75,smoothstep(.0026,0.,abs(h-ridgeFar))*eVis);

        gl_FragColor = vec4(sky,1.);
        #include <colorspace_fragment>
      }`
  })
  const dome = new T.Mesh(new T.SphereGeometry(350,48,24),material)
  dome.renderOrder = -1
  scene.add(dome)
  return (camera:T.Camera, sun:T.DirectionalLight, fog:T.Fog, progress:number, wet:number) => {
    rain.value = wet
    dome.position.copy(camera.position)
    phase.value = progress
    horizon.value.copy(fog.color)
    solar.value.set(-.22,.158-.3*progress,-1).normalize()
    sun.position.copy(solar.value).setY(Math.max(.18,solar.value.y+.23))
  }
}
