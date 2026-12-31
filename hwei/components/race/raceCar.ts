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
  // Canonical 2026 livery palette (single source of truth shared between
  // Phong materials and painted-on shader masks so every blue, white, and red matches identically).
  const LIVERY_BLUE = 0x061f6e
  const LIVERY_WHITE = 0xf5f6fa
  const LIVERY_RED = 0xd9111d
  const SPEC_BLUE = new T.Color(0x6f8cc4)
  const SPEC_WHITE = new T.Color(0xd0d4dc)
  const SPEC_RED = new T.Color(0x4e2d31)
  const liveryBlueColor = new T.Color(LIVERY_BLUE)
  const liveryWhiteColor = new T.Color(LIVERY_WHITE)
  const liveryRedColor = new T.Color(LIVERY_RED)
  // Keep material specular pure white and tint per-paint RGB inside the shader so painted-on
  // red & white stripes receive the exact same specular as liveryRed & liveryWhite meshes.
  const blue = new T.MeshPhongMaterial({color: LIVERY_BLUE, shininess: 82, specular: 0xffffff})
  blue.onBeforeCompile = shader => {
    shader.uniforms.uLiveryWhite = {value: liveryWhiteColor}
    shader.uniforms.uLiveryRed = {value: liveryRedColor}
    shader.uniforms.uSpecBlue = {value: SPEC_BLUE}
    shader.uniforms.uSpecWhite = {value: SPEC_WHITE}
    shader.uniforms.uSpecRed = {value: SPEC_RED}
    shader.vertexShader = 'varying vec3 vCarPos;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n vCarPos = position;',
    )
    shader.fragmentShader = 'varying vec3 vCarPos;\nuniform vec3 uLiveryWhite;\nuniform vec3 uLiveryRed;\nuniform vec3 uSpecBlue;\nuniform vec3 uSpecWhite;\nuniform vec3 uSpecRed;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        // Clamp fwidth so narrow racing stripes stay crisp and saturated even at mid/DNF distance.
        float fwZ = clamp(fwidth(vCarPos.z), 0.0015, 0.003);
        float fwX = clamp(fwidth(vCarPos.x), 0.0015, 0.003);
        float fwY = clamp(fwidth(vCarPos.y), 0.0015, 0.003);
        // 1) Crisp white nose crest + bold flanking crimson pinstripes flowing onto monocoque flanks.
        float noseT = clamp((-vCarPos.z - 0.78) / 1.96, 0.0, 1.0);
        float noseHalfW = mix(0.145, 0.048, noseT);
        float onNose = (1.0 - smoothstep(-0.76 - fwZ, -0.74 + fwZ, vCarPos.z)) * smoothstep(-2.74 - fwZ, -2.72 + fwZ, vCarPos.z);
        float noseTopY = mix(0.468, 0.142, noseT);
        float noseWhite = onNose * smoothstep(noseTopY - 0.003 - fwY, noseTopY + 0.003 + fwY, vCarPos.y)
          * (1.0 - smoothstep(noseHalfW - 0.003 - fwX, noseHalfW + 0.003 + fwX, abs(vCarPos.x)));
        float noseRed = onNose * smoothstep(noseTopY - 0.052 - fwY, noseTopY - 0.044 + fwY, vCarPos.y)
          * (1.0 - smoothstep(0.015 - fwX, 0.019 + fwX, abs(abs(vCarPos.x) - (noseHalfW + 0.018))));

        // 2) Pure white airbox / roll-hoop crest + razor-sharp crimson stripe matching the shark fin.
        float inAirboxZ = smoothstep(-0.02 - fwZ, 0.00 + fwZ, vCarPos.z) * (1.0 - smoothstep(0.72 - fwZ, 0.74 + fwZ, vCarPos.z));
        float airboxCutY = 0.718 - 0.14 * max(0.0, vCarPos.z - 0.25);
        float inBodyX = 1.0 - smoothstep(0.205 - fwX, 0.211 + fwX, abs(vCarPos.x));
        float airboxWhite = inAirboxZ * inBodyX * smoothstep(airboxCutY - 0.003 - fwY, airboxCutY + 0.003 + fwY, vCarPos.y);
        float airboxRed = inAirboxZ * inBodyX * (1.0 - smoothstep(0.022 - fwY, 0.026 + fwY, abs(vCarPos.y - (airboxCutY - 0.025))));

        // 3) 2026 Concept swept double sidepod ribbon (crisp pure white upper, bold crimson lower).
        float inPodZ = smoothstep(-0.42 - fwZ, -0.40 + fwZ, vCarPos.z) * (1.0 - smoothstep(1.06 - fwZ, 1.09 + fwZ, vCarPos.z));
        float podT = clamp((vCarPos.z + 0.42) / 1.56, 0.0, 1.0);
        float podY = 0.468 - 0.115 * podT + 0.028 * sin(podT * 3.14159);
        float onPod = smoothstep(0.245 - fwX, 0.252 + fwX, abs(vCarPos.x)) * (1.0 - smoothstep(0.585 - fwY, 0.595 + fwY, vCarPos.y));
        float podWhite = inPodZ * onPod * (1.0 - smoothstep(0.015 - fwY, 0.019 + fwY, abs(vCarPos.y - (podY + 0.036))));
        float podRed = inPodZ * onPod * (1.0 - smoothstep(0.022 - fwY, 0.026 + fwY, abs(vCarPos.y - (podY - 0.012))));

        // 4) Pure white painted top edge along the continuous 2026 horseshoe halo rim & pylon.
        float onPylon = smoothstep(-0.92, -0.89, vCarPos.z) * (1.0 - smoothstep(-0.43, -0.40, vCarPos.z));
        float pylonTop = mix(0.525, 0.790, clamp((vCarPos.z + 0.92) / 0.47, 0.0, 1.0));
        float pylonWhite = onPylon * (1.0 - smoothstep(0.013 - fwX, 0.018 + fwX, abs(vCarPos.x))) * smoothstep(pylonTop - 0.010 - fwY, pylonTop - 0.002 + fwY, vCarPos.y);
        float onHaloRim = smoothstep(-0.49, -0.46, vCarPos.z) * (1.0 - smoothstep(0.13, 0.16, vCarPos.z))
          * (1.0 - step(0.02, vCarPos.z) * (1.0 - smoothstep(0.15, 0.18, abs(vCarPos.x))));
        float rimTop = 0.788 - 0.068 * max(0.0, vCarPos.z + 0.44);
        float haloWhite = onHaloRim * smoothstep(rimTop - 0.005 - fwY, rimTop + 0.003 + fwY, vCarPos.y) * (1.0 - smoothstep(0.30, 0.33, abs(vCarPos.x)));

        // 5) Crisp pure white painted leading-edge brow on each wing mirror.
        float onMirror = smoothstep(0.35, 0.39, abs(vCarPos.x)) * smoothstep(-0.74, -0.70, vCarPos.z) * (1.0 - smoothstep(-0.55, -0.53, vCarPos.z));
        float mirrorWhite = onMirror * smoothstep(0.592 - fwY, 0.598 + fwY, vCarPos.y);

        // Crisp vinyl-like transitions prevent partially blended red+blue pink halos on curved shoulders.
        float liveryWhiteMask = smoothstep(0.20, 0.40, clamp(max(max(max(noseWhite, airboxWhite), podWhite), max(max(haloWhite, pylonWhite), mirrorWhite)), 0.0, 1.0));
        float liveryRedMask = smoothstep(0.18, 0.35, clamp(max(max(noseRed, airboxRed), podRed), 0.0, 1.0)) * (1.0 - liveryWhiteMask);
        float paintBlue = pow(1.0 - clamp(liveryWhiteMask + liveryRedMask, 0.0, 1.0), 2.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, uLiveryRed, liveryRedMask);
        diffuseColor.rgb = mix(diffuseColor.rgb, uLiveryWhite, liveryWhiteMask);
      `)
      .replace('#include <lights_fragment_end>', `
        #include <lights_fragment_end>
        // Exact per-paint RGB specular tint so painted red matches liveryRed (shark fin) and white matches liveryWhite.
        vec3 paintSpecTint = mix(uSpecBlue, uSpecRed, liveryRedMask);
        paintSpecTint = mix(paintSpecTint, uSpecWhite, liveryWhiteMask);
        reflectedLight.directSpecular *= paintSpecTint;
        reflectedLight.indirectSpecular *= paintSpecTint;
      `)
      .replace('#include <opaque_fragment>', `
        // Keep the metallic cobalt Fresnel glow strictly on blue bodywork so white & red stay true and never turn lavender/pink.
        float grazing = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        outgoingLight += vec3(.010, .052, .26) * pow(grazing, 2.8) * paintBlue;
        outgoingLight += vec3(.018) * pow(grazing, 4.2) * (1.0 - paintBlue);
        #include <opaque_fragment>
      `)
    reflections(shader)
    // Keep night street-light blue diffuse bounce strictly on blue bodywork so crimson never shifts pink/purple.
    shader.fragmentShader = shader.fragmentShader.replace(
      'vec3(.009,.032,.14)',
      '(vec3(.009,.032,.14) * paintBlue)',
    )
  }
  const liveryWhite = new T.MeshPhongMaterial({color: liveryWhiteColor, shininess: 82, specular: SPEC_WHITE})
  const liveryRed = new T.MeshPhongMaterial({color: liveryRedColor, shininess: 82, specular: SPEC_RED})
  const helmetRed = new T.MeshPhongMaterial({color: liveryRedColor, shininess: 96, specular: 0x684246})
  const visor = new T.MeshPhongMaterial({color: 0x0b101b, shininess: 120, specular: 0x8cb8f5})
  const carbon = new T.MeshPhongMaterial({color: 0x101521, shininess: 32, specular: 0x3b465c})
  const carbonLipMat = new T.MeshPhongMaterial({color: 0x121826, shininess: 42, specular: 0x485670})
  const cockpitCavityMat = new T.MeshPhongMaterial({color: 0x04060c, shininess: 3, specular: 0x0d1220})
  const driverSuitMat = new T.MeshPhongMaterial({color: 0x0d1322, shininess: 14, specular: 0x26324d})
  const trim = new T.MeshPhongMaterial({color: liveryBlueColor, shininess: 82, specular: SPEC_BLUE})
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

  // Smooth aerodynamic cross-section loft with Catmull-Rom longitudinal subdivision
  // and high radial tessellation so metallic reflections flow cleanly across bodywork.
  function shell(sections: number[][], mat: T.Material, smoothSteps = 0, ringSegments = 24, parent: T.Object3D = body) {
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
      const x = Math.sign(sx) * Math.pow(Math.abs(sx), .80)
      const yRaw = (.5 - .5 * cy)
      const y = Math.pow(yRaw, cy > 0 ? .70 : .86)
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
      if (i === 0) {
        const ref = Math.abs(tangent.dot(worldUp)) > .9 ? fallback : worldUp
        sideV.crossVectors(tangent, ref).normalize()
      } else {
        // Parallel-transport the lateral axis so curved pylons (e.g. swan-neck) never twist or pinch.
        sideV.addScaledVector(tangent, -sideV.dot(tangent))
        if (sideV.lengthSq() < 1e-6) {
          const ref = Math.abs(tangent.dot(worldUp)) > .9 ? fallback : worldUp
          sideV.crossVectors(tangent, ref)
        }
        sideV.normalize()
      }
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

  // Parametric watertight tessellated airfoil wing with cosine chord spacing
  // (smooth rounded leading edge, razor-clean trailing edge, true camber & spanwise spoon).
  function airfoilWing(
    spanHalf: number,
    spanSegs: number,
    chordSegs: number,
    sectionFn: (u: number) => { y: number, zLead: number, zTrail: number, thick: number, camber: number, pitch?: number },
    mat: T.Material,
    parent: T.Object3D = body,
  ) {
    const ringCount = chordSegs * 2
    const points: number[] = []
    const indices: number[] = []
    const naca = (s: number) =>
      5 * (0.2969 * Math.sqrt(Math.max(0, s)) - 0.126 * s - 0.3516 * s * s + 0.2843 * s ** 3 - 0.1015 * s ** 4)
    for (let i = 0; i <= spanSegs; i++) {
      const u = -1 + 2 * (i / spanSegs)
      const x = u * spanHalf
      const sec = sectionFn(u)
      const chord = sec.zTrail - sec.zLead
      const zMid = (sec.zLead + sec.zTrail) * .5
      const pitch = sec.pitch ?? 0
      const cp = Math.cos(pitch), sp = Math.sin(pitch)
      const pushPt = (localZ: number, localY: number) => {
        const rz = localZ * cp - localY * sp
        const ry = localZ * sp + localY * cp
        points.push(x, sec.y + ry, zMid + rz)
      }
      // Upper surface: LE (t=0) -> TE (t=1), cosine-spaced for dense rounded edge tessellation.
      for (let j = 0; j <= chordSegs; j++) {
        const s = .5 - .5 * Math.cos(Math.PI * (j / chordSegs))
        const halfT = sec.thick * naca(s)
        const camb = sec.camber * Math.sin(Math.PI * s)
        pushPt((s - .5) * chord, camb + halfT)
      }
      // Lower surface: TE -> LE (excluding duplicate LE & TE vertices).
      for (let j = chordSegs - 1; j >= 1; j--) {
        const s = .5 - .5 * Math.cos(Math.PI * (j / chordSegs))
        const halfT = sec.thick * naca(s)
        const camb = sec.camber * Math.sin(Math.PI * s)
        pushPt((s - .5) * chord, camb - halfT)
      }
      if (i === 0) {
        for (let j = 1; j < ringCount - 1; j++) indices.push(0, j + 1, j)
      }
      if (i === spanSegs) {
        const k = i * ringCount
        for (let j = 1; j < ringCount - 1; j++) indices.push(k, k + j, k + j + 1)
      }
      if (i > 0) {
        const prev = (i - 1) * ringCount
        const curr = i * ringCount
        for (let j = 0; j < ringCount; j++) {
          const nj = (j + 1) % ringCount
          const a = prev + j, b = curr + j
          const c = prev + nj, d = curr + nj
          indices.push(a, c, b, b, c, d)
        }
      }
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(points, 3))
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
  // Smoothly sculpted 2026 concept monocoque tub rising into swept cockpit shoulders & tight tail.
  // Built directly from the same loft curves used by the cockpit aperture so the carbon lip sits
  // flush on the bodywork with a true carved-out hole opening into a dark recessed cavity.
  const monoSections = [
    [-1.46,.176,.425,.200],
    [-1.08,.215,.488,.168],
    [-.78,.256,.535,.142],
    [-.42,.286,.550,.128],
    [.10,.288,.578,.126],
    [.64,.242,.485,.126],
    [1.24,.192,.345,.128],
    [1.92,.132,.275,.130],
  ]
  const monoCurveA = new T.CatmullRomCurve3(monoSections.map(s => new T.Vector3(s[0], s[1], s[2])), false, 'centripetal')
  const monoCurveB = new T.CatmullRomCurve3(monoSections.map(s => new T.Vector3(s[3], s[4] ?? 0, 0)), false, 'centripetal')
  const monoAtZ = (z: number) => {
    // Invert curveA.x(t) = z via bisection for exact longitudinal lookup.
    let lo = 0, hi = 1
    for (let k = 0; k < 18; k++) {
      const mid = (lo + hi) * .5
      if (monoCurveA.getPoint(mid).x < z) lo = mid
      else hi = mid
    }
    const t = (lo + hi) * .5
    const a = monoCurveA.getPoint(t), b = monoCurveB.getPoint(t)
    return {w: Math.max(.004, a.y), h: a.z, base: b.x}
  }
  const monoTopY = (x: number, z: number) => {
    const {w, h, base} = monoAtZ(z)
    const xn = Math.min(.985, Math.abs(x) / w)
    const sx = Math.pow(xn, 1 / .80)
    const cy = -Math.sqrt(Math.max(0, 1 - sx * sx))
    const yRaw = .5 - .5 * cy
    return base + Math.pow(yRaw, .86) * Math.max(.004, h - base)
  }
  // Authentic elongated F1 cockpit opening (pointed front under halo pylon, wide shoulders,
  // tapering cleanly into the roll-hoop base behind the helmet).
  const cpZFront = -.68, cpZRear = -.03
  const cpHalfW = (z: number) => {
    if (z <= cpZFront || z >= cpZRear) return 0
    const t = (z - cpZFront) / (cpZRear - cpZFront)
    return .214 * Math.pow(Math.sin(Math.PI * t), .56) * (.76 + .28 * t)
  }
  {
    // Dense Z sampling across the cockpit opening so the cutout contour stays crisp under the lip.
    const zSamples: number[] = []
    const outerCount = (monoSections.length - 1) * 4 + 1
    for (let i = 0; i < outerCount; i++) {
      const z = monoCurveA.getPoint(i / (outerCount - 1)).x
      if (z < cpZFront - .04 || z > cpZRear + .04) zSamples.push(z)
    }
    const cpSteps = 28
    for (let i = 0; i <= cpSteps; i++) {
      zSamples.push(T.MathUtils.lerp(cpZFront - .03, cpZRear + .03, i / cpSteps))
    }
    zSamples.sort((a, b) => a - b)
    const ringSegs = 56
    const ring: [number, number][] = []
    for (let j = 0; j < ringSegs; j++) {
      const theta = -Math.PI/2 + (j / ringSegs) * Math.PI * 2
      const sx = Math.sin(theta), cy = Math.cos(theta)
      ring.push([
        Math.sign(sx) * Math.pow(Math.abs(sx), .80),
        Math.pow(.5 - .5 * cy, cy > 0 ? .70 : .86),
      ])
    }
    const pts: number[] = [], idx: number[] = []
    const insideCut: boolean[] = []
    zSamples.forEach((z, i) => {
      const {w, h, base} = monoAtZ(z)
      const spanY = Math.max(.004, h - base)
      const hw = cpHalfW(z)
      for (let j = 0; j < ringSegs; j++) {
        const [rx, ry] = ring[j]
        const px = rx * w, py = base + ry * spanY
        pts.push(px, py, z)
        insideCut.push(hw > 0 && py > .36 && Math.abs(px) < hw - .002)
        if (i === 0 && j > 0 && j < ringSegs - 1) idx.push(0, j + 1, j)
        if (i === zSamples.length - 1 && j > 0 && j < ringSegs - 1) {
          const k = i * ringSegs
          idx.push(k, k + j, k + j + 1)
        }
        if (!i) continue
        const a = i * ringSegs + j, b = i * ringSegs + (j + 1) % ringSegs
        const aPrev = a - ringSegs, bPrev = b - ringSegs
        // Skip any triangle dipping inside the cockpit aperture; the carbon lip cleanly caps the cut edge.
        if (!insideCut[aPrev] && !insideCut[b] && !insideCut[a]) idx.push(aPrev, b, a)
        if (!insideCut[b] && !insideCut[aPrev] && !insideCut[bPrev]) idx.push(b, aPrev, bPrev)
      }
    })
    const monoGeo = new T.BufferGeometry()
    monoGeo.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
    monoGeo.setIndex(idx)
    monoGeo.computeVertexNormals()
    body.add(new T.Mesh(monoGeo, blue))
  }
  // Sleek narrow drooping 2026 concept nose cone (detachable; white crest & red pinstripes painted on).
  shell([
    [-2.74,.058,.158,.104],
    [-2.42,.094,.225,.126],
    [-1.96,.138,.328,.162],
    [-1.44,.178,.428,.200],
  ],blue,4,26,nose)

  // Continuous subdivided roll-hoop / engine cowling flowing seamlessly into the Coke-bottle tail.
  shell([
    [-.02,.175,.62,.35],
    [.14,.190,.955,.355],
    [.32,.188,.998,.335],
    [.68,.168,.895,.285],
  ],blue,4,28)
  shell([
    [.66,.170,.898,.285],
    [1.18,.128,.675,.215],
    [1.64,.085,.495,.175],
    [1.92,.060,.385,.155],
  ],blue,4,24,tail)
  // Solid tapered rear crash structure connecting the tail seamlessly to the rear rain light.
  shell([
    [1.76,.085,.355,.16],
    [1.98,.070,.348,.175],
    [2.165,.060,.340,.20],
  ],carbon,3,20)
  // Rounded-arch F1 airbox intake opening sculpted to match the roll-hoop contour.
  const airboxShape = new T.Shape()
  airboxShape.moveTo(-.088,-.042)
  airboxShape.quadraticCurveTo(0,-.055,.088,-.042)
  airboxShape.quadraticCurveTo(.095,.022,.058,.062)
  airboxShape.quadraticCurveTo(0,.095,-.058,.062)
  airboxShape.quadraticCurveTo(-.095,.022,-.088,-.042)
  const airboxGeo = new T.ExtrudeGeometry(airboxShape,{depth:.04,bevelEnabled:true,bevelThickness:.008,bevelSize:.006,bevelSegments:3})
  const intake = new T.Mesh(airboxGeo,carbon)
  intake.position.set(0,.838,.020)
  body.add(intake)
  // Sleek 2026 FIA twin-wing T-cam pod mounted cleanly atop the roll-hoop crest.
  aeroTube([
    new T.Vector3(0,.985,.25),
    new T.Vector3(0,1.068,.24),
  ],()=>[.014,.034],carbon,6,10)
  const tCamBar = new T.Mesh(new T.BoxGeometry(.22,.016,.068),carbon)
  tCamBar.position.set(0,1.072,.24)
  body.add(tCamBar)
  for (const side of [-1,1]) {
    const camTip = new T.Mesh(new T.BoxGeometry(.032,.024,.082),carbon)
    camTip.position.set(side*.102,1.072,.24)
    body.add(camTip)
  }
  // Thin sculpted aerodynamic red shark fin flowing cleanly along the spine.
  const finShape = new T.Shape()
  finShape.moveTo(.48,.885)
  finShape.quadraticCurveTo(.98,.895,1.54,.64)
  finShape.lineTo(1.78,.46)
  finShape.lineTo(1.72,.35)
  finShape.quadraticCurveTo(1.06,.54,.52,.66)
  finShape.closePath()
  const finGeo = new T.ExtrudeGeometry(finShape,{depth:.018,bevelEnabled:true,bevelThickness:.006,bevelSize:.006,bevelSegments:3})
  finGeo.rotateY(-Math.PI/2)
  finGeo.translate(.009,0,0)
  const sharkFin = new T.Mesh(finGeo,liveryRed)
  tail.add(sharkFin)

  const flanks = [-1,1].map(side=>{
    const pod = new T.Group(), board = new T.Group()
    body.add(pod,board)
    // 2026 concept high-waist undercut Coke-bottle sidepods with smooth eyebrow shoulder.
    const sections = [
      [-.46,.055,.495,.235,.295*side],
      [-.32,.198,.562,.198,.405*side],
      [-.10,.245,.580,.162,.438*side],
      [.26,.218,.528,.134,.416*side],
      [.76,.140,.400,.128,.322*side],
      [1.30,.042,.285,.128,.220*side],
    ]
    shell(sections,blue,4,28,pod)
    // Iconic 2026 tall swept carbon in-wash bargeboard seated cleanly on the floor edge,
    // centered about its own origin so rotation aligns flush along the floor sweep (no overhang/clipping).
    const bbShape = new T.Shape()
    bbShape.moveTo(.14,.095)
    bbShape.lineTo(-.14,.095)
    bbShape.quadraticCurveTo(-.13,.165,-.08,.255)
    bbShape.quadraticCurveTo(-.02,.342,.06,.335)
    bbShape.quadraticCurveTo(.13,.245,.14,.095)
    const bbGeo = new T.ExtrudeGeometry(bbShape,{depth:.014,bevelEnabled:true,bevelThickness:.004,bevelSize:.004,bevelSegments:2})
    bbGeo.translate(0,0,-.007)
    bbGeo.rotateY(Math.PI/2)
    const bargePanel = new T.Mesh(bbGeo,carbon)
    bargePanel.position.set(side*.630,0,-.390)
    bargePanel.rotation.y = side*.48
    board.add(bargePanel)
    // Short swept floor vanes below the inlet in matching satin carbon.
    shell([[-.74,.012,.16,.105,.34*side],[-.63,.018,.315,.095,.42*side],
      [-.46,.019,.295,.09,.55*side],[-.28,.014,.185,.09,.61*side],
      [.02,.009,.14,.105,.65*side]],carbon,3,16,board)
    // Swept leading edge, raised outer lip and a tapered exit ahead of the rear tyre.
    shell([[-.74,.025,.12,.095,.33*side],[-.6,.12,.12,.08,.395*side],
      [-.39,.22,.115,.07,.48*side],[-.05,.25,.125,.067,.5*side],
      [.42,.23,.135,.07,.47*side],[.91,.176,.152,.085,.39*side],
      [1.25,.095,.17,.115,.305*side]],carbon,3,18,board)
    shell([[-.42,.008,.123,.085,.666*side],[-.08,.018,.151,.081,.732*side],
      [.4,.015,.162,.087,.69*side],[.9,.008,.155,.103,.556*side]],trim,3,14,board)
    // Sleek recessed shark-mouth cooling inlet nestled cleanly under the eyebrow lip.
    const inletShape = new T.Shape()
    if (side > 0) {
      inletShape.moveTo(-.125,.046)
      inletShape.quadraticCurveTo(.04,.062,.168,.040)
      inletShape.quadraticCurveTo(.175,-.018,.082,-.048)
      inletShape.quadraticCurveTo(-.04,-.062,-.118,-.036)
      inletShape.quadraticCurveTo(-.132,.006,-.125,.046)
    } else {
      inletShape.moveTo(.125,.046)
      inletShape.quadraticCurveTo(-.04,.062,-.168,.040)
      inletShape.quadraticCurveTo(-.175,-.018,-.082,-.048)
      inletShape.quadraticCurveTo(.04,-.062,.118,-.036)
      inletShape.quadraticCurveTo(.132,.006,.125,.046)
    }
    const inletGeo = new T.ExtrudeGeometry(inletShape,{depth:.075,bevelEnabled:true,bevelThickness:.008,bevelSize:.006,bevelSegments:3})
    const podInlet = new T.Mesh(inletGeo,carbon)
    podInlet.position.set(side*.415,.450,-.398)
    podInlet.rotation.x = -.14
    pod.add(podInlet)
    return {side,pod,board}
  })

  // True recessed cockpit opening: molded carbon lip conforming flush to the monocoque surface
  // around the carved-out hole, plunging into a near-black deep tub so the driver sits inside the car.
  {
    const loopSegs = 64
    const cpZMid = (cpZFront + cpZRear) * .5
    const cpZHalf = (cpZRear - cpZFront) * .5
    const baseLoop: {x: number, z: number, nx: number, nz: number, tZ: number}[] = []
    for (let i = 0; i < loopSegs; i++) {
      // Clockwise viewed from +Y: front (0, zFront) -> right (+hw) -> rear (0, zRear) -> left (-hw).
      const phi = (i / loopSegs) * Math.PI * 2
      const z = cpZMid - Math.cos(phi) * cpZHalf
      const sideSign = Math.sin(phi) >= 0 ? 1 : -1
      const hw = cpHalfW(z)
      // Smooth rounded corners at front/rear tips by blending sin(phi) subtly near tips.
      const x = sideSign * hw * Math.pow(Math.abs(Math.sin(phi)), .04)
      const tZ = (z - cpZFront) / (cpZRear - cpZFront)
      baseLoop.push({x, z, nx: 0, nz: 0, tZ})
    }
    for (let i = 0; i < loopSegs; i++) {
      const prev = baseLoop[(i - 1 + loopSegs) % loopSegs]
      const next = baseLoop[(i + 1) % loopSegs]
      const tx = next.x - prev.x, tz = next.z - prev.z
      const len = Math.hypot(tx, tz) || 1
      baseLoop[i].nx = tz / len
      baseLoop[i].nz = -tx / len
    }
    // Build lofted ribbon with outward-facing winding along the clockwise loop.
    const buildLoopRibbon = (profileAt: (p: typeof baseLoop[0]) => [number, number][], mat: T.Material) => {
      const profLen = profileAt(baseLoop[0]).length
      const v: number[] = [], f: number[] = []
      for (let i = 0; i < loopSegs; i++) {
        const p = baseLoop[i]
        const prof = profileAt(p)
        for (let k = 0; k < profLen; k++) {
          const [off, y] = prof[k]
          v.push(p.x + p.nx * off, y, p.z + p.nz * off)
        }
      }
      for (let i = 0; i < loopSegs; i++) {
        const ni = (i + 1) % loopSegs
        for (let k = 0; k < profLen - 1; k++) {
          const a = i * profLen + k, b = ni * profLen + k
          const c = i * profLen + k + 1, d = ni * profLen + k + 1
          f.push(a, c, b, b, c, d)
        }
      }
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.Float32BufferAttribute(v, 3))
      g.setIndex(f)
      g.computeVertexNormals()
      body.add(new T.Mesh(g, mat))
    }
    // Carbon cockpit surround lip: outer skirt buried into blue bodywork, low flush crest,
    // curving gently higher along the rear headrest sides like real F1 side padding.
    buildLoopRibbon(p => {
      const rearLift = Math.pow(T.MathUtils.smoothstep(p.tZ, .55, .96), 1.2) * .026
      const yOut = monoTopY(p.x + p.nx * .026, p.z + p.nz * .026)
      const yEdge = monoTopY(p.x, p.z)
      const yIn = monoTopY(p.x - p.nx * .009, p.z - p.nz * .009)
      return [
        [.026, yOut - .010],
        [.018, yOut + .005 + rearLift * .55],
        [.005, yEdge + .011 + rearLift],
        [-.006, yIn + .009 + rearLift],
        [-.011, yIn - .006],
      ]
    }, carbonLipMat)
    // Deep matte near-black inner cockpit wall plunging down to the survival cell floor.
    const floorY = .25
    buildLoopRibbon(p => {
      const yIn = monoTopY(p.x - p.nx * .009, p.z - p.nz * .009)
      return [
        [-.011, yIn - .005],
        [-.014, Math.min(yIn - .04, .46)],
        [-.020, floorY],
      ]
    }, cockpitCavityMat)
    // Near-black floor closing off the bottom of the cockpit hole.
    const floorVerts: number[] = [0, floorY, cpZMid]
    const floorIdx: number[] = []
    for (let i = 0; i < loopSegs; i++) {
      const p = baseLoop[i]
      floorVerts.push(p.x - p.nx * .020, floorY, p.z - p.nz * .020)
      const ni = (i + 1) % loopSegs
      floorIdx.push(0, 1 + ni, 1 + i)
    }
    const floorGeo = new T.BufferGeometry()
    floorGeo.setAttribute('position', new T.Float32BufferAttribute(floorVerts, 3))
    floorGeo.setIndex(floorIdx)
    floorGeo.computeVertexNormals()
    body.add(new T.Mesh(floorGeo, cockpitCavityMat))
  }
  // Driver shoulders & neck collar tucked deep inside the cockpit hole below the helmet.
  const driverShoulders = new T.Mesh(new T.SphereGeometry(.155, 18, 12), driverSuitMat)
  driverShoulders.scale.set(1.06, .52, .86)
  driverShoulders.position.set(0, .445, -.27)
  body.add(driverShoulders)
  // Subtle dark steering wheel top rim peeking inside the forward cockpit cavity.
  const wheelHint = new T.Mesh(new T.BoxGeometry(.16, .048, .022), carbon)
  wheelHint.position.set(0, .468, -.52)
  wheelHint.rotation.x = .24
  body.add(wheelHint)
  // Sculpted headrest padding nested strictly inside the roll-hoop walls behind the helmet.
  shell([
    [-.06,.118,.645,.46],
    [.02,.138,.665,.46],
    [.11,.128,.655,.46],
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

  // Authentic 2026 concept Halo: single seamless horseshoe upper rim + swept tapered
  // central pylon (zero center circle/sphere bump), anchored directly into the monocoque crest
  // and both upper roll-hoop shoulders.
  const haloPylonPts = [
    new T.Vector3(0,.488,-.92),
    new T.Vector3(0,.562,-.80),
    new T.Vector3(0,.660,-.67),
    new T.Vector3(0,.742,-.54),
    new T.Vector3(0,.778,-.455),
  ]
  aeroTube(haloPylonPts,t=>[
    T.MathUtils.lerp(.040,.028,t),
    T.MathUtils.lerp(.054,.024,t),
  ],blue,24,16)
  // Continuous unbroken horseshoe loop sweeping smoothly across the front brow into both shoulders.
  const haloRimPts = [
    new T.Vector3(-.140,.725,.165),
    new T.Vector3(-.205,.742,.06),
    new T.Vector3(-.272,.760,-.10),
    new T.Vector3(-.278,.772,-.27),
    new T.Vector3(-.185,.778,-.415),
    new T.Vector3(0,.780,-.455),
    new T.Vector3(.185,.778,-.415),
    new T.Vector3(.278,.772,-.27),
    new T.Vector3(.272,.760,-.10),
    new T.Vector3(.205,.742,.06),
    new T.Vector3(.140,.725,.165),
  ]
  aeroTube(haloRimPts,t=>{
    const center = Math.sin(Math.PI*t)
    return [
      T.MathUtils.lerp(.026,.032,center),
      T.MathUtils.lerp(.022,.026,center),
    ]
  },blue,40,16)

  // Sculpted 2026 concept 3-element gull-wing front wing:
  //   - Three distinct curved airfoil elements separated by tight ~0.8–1.0 cm slot gaps.
  //   - Clean vertical endplates with NO upper diveplane/extra upward element.
  //   - Smoothly curved spoon-lip side footplate flaring outward along the bottom of each endplate.
  const fwWave = (u: number) => T.MathUtils.smoothstep(Math.abs(u), .04, .76)
  const fwSweep = (u: number) => .24 * Math.pow(Math.abs(u), 1.75)
  const fwGeom = (u: number) => {
    const au = Math.abs(u)
    const w = fwWave(u)
    const zS = fwSweep(u)
    const e1Lead = -2.75 + zS
    const e1Chord = .175 - .025 * au
    const e1Trail = e1Lead + e1Chord
    const e1Y = .088 + .052 * w
    const e1Pitch = .09 + .03 * w
    const e1TEy = e1Y + .5 * e1Chord * Math.sin(e1Pitch)

    const e2Lead = e1Trail + .008
    const e2Chord = .140 - .018 * au
    const e2Trail = e2Lead + e2Chord
    const e2LEy = e1TEy + .010
    const e2Pitch = .19 + .07 * Math.sin(Math.PI * Math.min(1, au * 1.1))
    const e2Y = e2LEy + .5 * e2Chord * Math.sin(e2Pitch)
    const e2TEy = e2LEy + e2Chord * Math.sin(e2Pitch)

    const e3Lead = e2Trail + .008
    const e3Chord = .130 - .018 * au
    const e3Trail = e3Lead + e3Chord
    const e3LEy = e2TEy + .010
    const e3Pitch = .28 + .10 * Math.sin(Math.PI * Math.min(1, au * 1.15))
    const e3Y = e3LEy + .5 * e3Chord * Math.sin(e3Pitch)
    return { au, e1Lead, e1Trail, e1Y, e1Pitch, e2Lead, e2Trail, e2Y, e2Pitch, e3Lead, e3Trail, e3Y, e3Pitch }
  }
  // Element 1: fixed gull-wing main plane with crisp white leading-edge lip.
  airfoilWing(.88, 40, 12, u => {
    const g = fwGeom(u)
    return {
      y: g.e1Y,
      zLead: g.e1Lead,
      zTrail: g.e1Trail,
      thick: .018 - .003 * g.au,
      camber: -.009,
      pitch: g.e1Pitch,
    }
  }, blue, frontWing)
  airfoilWing(.874, 36, 6, u => {
    const g = fwGeom(u)
    const strip = .028
    const off = -((g.e1Trail - g.e1Lead) * .5 - strip * .5)
    return {
      y: g.e1Y + off * Math.sin(g.e1Pitch) + .001,
      zLead: (g.e1Lead + g.e1Trail) * .5 + off * Math.cos(g.e1Pitch) - strip * .5,
      zTrail: (g.e1Lead + g.e1Trail) * .5 + off * Math.cos(g.e1Pitch) + strip * .5,
      thick: .010,
      camber: -.002,
      pitch: g.e1Pitch,
    }
  }, liveryWhite, frontWing)
  // Twin thin carbon nose-to-front-wing mounting pillars tucked cleanly under the nose underside.
  for (const side of [-1,1]) {
    aeroTube([
      new T.Vector3(side*.028,.100,-2.59),
      new T.Vector3(side*.028,.140,-2.54),
    ],()=>[.009,.026],carbon,4,8,frontWing)
  }
  // Elements 2 & 3: active aero flaps separated by tight ~0.8–1.0 cm slot gaps;
  // in Straight Mode they rotate flat to shed front downforce and drag.
  const flapPivY = .125, flapPivZ = -2.54
  const frontFlap = new T.Group()
  frontFlap.position.set(0, flapPivY, flapPivZ)
  // Element 2 (middle flap) + crisp red leading-edge accent.
  airfoilWing(.872, 36, 10, u => {
    const g = fwGeom(u)
    return {
      y: g.e2Y - flapPivY,
      zLead: g.e2Lead - flapPivZ,
      zTrail: g.e2Trail - flapPivZ,
      thick: .015 - .002 * g.au,
      camber: -.007,
      pitch: g.e2Pitch,
    }
  }, blue, frontFlap)
  airfoilWing(.870, 32, 6, u => {
    const g = fwGeom(u)
    const strip = .024
    const off = -((g.e2Trail - g.e2Lead) * .5 - strip * .5)
    return {
      y: g.e2Y - flapPivY + off * Math.sin(g.e2Pitch) + .001,
      zLead: (g.e2Lead + g.e2Trail) * .5 - flapPivZ + off * Math.cos(g.e2Pitch) - strip * .5,
      zTrail: (g.e2Lead + g.e2Trail) * .5 - flapPivZ + off * Math.cos(g.e2Pitch) + strip * .5,
      thick: .009,
      camber: -.002,
      pitch: g.e2Pitch,
    }
  }, liveryRed, frontFlap)
  // Element 3 (rear upper flap) + crisp white leading-edge accent.
  airfoilWing(.872, 36, 10, u => {
    const g = fwGeom(u)
    return {
      y: g.e3Y - flapPivY,
      zLead: g.e3Lead - flapPivZ,
      zTrail: g.e3Trail - flapPivZ,
      thick: .014 - .002 * g.au,
      camber: -.006,
      pitch: g.e3Pitch,
    }
  }, blue, frontFlap)
  airfoilWing(.870, 32, 6, u => {
    const g = fwGeom(u)
    const strip = .022
    const off = -((g.e3Trail - g.e3Lead) * .5 - strip * .5)
    return {
      y: g.e3Y - flapPivY + off * Math.sin(g.e3Pitch) + .001,
      zLead: (g.e3Lead + g.e3Trail) * .5 - flapPivZ + off * Math.cos(g.e3Pitch) - strip * .5,
      zTrail: (g.e3Lead + g.e3Trail) * .5 - flapPivZ + off * Math.cos(g.e3Pitch) + strip * .5,
      thick: .008,
      camber: -.002,
      pitch: g.e3Pitch,
    }
  }, liveryWhite, frontFlap)
  frontWing.add(frontFlap)
  // Clean sculpted vertical endplates (NO extra upward diveplane element) enclosing all 3 elements,
  // with a smoothly curved outward-flaring footplate along the bottom edge.
  const fwEpShape = new T.Shape()
  fwEpShape.moveTo(.23,.092)
  fwEpShape.quadraticCurveTo(.04,.094,-.21,.098)
  fwEpShape.quadraticCurveTo(-.23,.106,-.23,.138)
  fwEpShape.quadraticCurveTo(-.23,.215,-.18,.242)
  fwEpShape.quadraticCurveTo(-.05,.245,.08,.196)
  fwEpShape.quadraticCurveTo(.19,.152,.23,.122)
  fwEpShape.closePath()
  const fwEpGeo = new T.ExtrudeGeometry(fwEpShape,{depth:.018,bevelEnabled:true,bevelThickness:.005,bevelSize:.004,bevelSegments:3})
  fwEpGeo.translate(0,0,-.009)
  fwEpGeo.rotateY(Math.PI/2)
  for (const side of [-1,1]) {
    const fwEp = new T.Mesh(fwEpGeo,blue)
    fwEp.position.set(side*.880,0,-2.31)
    frontWing.add(fwEp)
    // Curved outward-flaring bottom footplate: dips gracefully downward then curls upward at its outer lip.
    const foot = airfoilWing(.068, 16, 10, u => {
      // t = 0 sits tucked inside the endplate base; t = 1 is the curled outer lip.
      const t = (u * side + 1) * .5
      const yCurve = .098 - .052 * Math.sin(Math.PI * Math.pow(t, .82)) + .028 * Math.pow(t, 2.2)
      return {
        y: yCurve,
        zLead: -2.52 + .045 * t,
        zTrail: -2.09 - .055 * t,
        thick: .011 - .004 * t,
        camber: -.004,
        pitch: .03 * t,
      }
    }, blue, frontWing)
    foot.position.x = side * .936
  }
  box(carbon,0,.174,1.94,1.13,.095,.46).rotation.x = -.2
  // Sculpted modern F1 tulip/wine-glass rear wing outer structure (flared curved endplates,
  // dual gull-wing lower beam wing, central exhaust) paired with the previous sleek spoon
  // main plane and contoured active upper flap (blue/white/carbon palette, zero logos):
  const spoonAt = (u: number) => Math.pow(Math.abs(u), 2.1)
  airfoilWing(.654, 36, 14, u => {
    const au = Math.abs(u)
    const s = spoonAt(u)
    const leY = .695 + .075 * s
    const leZ = 1.755 + .020 * s
    const teY = .735 + .070 * s
    const teZ = 1.965 + .013 * s
    return {
      y: (leY + teY) * .5,
      zLead: leZ,
      zTrail: teZ,
      thick: .028 - .005 * au,
      camber: -.018 - .006 * (1 - s),
      pitch: Math.atan2(teY - leY, teZ - leZ),
    }
  }, blue, rearWing)

  // Swept flared tulip endplates (narrow lower base curving outward & upward, rounding smoothly
  // over the top shoulder into the wing) built as closed watertight lofted airfoil slabs.
  function tulipEndplate(side: number) {
    const spine = new T.CatmullRomCurve3([
      new T.Vector3(side * .506, .250, 0),
      new T.Vector3(side * .498, .410, 0),
      new T.Vector3(side * .548, .565, 0),
      new T.Vector3(side * .648, .760, 0),
      new T.Vector3(side * .668, .868, 0),
      new T.Vector3(side * .618, .930, 0),
    ], false, 'centripetal')
    const zLeadC = new T.CatmullRomCurve3([
      new T.Vector3(1.94, .012, 0),
      new T.Vector3(1.93, .011, 0),
      new T.Vector3(1.89, .012, 0),
      new T.Vector3(1.81, .013, 0),
      new T.Vector3(1.76, .013, 0),
      new T.Vector3(1.79, .011, 0),
    ], false, 'centripetal')
    const zTrailC = new T.CatmullRomCurve3([
      new T.Vector3(2.120, 0, 0),
      new T.Vector3(2.125, 0, 0),
      new T.Vector3(2.138, 0, 0),
      new T.Vector3(2.148, 0, 0),
      new T.Vector3(2.150, 0, 0),
      new T.Vector3(2.138, 0, 0),
    ], false, 'centripetal')
    const vSegs = 24, rSegs = 14
    const pts: number[] = [], inds: number[] = []
    const up = new T.Vector3()
    const out = new T.Vector3()
    for (let i = 0; i <= vSegs; i++) {
      const v = i / vSegs
      const p = spine.getPoint(v)
      const tan = spine.getTangent(v).normalize()
      // Tangent lies in XY plane; outward normal points (+side, slightly downward).
      out.set(side * tan.y, -side * tan.x, 0).normalize()
      up.copy(tan)
      const zl = zLeadC.getPoint(v), zt = zTrailC.getPoint(v)
      const zMid = (zl.x + zt.x) * .5
      const halfZ = (zt.x - zl.x) * .5
      const halfT = zl.y
      for (let j = 0; j < rSegs; j++) {
        const a = (j / rSegs) * Math.PI * 2
        const cz = Math.cos(a) * halfZ
        const ct = Math.sin(a) * halfT
        pts.push(p.x + out.x * ct, p.y + out.y * ct, zMid + cz)
      }
      if (i === 0) {
        for (let j = 1; j < rSegs - 1; j++) inds.push(0, j + 1, j)
      }
      if (i === vSegs) {
        const k = i * rSegs
        for (let j = 1; j < rSegs - 1; j++) inds.push(k, k + j, k + j + 1)
      }
      if (i > 0) {
        const prev = (i - 1) * rSegs, curr = i * rSegs
        for (let j = 0; j < rSegs; j++) {
          const nj = (j + 1) % rSegs
          const a = prev + j, b = curr + j, c = prev + nj, d = curr + nj
          if (side > 0) inds.push(a, c, b, b, c, d)
          else inds.push(a, b, c, b, d, c)
        }
      }
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
    geo.setIndex(inds)
    geo.computeVertexNormals()
    rearWing.add(new T.Mesh(geo, blue))
  }
  tulipEndplate(-1)
  tulipEndplate(1)

  // Dual gull-wing lower beam wing sweeping symmetrically from the central crash structure
  // cleanly into the lower legs of both curved tulip endplates (zero overhang or gaps).
  for (const side of [-1, 1]) {
    const beam = airfoilWing(.225, 18, 10, u => {
      // t = 0 sits inside central crash pod (|x|=.053); t = 1 anchors into endplate leg (|x|=.503).
      const t = (u * side + 1) * .5
      const arch = .365 + .078 * Math.sin(Math.PI * Math.pow(t, .88)) + .030 * t
      return {
        y: arch,
        zLead: 1.94 + .015 * t,
        zTrail: 2.11 + .008 * t,
        thick: .018 - .003 * t,
        camber: -.008,
        pitch: .14 + .04 * (1 - t),
      }
    }, blue, rearWing)
    beam.position.x = side * .278
  }

  // Central circular carbon exhaust pipe extending solidly from the tail above the FIA rain light,
  // seated on a carbon cradle connecting straight down into the rear crash structure.
  const exhaustOuter = new T.Mesh(new T.CylinderGeometry(.054, .058, .26, 20), carbon)
  exhaustOuter.rotation.x = Math.PI / 2
  exhaustOuter.position.set(0, .435, 2.03)
  body.add(exhaustOuter)
  const exhaustHole = new T.Mesh(new T.CircleGeometry(.044, 18), new T.MeshBasicMaterial({color:0x04070e}))
  exhaustHole.position.set(0, .435, 2.162)
  body.add(exhaustHole)
  box(carbon, 0, .355, 2.05, .105, .17, .22)

  // 2) Support structure anchored solidly into the rear crash structure & diffuser below,
  //    and tucked strictly underneath the reverted spoon main plane (no floating ends or poke-through).
  const pivotY = .865, pivotZ = 1.990
  aeroTube([
    new T.Vector3(0, .36, 1.92),
    new T.Vector3(0, .54, 1.88),
    new T.Vector3(0, .685, 1.855),
  ], t => [T.MathUtils.lerp(.026, .018, t), T.MathUtils.lerp(.062, .048, t)], carbon, 8, 12, rearWing)
  for (const side of [-1, 1]) {
    aeroTube([
      new T.Vector3(side * .135, .245, 1.90),
      new T.Vector3(side * .135, .48, 1.87),
      new T.Vector3(side * .135, .688, 1.855),
    ], () => [.010, .024], carbon, 8, 8, rearWing)
  }
  aeroTube([
    new T.Vector3(0, .685, 1.835),
    new T.Vector3(0, .712, 1.720),
    new T.Vector3(0, .785, 1.680),
    new T.Vector3(0, .855, 1.720),
    new T.Vector3(0, .878, 1.795),
  ], t => [T.MathUtils.lerp(.018, .026, t), T.MathUtils.lerp(.030, .032, t)], carbon, 24, 14, rearWing)
  // Compact central actuator pod extending back to embrace the upper flap pivot bearing.
  shell([
    [1.71, .024, .898, .842],
    [1.78, .038, .914, .834],
    [1.87, .035, .916, .842],
    [1.95, .022, .902, .850],
    [2.005, .014, .886, .852],
  ], carbon, 3, 18, rearWing)

  // 3) Reverted sleek single full-width active upper flap following the exact spoon contour so
  //    closed mode reads as one continuous wing (~1.3–1.5 cm slot gap), flipping cleanly open
  //    in Straight Mode around (pivotY, pivotZ).
  const flapSection = (u: number) => {
    const s = spoonAt(u)
    const leY = .748 + .068 * s
    const leZ = 1.948 + .015 * s
    const teY = .880 + .022 * s
    const teZ = 2.125 - .002 * s
    const chord = Math.hypot(teZ - leZ, teY - leY)
    const pitch = Math.atan2(teY - leY, teZ - leZ)
    return { leY, leZ, teY, teZ, midY: (leY + teY) * .5, midZ: (leZ + teZ) * .5, chord, pitch }
  }
  const rearFlap = new T.Group()
  rearFlap.position.set(0, pivotY, pivotZ)
  airfoilWing(.654, 36, 12, u => {
    const au = Math.abs(u)
    const f = flapSection(u)
    return {
      y: f.midY - pivotY,
      zLead: f.midZ - pivotZ - f.chord * .5,
      zTrail: f.midZ - pivotZ + f.chord * .5,
      thick: .022 - .004 * au,
      camber: -.014 * (1 - .25 * au * au),
      pitch: f.pitch,
    }
  }, blue, rearFlap)
  // Flush white trailing-edge accent trim (no logos) matching the exact spoon flap contour.
  airfoilWing(.650, 28, 6, u => {
    const f = flapSection(u)
    const trimChord = .038
    const off = f.chord * .5 - trimChord * .5
    const cy = f.midY - pivotY + off * Math.sin(f.pitch)
    const cz = f.midZ - pivotZ + off * Math.cos(f.pitch)
    return {
      y: cy,
      zLead: cz - trimChord * .5,
      zTrail: cz + trimChord * .5,
      thick: .012,
      camber: -.002,
      pitch: f.pitch,
    }
  }, liveryWhite, rearFlap)
  // Compact pivot bearing caps plus a short central actuator strut attaching the pod solidly
  // to the upper flap in both closed and straight-mode open positions.
  const centerFlap = flapSection(0)
  aeroTube([
    new T.Vector3(0, 0, 0),
    new T.Vector3(0, centerFlap.midY - pivotY, centerFlap.midZ - pivotZ),
  ], () => [.014, .018], carbon, 4, 8, rearFlap)
  for (const ax of [-.642, 0, .642]) {
    const pin = new T.Mesh(new T.CylinderGeometry(.012, .012, ax === 0 ? .030 : .018, 12), carbon)
    pin.rotation.z = Math.PI / 2
    pin.position.set(ax, 0, 0)
    rearFlap.add(pin)
  }
  rearWing.add(rearFlap)

  const rainLight = new T.MeshBasicMaterial({color:0xff3422})
  // Central FIA rain light mounted flush on the rear face of the carbon crash structure.
  box(rainLight,0,.272,2.172,.105,.12,.025)
  // Angled rain strips seated flush along the curved trailing faces of the tulip endplates.
  const wingLights = [-1,1].map(side=>{
    const light = box(rainLight,.596*side,.662,2.149,.020,.16,.016)
    light.rotation.z = -side*.485
    return light
  })
  rearWing.add(...wingLights)

  const suspension: {
    wheel:T.Group, arms:T.Mesh[], tread:number, displacement:number, velocity:number
  }[] = []
  for (const side of [-1,1]) {
    box(carbon,side*.51,.17,2,.025,.18,.41)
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
      for (let i=0;i<6;i++) {
        const spoke = new T.Mesh(cube,carbon)
        spoke.scale.set(.014,.46,.028)
        spoke.position.x = side*width/2
        spoke.rotation.x = i*Math.PI/6
        wheel.add(spoke)
      }
      const arms = [-.38,.38].map(angle=>{
        const arm = box(carbon,.48*side,.31,z,.86,.032,.054)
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
  let frontAeroState = 0
  let rearAeroState = 0
  function setAero(frontTarget:number,dt:number,rearTarget=frontTarget) {
    frontAeroState += T.MathUtils.clamp(frontTarget-frontAeroState,-3.2*dt,3.2*dt)
    rearAeroState += T.MathUtils.clamp(rearTarget-rearAeroState,-3.2*dt,3.2*dt)
    // Compact "Macarena" Straight Mode: upper flap flips ~136° backward & up over (y=.865, z=1.990),
    // opening to a sleek tight gap just above the endplates (~12–18 cm above the main plane).
    const frontSmooth = frontAeroState * frontAeroState * (3 - 2 * frontAeroState)
    const rearSmooth = rearAeroState * rearAeroState * (3 - 2 * rearAeroState)
    rearFlap.rotation.x = -2.38 * rearSmooth
    frontFlap.rotation.x = .29 * frontSmooth
  }
  function resetSuspension() {
    frontAeroState = rearAeroState = 0
    for (const spring of suspension) {
      spring.displacement = spring.velocity = 0
      spring.wheel.rotation.x = 0
    }
  }
  return {car,updateSuspension,resetSuspension,setWeather,setAero,
    parts:{frontWing,rearWing,nose,tail,flanks,suspension,cube,materials:[carbon,blue,liveryWhite,liveryRed]}}
}
