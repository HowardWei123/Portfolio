import * as T from 'three'

// Follow the camera's position only. Sky directions stay fixed in world space.
export function createSky(scene: T.Scene) {
  const phase = { value: 0 }
  const horizon = { value: new T.Color() }
  const solar = { value: new T.Vector3() }
  const material = new T.ShaderMaterial({
    uniforms: { phase, horizon, solar },
    side: T.BackSide,
    depthWrite: false,
    vertexShader: `
      varying vec3 ray;
      void main() {
        ray = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform float phase;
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
        gl_FragColor = vec4(sky,1.);
        #include <colorspace_fragment>
      }`
  })
  const dome = new T.Mesh(new T.SphereGeometry(350,48,24),material)
  dome.renderOrder = -1
  scene.add(dome)
  return (camera:T.Camera, sun:T.DirectionalLight, fog:T.Fog, progress:number) => {
    dome.position.copy(camera.position)
    phase.value = progress
    horizon.value.copy(fog.color)
    solar.value.set(-.22,.158-.3*progress,-1).normalize()
    sun.position.copy(solar.value).setY(Math.max(.18,solar.value.y+.23))
  }
}
