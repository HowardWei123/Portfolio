import * as T from 'three'
import {advance,carHeading,positionAt,speedAt} from './raceRoute'
import {wheelLift} from './raceKerbs'

// Car coordinates are in metres, with the nose pointing down the negative Z axis.
export function makeCar(reflections: (shader:T.WebGLProgramParametersWithUniforms)=>void) {
  const car = new T.Group()
  const body = new T.Group()
  const frontWing = new T.Group(), rearWing = new T.Group()
  body.add(frontWing,rearWing)
  car.add(body)
  // Simplified RB22-inspired livery: deep metallic cobalt-blue bodywork,
  // crisp white replacing the yellow accents (nose spine, airbox/roll-hoop,
  // halo, wing edge trims), subtle bold red racing accents, no sponsors/logos.
  // Deep metallic cobalt-blue bodywork with painted-on RB22-inspired white & red livery
  // (zero raised stripe pipes or z-fighting; colors follow detached part geometry via local position).
  const blue = new T.MeshPhongMaterial({color: 0x061b5e, shininess: 92, specular: 0x5684e8})
  blue.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 vCarPos;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n vCarPos = position;',
    )
    shader.fragmentShader = 'varying vec3 vCarPos;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        // 1) White nose crest + flanking red pinstripes (z in [-2.73, -0.78])
        float noseT = clamp((-vCarPos.z - 0.80) / 1.92, 0.0, 1.0);
        float noseHalfW = mix(0.150, 0.058, noseT);
        float onNose = smoothstep(-0.74, -0.88, vCarPos.z) * (1.0 - smoothstep(-2.70, -2.74, vCarPos.z));
        float noseTopY = mix(0.470, 0.145, noseT);
        float noseWhite = onNose * smoothstep(noseTopY - 0.012, noseTopY + 0.012, vCarPos.y)
          * (1.0 - smoothstep(noseHalfW - 0.012, noseHalfW + 0.008, abs(vCarPos.x)));
        float noseRed = onNose * smoothstep(noseTopY - 0.048, noseTopY - 0.010, vCarPos.y)
          * (1.0 - smoothstep(0.012, 0.022, abs(abs(vCarPos.x) - (noseHalfW + 0.020))));

        // 2) White airbox / roll-hoop painted top zone + crisp red divider stripe
        float inAirboxZ = smoothstep(-0.04, 0.04, vCarPos.z) * (1.0 - smoothstep(0.62, 0.78, vCarPos.z));
        float airboxCutY = 0.715 - 0.13 * max(0.0, vCarPos.z - 0.25);
        float inBodyX = 1.0 - smoothstep(0.21, 0.24, abs(vCarPos.x));
        float airboxWhite = inAirboxZ * inBodyX * smoothstep(airboxCutY - 0.012, airboxCutY + 0.012, vCarPos.y);
        float airboxRed = inAirboxZ * inBodyX * (1.0 - smoothstep(0.016, 0.028, abs(vCarPos.y - (airboxCutY - 0.020))));

        // 3) Sidepod swept double racing stripe (white lower, red upper)
        float inPodZ = smoothstep(-0.34, -0.22, vCarPos.z) * (1.0 - smoothstep(0.88, 1.18, vCarPos.z));
        float podY = 0.375 - 0.075 * clamp((vCarPos.z + 0.30) / 1.30, 0.0, 1.0);
        float onPod = smoothstep(0.29, 0.35, abs(vCarPos.x)) * (1.0 - smoothstep(0.57, 0.62, vCarPos.y));
        float podWhite = inPodZ * onPod * (1.0 - smoothstep(0.018, 0.028, abs(vCarPos.y - podY)));
        float podRed = inPodZ * onPod * (1.0 - smoothstep(0.016, 0.026, abs(vCarPos.y - (podY + 0.046))));

        // 4) Painted white top ridge along the halo front pylon & horizontal arms
        float onPylon = smoothstep(-0.94, -0.88, vCarPos.z) * (1.0 - smoothstep(-0.46, -0.40, vCarPos.z));
        float pylonTop = mix(0.535, 0.822, clamp((vCarPos.z + 0.94) / 0.48, 0.0, 1.0));
        float pylonWhite = onPylon * (1.0 - smoothstep(0.014, 0.024, abs(vCarPos.x))) * smoothstep(pylonTop - 0.018, pylonTop + 0.002, vCarPos.y);
        float onHaloArms = smoothstep(-0.48, -0.42, vCarPos.z) * (1.0 - smoothstep(0.14, 0.21, vCarPos.z))
          * (1.0 - step(0.06, vCarPos.z) * (1.0 - smoothstep(0.16, 0.20, abs(vCarPos.x))));
        float armTop = 0.822 - 0.055 * max(0.0, vCarPos.z + 0.42);
        float haloWhite = onHaloArms * smoothstep(armTop - 0.008, armTop + 0.006, vCarPos.y) * (1.0 - smoothstep(0.32, 0.35, abs(vCarPos.x)));

        // 5) Crisp painted white leading-edge brow on each wing mirror
        float onMirror = smoothstep(0.36, 0.39, abs(vCarPos.x)) * smoothstep(-0.74, -0.70, vCarPos.z) * (1.0 - smoothstep(-0.56, -0.54, vCarPos.z));
        float mirrorWhite = onMirror * smoothstep(0.594, 0.606, vCarPos.y);

        vec3 paintWhite = vec3(0.90, 0.93, 0.98);
        vec3 paintRed = vec3(0.74, 0.012, 0.021);
        float whiteMask = clamp(max(max(max(noseWhite, airboxWhite), podWhite), max(max(haloWhite, pylonWhite), mirrorWhite)), 0.0, 1.0);
        float redMask = clamp(max(max(noseRed, airboxRed), podRed), 0.0, 1.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, paintWhite, whiteMask);
        diffuseColor.rgb = mix(diffuseColor.rgb, paintRed, redMask);
      `)
      .replace('#include <opaque_fragment>', `
        float grazing = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        outgoingLight += vec3(.018,.098,.38) * pow(grazing, 2.2);
        #include <opaque_fragment>
      `)
    reflections(shader)
  }
  const liveryWhite = new T.MeshPhongMaterial({color: 0xf4f7fc, shininess: 68, specular: 0xffffff})
  const liveryRed = new T.MeshPhongMaterial({color: 0xe01c28, shininess: 72, specular: 0xff8088})
  const helmetRed = new T.MeshPhongMaterial({color: 0xd91a24, shininess: 95, specular: 0xff9b9b})
  const visor = new T.MeshPhongMaterial({color: 0x0c1322, shininess: 120, specular: 0x8cc2ff})
  const carbon = new T.MeshPhongMaterial({color: 0x10182d})
  const trim = new T.MeshPhongMaterial({color: 0x1c52b8, specular: 0x7eb8ff})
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

  // Smooth aerodynamic cross-section loft with optional longitudinal Catmull-Rom
  // resampling so nose, monocoque, sidepods, and engine cover flow without hard creases.
  function shell(sections: number[][], mat: T.Material, smoothSteps = 0, ringSegments = 20, parent: T.Object3D = body) {
    let rows = sections
    if (smoothSteps > 0 && sections.length >= 3) {
      const count = (sections.length - 1) * smoothSteps + 1
      const cA = new T.CatmullRomCurve3(sections.map(s => new T.Vector3(s[0], s[1], s[2])), false, 'centripetal')
      const cB = new T.CatmullRomCurve3(sections.map(s => new T.Vector3(s[3], s[4] ?? 0, 0)), false, 'centripetal')
      rows = Array.from({length: count}, (_, i) => {
        const t = i / (count - 1)
        const a = cA.getPoint(t), b = cB.getPoint(t)
        return [a.x, Math.max(.004, a.y), a.z, b.x, b.y]
      })
    }
    const ring: [number, number][] = []
    for (let j = 0; j < ringSegments; j++) {
      const theta = -Math.PI/2 + (j / ringSegments) * Math.PI * 2
      const sx = Math.sin(theta)
      const cy = Math.cos(theta)
      // Slightly fuller upper crown, softly flattened bottom edge resting on the floor.
      const x = Math.sign(sx) * Math.pow(Math.abs(sx), .82)
      const yRaw = (.5 - .5 * cy)
      const y = Math.pow(yRaw, cy > 0 ? .72 : .88)
      ring.push([x, y])
    }
    const points: number[] = [], indices: number[] = []
    rows.forEach(([z, w, h, base, center = 0], i) => {
      const spanY = Math.max(.004, h - base)
      const count = ring.length
      for (let j = 0; j < count; j++) {
        const [rx, ry] = ring[j]
        points.push(center + rx * w, base + ry * spanY, z)
        // Front cap normal points -Z; rear cap normal points +Z.
        if (i === 0 && j > 0 && j < count - 1) indices.push(0, j + 1, j)
        if (i === rows.length - 1 && j > 0 && j < count - 1) {
          const k = i * count
          indices.push(k, k + j, k + j + 1)
        }
        if (!i) continue
        const a = i * count + j, b = i * count + (j + 1) % count
        // Outward-facing side winding for front-to-rear (+Z) lofted rings.
        indices.push(a - count, b, a, b, a - count, b - count)
      }
    })
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    const mesh = new T.Mesh(geometry, mat)
    parent.add(mesh)
    return mesh
  }

  // Swept elliptical tube along a 3D spline with up-stabilized frames (zero twist).
  // Supports per-point [rx, ry] tapering for sculpted F1 halo pylons and mirror stays.
  function aeroTube(
    pts: T.Vector3[],
    radii: (t: number) => [number, number],
    mat: T.Material,
    segs = 28,
    radialSegs = 12,
    parent: T.Object3D = body,
    closed = false,
  ) {
    const curve = new T.CatmullRomCurve3(pts, closed, 'centripetal')
    const vertices: number[] = [], indices: number[] = []
    const worldUp = new T.Vector3(0, 1, 0)
    const fallback = new T.Vector3(1, 0, 0)
    const sideV = new T.Vector3(), upV = new T.Vector3()
    const rings = closed ? segs : segs + 1
    for (let i = 0; i < rings; i++) {
      const t = closed ? i / segs : i / segs
      const p = curve.getPoint(t)
      const tangent = curve.getTangent(t).normalize()
      const ref = Math.abs(tangent.dot(worldUp)) > .92 ? fallback : worldUp
      sideV.crossVectors(tangent, ref).normalize()
      upV.crossVectors(sideV, tangent).normalize()
      const [rx, ry] = radii(t)
      for (let j = 0; j < radialSegs; j++) {
        const a = (j / radialSegs) * Math.PI * 2
        const cx = Math.cos(a) * rx
        const cy = Math.sin(a) * ry
        vertices.push(
          p.x + sideV.x * cx + upV.x * cy,
          p.y + sideV.y * cx + upV.y * cy,
          p.z + sideV.z * cx + upV.z * cy,
        )
      }
    }
    const maxI = closed ? segs : segs
    for (let i = 0; i < maxI; i++) {
      const nextI = closed ? (i + 1) % segs : i + 1
      for (let j = 0; j < radialSegs; j++) {
        const nj = (j + 1) % radialSegs
        const a = i * radialSegs + j, b = i * radialSegs + nj
        const c = nextI * radialSegs + j, d = nextI * radialSegs + nj
        indices.push(a, c, b, b, c, d)
      }
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
    geo.setIndex(indices)
    geo.computeVertexNormals()
    const mesh = new T.Mesh(geo, mat)
    parent.add(mesh)
    return mesh
  }

  const nose = new T.Group(), tail = new T.Group()
  body.add(nose,tail)
  // Keep the survival cell and tapered undertray intact when outer panels break off.
  shell([[-1.35,.15,.18,.08],[-.55,.29,.165,.07],[.55,.29,.16,.07],[1.86,.155,.165,.09]],carbon,2,18)
  // Smoothly sculpted cobalt monocoque tub rising around the cockpit shoulders and tapering aft.
  shell([
    [-1.48,.182,.425,.205],
    [-1.08,.22,.49,.17],
    [-.78,.26,.54,.145],
    [-.45,.29,.555,.13],
    [.08,.29,.575,.13],
    [.62,.25,.49,.13],
    [1.22,.20,.35,.13],
    [1.92,.14,.28,.13],
  ],blue,3,22)
  // Sculpted tapered nose cone (detachable as one nose assembly; white spine & red pinstripes are painted on).
  shell([[-2.72,.072,.175,.112],[-2.35,.108,.252,.138],[-1.88,.148,.348,.172],[-1.45,.182,.428,.205]],blue,3,20,nose)

  // Continuous cobalt roll-hoop / engine cowling (white shroud & red divider stripe are painted on).
  shell([
    [-.02,.18,.62,.35],
    [.13,.192,.95,.36],
    [.30,.19,.996,.34],
    [.66,.176,.905,.29],
  ],blue,3,22)
  shell([
    [.65,.176,.905,.29],
    [1.16,.138,.69,.22],
    [1.62,.092,.51,.18],
    [1.92,.064,.40,.16],
  ],blue,3,20,tail)
  // Solid tapered rear crash structure connecting the tail seamlessly to the rear rain light.
  shell([
    [1.76,.085,.355,.16],
    [1.98,.070,.348,.175],
    [2.165,.060,.340,.20],
  ],carbon,2,16)
  // Rounded-arch F1 airbox intake opening sculpted to match the roll-hoop contour.
  const airboxShape = new T.Shape()
  airboxShape.moveTo(-.088,-.042)
  airboxShape.quadraticCurveTo(0,-.055,.088,-.042)
  airboxShape.quadraticCurveTo(.095,.022,.058,.062)
  airboxShape.quadraticCurveTo(0,.095,-.058,.062)
  airboxShape.quadraticCurveTo(-.095,.022,-.088,-.042)
  const airboxGeo = new T.ExtrudeGeometry(airboxShape,{depth:.04,bevelEnabled:true,bevelThickness:.008,bevelSize:.006,bevelSegments:2})
  const intake = new T.Mesh(airboxGeo,carbon)
  intake.position.set(0,.835,.018)
  body.add(intake)
  // Thin sculpted aerodynamic red shark fin flowing cleanly along the spine.
  const finShape = new T.Shape()
  finShape.moveTo(.46,.88)
  finShape.quadraticCurveTo(.95,.90,1.52,.66)
  finShape.lineTo(1.78,.47)
  finShape.lineTo(1.72,.36)
  finShape.quadraticCurveTo(1.05,.55,.52,.66)
  finShape.closePath()
  const finGeo = new T.ExtrudeGeometry(finShape,{depth:.02,bevelEnabled:true,bevelThickness:.006,bevelSize:.006,bevelSegments:2})
  finGeo.rotateY(-Math.PI/2)
  finGeo.translate(.01,0,0)
  const sharkFin = new T.Mesh(finGeo,liveryRed)
  tail.add(sharkFin)

  const flanks = [-1,1].map(side=>{
    const pod = new T.Group(), board = new T.Group()
    body.add(pod,board)
    // Smoothly undercut Coke-bottle sidepods with rounded shoulders & tapered rear exit.
    const sections = [
      [-.43,.06,.48,.22,.30*side],
      [-.30,.19,.555,.195,.405*side],
      [-.10,.24,.582,.16,.435*side],
      [.24,.215,.535,.135,.415*side],
      [.72,.145,.41,.13,.325*side],
      [1.28,.045,.295,.13,.225*side],
    ]
    shell(sections,blue,3,22,pod)
    // Short swept vanes below the inlet, curving out toward the pod shoulder.
    shell([[-.74,.012,.16,.105,.34*side],[-.63,.018,.305,.095,.41*side],
      [-.46,.019,.285,.09,.54*side],[-.28,.014,.185,.09,.61*side],
      [.02,.009,.14,.105,.65*side]],trim,2,14,board)
    // Swept leading edge, raised outer lip and a tapered exit ahead of the rear tyre.
    shell([[-.74,.025,.12,.095,.33*side],[-.6,.12,.12,.08,.395*side],
      [-.39,.22,.115,.07,.48*side],[-.05,.25,.125,.067,.5*side],
      [.42,.23,.135,.07,.47*side],[.91,.176,.152,.085,.39*side],
      [1.25,.095,.17,.115,.305*side]],carbon,2,16,board)
    shell([[-.42,.008,.123,.085,.666*side],[-.08,.018,.151,.081,.732*side],
      [.4,.015,.162,.087,.69*side],[.9,.008,.155,.103,.556*side]],trim,2,12,board)
    // Sidepod-shaped cooling inlet matching the overhanging upper lip and undercut lower contour.
    const inletShape = new T.Shape()
    if (side > 0) {
      inletShape.moveTo(-.12,.048)
      inletShape.quadraticCurveTo(.04,.062,.16,.042)
      inletShape.quadraticCurveTo(.17,-.015,.08,-.046)
      inletShape.quadraticCurveTo(-.04,-.062,-.115,-.038)
      inletShape.quadraticCurveTo(-.13,.005,-.12,.048)
    } else {
      inletShape.moveTo(.12,.048)
      inletShape.quadraticCurveTo(-.04,.062,-.16,.042)
      inletShape.quadraticCurveTo(-.17,-.015,-.08,-.046)
      inletShape.quadraticCurveTo(.04,-.062,.115,-.038)
      inletShape.quadraticCurveTo(.13,.005,.12,.048)
    }
    const inletGeo = new T.ExtrudeGeometry(inletShape,{depth:.07,bevelEnabled:true,bevelThickness:.008,bevelSize:.006,bevelSegments:2})
    const podInlet = new T.Mesh(inletGeo,carbon)
    podInlet.position.set(side*.415,.445,-.372)
    podInlet.rotation.x = -.12
    pod.add(podInlet)
    return {side,pod,board}
  })

  // Recessed cockpit tub tucked cleanly inside the monocoque (never poking out as a flat lid).
  const cockpitWell = new T.Mesh(new T.CylinderGeometry(.195,.18,.14,22),carbon)
  cockpitWell.scale.set(.95,1,1.52)
  cockpitWell.position.set(0,.445,-.29)
  body.add(cockpitWell)
  // Smooth form-fitting carbon cockpit coaming lip framing the driver opening.
  aeroTube([
    new T.Vector3(0,.532,-.61),
    new T.Vector3(-.182,.545,-.49),
    new T.Vector3(-.22,.565,-.28),
    new T.Vector3(-.195,.586,-.07),
    new T.Vector3(0,.598,.03),
    new T.Vector3(.195,.586,-.07),
    new T.Vector3(.22,.565,-.28),
    new T.Vector3(.182,.545,-.49),
  ],()=>[.024,.020],carbon,32,10,body,true)
  // Sculpted headrest padding nested cleanly behind the driver helmet.
  shell([
    [-.07,.145,.66,.54],
    [.02,.175,.69,.54],
    [.13,.165,.675,.52],
  ],carbon,2,16)

  // Sculpted F1 driver helmet with wrap-around dark tinted visor inside the cockpit.
  const helmet = new T.Mesh(new T.SphereGeometry(.175,24,16),helmetRed)
  helmet.scale.set(.94,1.02,1.16)
  helmet.position.set(0,.64,-.27)
  body.add(helmet)
  const visorMesh = new T.Mesh(new T.CylinderGeometry(.178,.178,.066,24,1,true,Math.PI*.72,Math.PI*.56),visor)
  visorMesh.scale.set(.95,1,1.16)
  visorMesh.position.set(0,.652,-.27)
  body.add(visorMesh)

  // Authentic real-life F1 Halo: swept Y-wishbone anchored firmly to the monocoque
  // crest at the front and into both rear cockpit shoulders behind the driver's head.
  const haloPylonPts = [
    new T.Vector3(0,.495,-.94),
    new T.Vector3(0,.575,-.82),
    new T.Vector3(0,.685,-.69),
    new T.Vector3(0,.772,-.56),
    new T.Vector3(0,.808,-.46),
  ]
  aeroTube(haloPylonPts,t=>[
    T.MathUtils.lerp(.048,.034,t),
    T.MathUtils.lerp(.062,.028,t),
  ],blue,20,14)
  // Sculpted aerodynamic brow fairing blending the pylon smoothly into both side arms.
  const brow = new T.Mesh(new T.SphereGeometry(.095,16,12),blue)
  brow.scale.set(1.25,.36,1.32)
  brow.position.set(0,.805,-.45)
  body.add(brow)
  for (const side of [-1,1]) {
    // Straight horizontal upper halo arms entering the upper roll-hoop shoulders cleanly.
    const armPts = [
      new T.Vector3(0,.808,-.46),
      new T.Vector3(side*.18,.816,-.42),
      new T.Vector3(side*.29,.810,-.26),
      new T.Vector3(side*.285,.798,-.05),
      new T.Vector3(side*.21,.785,.10),
      new T.Vector3(side*.14,.775,.21),
    ]
    aeroTube(armPts,t=>[
      T.MathUtils.lerp(.034,.028,t),
      T.MathUtils.lerp(.026,.024,t),
    ],blue,26,14)
  }
  frontWing.add(box(blue,0,.13,-2.53,1.76,.05,.39))
  // Front wing active aero flaps hinged at the mainplane trailing edge;
  // in Straight Mode they drop flat to shed front downforce and drag.
  const frontFlap = new T.Group()
  frontFlap.position.set(0,.145,-2.48)
  const fw1 = new T.Mesh(cube,trim)
  fw1.position.set(0,.035,.07)
  fw1.scale.set(1.73,.026,.145)
  fw1.rotation.x = -.22
  const fw2 = new T.Mesh(cube,liveryWhite)
  fw2.position.set(0,.075,.17)
  fw2.scale.set(1.65,.027,.12)
  fw2.rotation.x = -.32
  frontFlap.add(fw1,fw2)
  frontWing.add(frontFlap)
  box(carbon,0,.174,1.94,1.13,.095,.46).rotation.x = -.2
  // A cambered main plane and separated active upper flap span the rear endplates.
  rearWing.add(shell([[1.78,.658,.777,.752],[1.86,.658,.787,.722],
    [1.98,.658,.806,.746],[2.075,.658,.849,.827]],blue))
  // Rear wing upper flap hinged near the trailing edge like the 2026 RB22;
  // in Straight Mode it rotates upward/open to flatten the profile and cut drag.
  const rearFlap = new T.Group()
  rearFlap.position.set(0,.924,2.156)
  const rwMain = new T.Mesh(cube,blue)
  rwMain.position.set(0,-.049,-.076)
  rwMain.scale.set(1.32,.033,.18)
  rwMain.rotation.x = -.49
  const rwTrim = new T.Mesh(cube,liveryWhite)
  rwTrim.scale.set(1.32,.016,.028)
  rearFlap.add(rwMain,rwTrim)
  rearWing.add(rearFlap)
  const rainLight = new T.MeshBasicMaterial({color:0xff3422})
  // Central FIA rain light mounted flush on the rear face of the carbon crash structure.
  box(rainLight,0,.272,2.172,.105,.12,.025)
  const wingLights = [-1,1].map(side=>box(rainLight,.66*side,.75,2.17,.063,.27,.03))
  rearWing.add(...wingLights)

  const suspension: {
    wheel:T.Group, arms:T.Mesh[], tread:number, displacement:number, velocity:number
  }[] = []
  for (const side of [-1,1]) {
    rearWing.add(box(blue,side*.66,.746,1.98,.028,.375,.39),
      box(carbon,side*.24,.5,1.96,.055,.53,.12))
    box(carbon,side*.51,.17,2,.025,.18,.41)
    frontWing.add(box(blue,side*.87,.2,-2.53,.03,.185,.41))
    box(carbon,side*.26,.166,2,.02,.155,.41)
    // Sleek sculpted aerodynamic F1 wing mirror (white brow is painted via shader).
    shell([
      [-.74,.024,.588,.544,side*.415],
      [-.68,.076,.618,.538,side*.436],
      [-.61,.084,.622,.540,side*.446],
      [-.555,.068,.606,.548,side*.448],
    ],blue,2,18)
    const mirrorGlass = new T.Mesh(new T.CylinderGeometry(.044,.044,.012,18),visor)
    mirrorGlass.rotation.x = Math.PI/2
    mirrorGlass.scale.set(1.36,.64,1)
    mirrorGlass.position.set(side*.448,.578,-.554)
    body.add(mirrorGlass)
    // Inboard horizontal airfoil stay attached flush into the monocoque flank.
    aeroTube([
      new T.Vector3(side*.225,.512,-.675),
      new T.Vector3(side*.325,.536,-.66),
      new T.Vector3(side*.41,.550,-.64),
    ],()=>[.024,.009],blue,12,8)
    // Lower diagonal carbon stay anchored directly into the lower monocoque flank.
    aeroTube([
      new T.Vector3(side*.24,.395,-.59),
      new T.Vector3(side*.345,.475,-.608),
      new T.Vector3(side*.435,.550,-.62),
    ],()=>[.014,.008],carbon,12,8)
    for (const z of [-1.7,1.7]) {
      const wheel = new T.Group()
      wheel.rotation.order = 'YXZ'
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
  function updateSuspension(station:number,travel:number,dt:number,rain:number,steering:number,
    manual?:{target:T.Vector3,direction:T.Vector3,speed:number}) {
    const steps = Math.max(1,Math.ceil(dt*180))
    const h = dt/steps
    for(let i=1;i<=steps;i++) {
      const s = advance(station,travel*(i/steps-1),rain)
      const forward = manual?.direction ?? carHeading(s,rain)
      const center = manual ? manual.target.clone().addScaledVector(forward,travel*(i/steps-1)) : positionAt(s,rain)
      lateral.set(-forward.z,0,forward.x)
      let heave = 0, pitch = 0, roll = 0
      for(const spring of suspension) {
        const hub = spring.wheel.position
        contact.copy(center).addScaledVector(forward,-hub.z).addScaledVector(lateral,spring.tread)
        const lift = spring.wheel.visible ? wheelLift(s,contact) : -.13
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
    body.position.y -= .032*((manual?.speed ?? speedAt(station,rain))/90)**2
    let impact = 0
    for(const {wheel,arms} of suspension) {
      wheel.rotation.x -= travel/.35
      const hub = wheel.position
      // Ackermann steering about the upright, independent of tyre spin.
      if (hub.z<0) wheel.rotation.y = -Math.atan2(3.4*Math.sin(steering),3.4*Math.cos(steering)-hub.x*Math.sin(steering))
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
    aeroState += T.MathUtils.clamp(target-aeroState,-4*dt,4*dt)
    // Rear flap flips upward/open (+X rotation lifts its leading edge); front flaps drop flat.
    rearFlap.rotation.x = .64*aeroState
    frontFlap.rotation.x = .29*aeroState
  }
  function resetSuspension() {
    aeroState = 0
    for (const spring of suspension) {
      spring.displacement = spring.velocity = 0
      spring.wheel.rotation.x = 0
    }
  }
  return {car,updateSuspension,resetSuspension,setWeather,setAero,
    parts:{frontWing,rearWing,nose,tail,flanks,suspension,cube,materials:[carbon,blue,liveryWhite,liveryRed]}}
}
