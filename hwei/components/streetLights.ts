import * as T from 'three'

// Reuse one window shader across the whole skyline. Window spacing is in
// world units so towers of different heights still have uniform storeys.
export function streetLights() {
  const power = {value: 0}
  const glass = new T.MeshBasicMaterial()
  glass.onBeforeCompile = shader => {
    shader.uniforms.power = power
    shader.vertexShader = 'varying vec3 facade;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', `
        #include <begin_vertex>
        vec3 size = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        facade = vec3(uv * vec2(dot(abs(normal.xz), size.zx),size.y), instanceMatrix[3].x);
      `)
    shader.fragmentShader = 'varying vec3 facade; uniform float power;\n' +
      shader.fragmentShader.replace('#include <opaque_fragment>', `
        vec2 cell = facade.xy / vec2(2.4,3.25);
        float seed = fract(facade.z*.747);
        float random = fract(sin(dot(floor(cell),vec2(17.,45.)) + seed)*1389.);
        vec2 edge = abs(fract(cell)-.5);
        float pane = (1.-smoothstep(.31,.42,edge.x))*(1.-smoothstep(.21,.34,edge.y));
        float detail = 1.-smoothstep(.32,1.2,length(fwidth(cell)));
        vec3 wall = mix(vec3(.13,.25,.4), vec3(.48,.63,.72),seed);
        vec3 lit = mix(vec3(.2,.68,1.),vec3(1.,.65,.28),step(.54,seed));
        outgoingLight = mix(wall,wall*.047,power);
        outgoingLight += pane*detail*mix(vec3(.14,.19,.23),lit*step(.48,random)*.87,power);
        #include <opaque_fragment>
      `)
  }
  const cyan = new T.MeshBasicMaterial()
  const pink = new T.MeshBasicMaterial()
  const gold = new T.MeshBasicMaterial()
  const water = new T.MeshBasicMaterial()
  const neon = [cyan,pink,gold]
  function update(phase:number) {
    power.value = T.MathUtils.smoothstep(phase,.2,.86)
    cyan.color.setHex(0x44eaff).multiplyScalar(.56+.44*power.value)
    pink.color.setHex(0xff539f).multiplyScalar(.58+.42*power.value)
    gold.color.setHex(0xffbc55).multiplyScalar(.72+.28*power.value)
    water.color.setHex(0x20bcd6).multiplyScalar(1-.9*power.value)
  }
  return {glass,cyan,pink,gold,water,neon,update}
}
