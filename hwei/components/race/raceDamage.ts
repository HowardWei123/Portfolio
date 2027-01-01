import * as T from 'three'
import type { makeCar } from './raceCar'
import type { Contact } from './driver'

export type DamageStatus = 'damaged' | 'broken' | 'lost'
export type DamageItem = {
  id:string
  label:string
  status:DamageStatus
  cost:number
  critical:boolean
  internal?:boolean
  anchor:[number,number,number]
}

export type DamageState = {
  cost:number
  critical:boolean
  items:DamageItem[]
  frontAeroLoss:number
  rearAeroLoss:number
  aeroLoss:number
  powerLoss:number
  suspensionLoss:number
  brakeLoss:number
  dragLoss:number
  pull:number
}

type PartSpec = {
  fullCost:number
  damagedCost:number
  brokenCost:number
  criticalOn:Record<DamageStatus,boolean>
}

// Replacement/repair estimates (USD) grounded in modern F1 part costs:
// - Power unit (engine + hybrid/electrical): ~$8M-$18M+
// - Chassis / monocoque (survival cell): ~$650K-$1.2M
// - Gearbox / transmission: ~$300K-$750K
// - Front wing & nose assembly: ~$130K-$300K (split: front wing $160K + nose $110K = $270K)
// - Floor: ~$130K+
// - Rear wing: ~$80K-$150K
// - Hydraulics & cooling: ~$150K-$220K+ each (sidepods house radiator/cooling assemblies)
// - Brakes (full set): ~$66K-$180K ($30K/corner = $120K full set)
// - Steering wheel: ~$45K-$100K
// - Wiring, looms, driveshafts & bearings: ~$35K-$50K+
// - Fuel tank / assembly: ~$30K-$140K
// - Halo: ~$14K-$20K
// - Tires (per set): ~$2.5K-$3K ($700/tyre = $2.8K/set)
const PART_SPECS:Record<string,PartSpec> = {
  'power-unit': {
    fullCost: 12_000_000, damagedCost: 3_600_000, brokenCost: 9_600_000,
    criticalOn: {damaged:true, broken:true, lost:true},
  },
  chassis: {
    fullCost: 900_000, damagedCost: 225_000, brokenCost: 900_000,
    criticalOn: {damaged:false, broken:true, lost:true},
  },
  gearbox: {
    fullCost: 500_000, damagedCost: 175_000, brokenCost: 500_000,
    criticalOn: {damaged:false, broken:true, lost:true},
  },
  'front-wing': {
    fullCost: 160_000, damagedCost: 56_000, brokenCost: 120_000,
    criticalOn: {damaged:false, broken:false, lost:false},
  },
  nose: {
    fullCost: 110_000, damagedCost: 44_000, brokenCost: 88_000,
    criticalOn: {damaged:false, broken:false, lost:false},
  },
  floor: {
    fullCost: 130_000, damagedCost: 45_000, brokenCost: 130_000,
    criticalOn: {damaged:false, broken:true, lost:true},
  },
  'rear-wing': {
    fullCost: 115_000, damagedCost: 40_000, brokenCost: 115_000,
    criticalOn: {damaged:false, broken:true, lost:true},
  },
  tail: {
    fullCost: 90_000, damagedCost: 35_000, brokenCost: 90_000,
    criticalOn: {damaged:true, broken:true, lost:true},
  },
  sidepod: {
    fullCost: 185_000, damagedCost: 65_000, brokenCost: 185_000,
    criticalOn: {damaged:false, broken:true, lost:true},
  },
  bargeboard: {
    fullCost: 45_000, damagedCost: 15_000, brokenCost: 35_000,
    criticalOn: {damaged:false, broken:false, lost:false},
  },
  cooling: {
    fullCost: 185_000, damagedCost: 65_000, brokenCost: 185_000,
    criticalOn: {damaged:false, broken:true, lost:true},
  },
  hydraulics: {
    fullCost: 185_000, damagedCost: 65_000, brokenCost: 185_000,
    criticalOn: {damaged:false, broken:true, lost:true},
  },
  brakes: {
    fullCost: 30_000, damagedCost: 12_000, brokenCost: 30_000,
    criticalOn: {damaged:false, broken:true, lost:true},
  },
  'steering-wheel': {
    fullCost: 70_000, damagedCost: 25_000, brokenCost: 70_000,
    criticalOn: {damaged:false, broken:true, lost:true},
  },
  wiring: {
    fullCost: 42_500, damagedCost: 15_000, brokenCost: 42_500,
    criticalOn: {damaged:false, broken:true, lost:true},
  },
  driveshaft: {
    fullCost: 42_500, damagedCost: 15_000, brokenCost: 42_500,
    criticalOn: {damaged:false, broken:true, lost:true},
  },
  'fuel-tank': {
    fullCost: 85_000, damagedCost: 30_000, brokenCost: 85_000,
    criticalOn: {damaged:false, broken:true, lost:true},
  },
  halo: {
    fullCost: 17_000, damagedCost: 6_000, brokenCost: 17_000,
    criticalOn: {damaged:false, broken:true, lost:true},
  },
  suspension: {
    fullCost: 110_000, damagedCost: 40_000, brokenCost: 90_000,
    criticalOn: {damaged:true, broken:true, lost:true},
  },
  tyre: {
    fullCost: 700, damagedCost: 700, brokenCost: 700,
    criticalOn: {damaged:true, broken:true, lost:true},
  },
}

const statusRank:Record<DamageStatus,number> = {damaged:1,broken:2,lost:3}

export function formatDamageCost(cost:number, compact=false):string {
  const rounded = Math.round(Math.max(0,cost))
  if (rounded === 0) return '$0'
  if (compact) {
    if (rounded >= 1_000_000) {
      const m = rounded / 1_000_000
      return `$${m >= 10 ? m.toFixed(1) : m.toFixed(2)}M`
    }
    if (rounded >= 1_000) {
      const k = rounded / 1_000
      return `$${k >= 100 ? Math.round(k) : k.toFixed(k % 1 === 0 ? 0 : 1)}K`
    }
  }
  return '$' + rounded.toLocaleString('en-US')
}

function specFor(id:string):PartSpec {
  if (id.startsWith('pod-')) return PART_SPECS.sidepod
  if (id.startsWith('board-')) return PART_SPECS.bargeboard
  if (id.startsWith('susp-')) return PART_SPECS.suspension
  if (id.startsWith('tyre-')) return PART_SPECS.tyre
  if (id.startsWith('brakes-')) return PART_SPECS.brakes
  if (id.startsWith('driveshaft-')) return PART_SPECS.driveshaft
  return PART_SPECS[id] ?? PART_SPECS.chassis
}

function costFor(spec:PartSpec, status:DamageStatus):number {
  if (status === 'lost') return spec.fullCost
  if (status === 'broken') return spec.brokenCost
  return spec.damagedCost
}

type Piece = {
  mesh:T.Object3D, velocity:T.Vector3, spin:T.Vector3, floor:number, wheel:boolean, weight:number
}

type InternalCandidate = {
  id:string
  label:string
  chance:number
  anchor:(side:number, corner?:{key:string, name:string, xSign:number, zPos:number})=>[number,number,number]
  perCorner?:boolean
}

const INTERNAL_IDS = new Set([
  'power-unit','chassis','gearbox','cooling','hydraulics','wiring','fuel-tank','steering-wheel','halo',
])

function isInternalPart(id:string):boolean {
  return INTERNAL_IDS.has(id) || id.startsWith('brakes-') || id.startsWith('driveshaft-')
}

// Zone-mapped critical internal systems that a wall impact can shock/damage.
const FRONT_INTERNAL:InternalCandidate[] = [
  {id:'hydraulics', label:'Hydraulics', chance:.024, anchor:()=>[0,.34,-.75]},
  {id:'wiring', label:'Wiring & looms', chance:.022, anchor:()=>[0,.36,-.45]},
  {id:'steering-wheel', label:'Steering wheel', chance:.018, anchor:()=>[0,.52,-.55]},
  {id:'chassis', label:'Chassis / monocoque', chance:.014, anchor:()=>[0,.44,-.95]},
  {id:'halo', label:'Halo', chance:.008, anchor:()=>[0,.78,-.28]},
]

const REAR_INTERNAL:InternalCandidate[] = [
  {id:'power-unit', label:'Power unit', chance:.024, anchor:()=>[0,.46,.95]},
  {id:'gearbox', label:'Gearbox', chance:.028, anchor:()=>[0,.28,1.55]},
  {id:'hydraulics', label:'Hydraulics', chance:.022, anchor:()=>[0,.34,1.25]},
  {id:'wiring', label:'Wiring & looms', chance:.020, anchor:()=>[0,.36,.55]},
  {id:'fuel-tank', label:'Fuel tank', chance:.014, anchor:()=>[0,.38,.05]},
  {id:'cooling', label:'Cooling system', chance:.018, anchor:s=>[Math.sign(s||1)*.38,.42,.25]},
]

const SIDE_INTERNAL:InternalCandidate[] = [
  {id:'cooling', label:'Cooling system', chance:.028, anchor:s=>[Math.sign(s||1)*.38,.42,.25]},
  {id:'hydraulics', label:'Hydraulics', chance:.022, anchor:s=>[Math.sign(s||1)*.28,.34,.55]},
  {id:'fuel-tank', label:'Fuel tank', chance:.015, anchor:()=>[0,.38,.05]},
  {id:'wiring', label:'Wiring & looms', chance:.020, anchor:s=>[Math.sign(s||1)*.25,.36,.35]},
  {id:'power-unit', label:'Power unit', chance:.014, anchor:()=>[0,.46,.95]},
  {id:'chassis', label:'Chassis / monocoque', chance:.016, anchor:()=>[0,.44,-.95]},
]

const FRONT_CORNER_INTERNAL:InternalCandidate[] = [
  {id:'brakes', label:'brakes', chance:.028, perCorner:true, anchor:(_,c)=>[c!.xSign*.68,.32,c!.zPos]},
  {id:'hydraulics', label:'Hydraulics', chance:.018, anchor:s=>[Math.sign(s||1)*.30,.34,-.65]},
  {id:'wiring', label:'Wiring & looms', chance:.016, anchor:s=>[Math.sign(s||1)*.26,.36,-.45]},
  {id:'steering-wheel', label:'Steering wheel', chance:.015, anchor:()=>[0,.52,-.55]},
]

const REAR_CORNER_INTERNAL:InternalCandidate[] = [
  {id:'driveshaft', label:'driveshaft', chance:.030, perCorner:true, anchor:(_,c)=>[c!.xSign*.36,.28,c!.zPos]},
  {id:'brakes', label:'brakes', chance:.025, perCorner:true, anchor:(_,c)=>[c!.xSign*.68,.32,c!.zPos]},
  {id:'gearbox', label:'Gearbox', chance:.020, anchor:()=>[0,.28,1.55]},
  {id:'hydraulics', label:'Hydraulics', chance:.018, anchor:s=>[Math.sign(s||1)*.28,.34,1.15]},
  {id:'power-unit', label:'Power unit', chance:.014, anchor:()=>[0,.46,.95]},
  {id:'wiring', label:'Wiring & looms', chance:.016, anchor:()=>[0,.36,.55]},
]

export function createDamage(scene:T.Scene,parts:ReturnType<typeof makeCar>['parts']) {
  const debris:Piece[] = []
  const records = new Map<string,DamageItem>()
  const tyreWear = new Map<string,number>()
  let loosePanels = 0
  let cooldown = 0
  let internalCooldown = 0
  let lastInternalSeverity = 0

  function mark(id:string,label:string,status:DamageStatus,anchor:[number,number,number]) {
    const spec = specFor(id)
    const nextCost = costFor(spec,status)
    const nextCritical = spec.criticalOn[status]
    const prev = records.get(id)
    if (!prev || statusRank[status] > statusRank[prev.status] || (statusRank[status] === statusRank[prev.status] && nextCost >= prev.cost)) {
      records.set(id,{id,label,status,cost:nextCost,critical:nextCritical,internal:isInternalPart(id),anchor})
    }
  }

  function rollInternalSystems(hit:Contact) {
    const {severity,along,side,lateral,wheelFirst,scrape} = hit
    if (scrape) {
      if (internalCooldown > 0) return
      internalCooldown = .55
      lastInternalSeverity = severity
    } else {
      if (internalCooldown > 0 && severity < lastInternalSeverity + 6) return
      internalCooldown = .35
      lastInternalSeverity = severity
    }

    const scale = Math.min(2.4,.45 + severity/14) * (scrape ? .35 : 1)
    const breakChance = scrape ? .12 : Math.min(.6,.18 + severity/45)

    let pool:InternalCandidate[]
    let corner:{key:string, name:string, xSign:number, zPos:number} | undefined
    if (wheelFirst) {
      const front = along >= 0
      const left = side < 0
      corner = {
        key: (front?'f':'r')+(left?'l':'r'),
        name: (front?'Front':'Rear')+(left?' left':' right'),
        xSign: left ? -1 : 1,
        zPos: front ? -1.7 : 1.7,
      }
      pool = front ? FRONT_CORNER_INTERNAL : REAR_CORNER_INTERNAL
    } else if (lateral || Math.abs(side) > .45) {
      pool = SIDE_INTERNAL
    } else if (along >= 0) {
      pool = FRONT_INTERNAL
    } else {
      pool = REAR_INTERNAL
    }

    for (const candidate of pool) {
      if (Math.random() >= candidate.chance * scale) continue
      const id = candidate.perCorner && corner ? `${candidate.id}-${corner.key}` : candidate.id
      const label = candidate.perCorner && corner ? `${corner.name} ${candidate.label}` : candidate.label
      const status:DamageStatus = Math.random() < breakChance ? 'broken' : 'damaged'
      mark(id,label,status,candidate.anchor(side,corner))
    }
  }

  function reset() {
    cooldown = 0
    internalCooldown = 0
    lastInternalSeverity = 0
    records.clear()
    tyreWear.clear()
    loosePanels = 0
    for (const piece of debris) scene.remove(piece.mesh)
    debris.length = 0
    parts.frontWing.visible = parts.rearWing.visible = true
    parts.nose.visible = parts.tail.visible = true
    for (const {pod,board} of parts.flanks) {
      pod.visible = board.visible = true
      pod.rotation.set(0,0,0)
    }
    for (const {wheel,arms} of parts.suspension) {
      wheel.visible = true
      wheel.rotation.z = 0
      for (const arm of arms) arm.visible = true
    }
  }

  function scatter(hit:Contact,ground:number) {
    const {severity,normal,slide,along,side,scrape} = hit
    const energy = Math.min(1,severity/42)
    rollInternalSystems(hit)
    function launch(mesh:T.Object3D,radius:number,wheel=false,weight=1) {
      const kick = (1+energy*12)*(.3+Math.random()*.7)
      const glide = slide*(.2+Math.random()*.45)+(Math.random()-.5)*(4+energy*15)
      const velocity = new T.Vector3(normal.x*kick-normal.y*glide,
        (.8+energy*7)*(.4+Math.random()*.6),normal.y*kick+normal.x*glide)
      const spin = new T.Vector3().randomDirection().multiplyScalar(3+energy*18)
      scene.add(mesh)
      debris.push({mesh,velocity,spin,floor:ground+radius,wheel,weight})
    }

    // Copies share the car's geometry and materials. Rotate each about its own centre.
    function detach(part:T.Group,pivot:T.Vector3,wheel=false) {
      if (!part.visible) return false
      const detached = new T.Group()
      detached.position.copy(part.localToWorld(pivot.clone()))
      part.getWorldQuaternion(detached.quaternion)
      const copy = part.clone()
      copy.position.copy(pivot).negate()
      copy.quaternion.identity()
      detached.add(copy)
      part.visible = false
      launch(detached,wheel ? .35 : .13,wheel,wheel ? 6 : 4)
      return true
    }

    // Sustained wall-riding wears down the outer flank and tyres before puncturing.
    if (scrape) {
      for (const flank of parts.flanks) {
        if (flank.side*side<0 || Math.abs(side)<.1) continue
        const label = flank.side<0 ? 'Left' : 'Right'
        const key = flank.side<0 ? 'left' : 'right'
        if (severity>=5 && flank.board.visible) {
          mark(`board-${key}`,`${label} bargeboard`,'damaged',[flank.side*.55,.15,-.25])
        }
        if (severity>=6.5 && flank.pod.visible) {
          mark(`pod-${key}`,`${label} sidepod`,'damaged',[flank.side*.44,.38,.22])
        }
      }
      if (hit.wheelFirst) {
        for (const {wheel} of parts.suspension) {
          if (wheel.position.z*along>0 || wheel.position.x*side<0 || !wheel.visible) continue
          const front = wheel.position.z<0
          const left = wheel.position.x<0
          const corner = (front?'Front':'Rear')+(left?' left':' right')
          const key = (front?'f':'r')+(left?'l':'r')
          const xSign = Math.sign(wheel.position.x)
          const zPos = wheel.position.z
          const nextWear = (tyreWear.get(key) ?? 0) + Math.min(.22,severity*.025)
          tyreWear.set(key,nextWear)
          if (nextWear>=1) {
            mark(`tyre-${key}`,`${corner} tyre puncture`,'damaged',[xSign*.82,.32,zPos])
            if (Math.abs(wheel.rotation.z)<.08) wheel.rotation.z = xSign*.08
          }
        }
      }
      if (cooldown<=0) {
        cooldown=.18
        const count = Math.min(8,Math.floor(2+Math.abs(slide)*.05))
        for (let i=0;i<count && debris.length<90;i++) {
          const fragment = new T.Mesh(parts.cube,parts.materials[i%parts.materials.length])
          fragment.scale.set(.04+Math.random()*.11,.016,.05+Math.random()*.12)
          fragment.position.set(hit.position.x,ground+.22,hit.position.y)
          launch(fragment,.022,false,.6)
        }
      }
      return
    }

    // Front wing & nose assembly (non-critical: makes the car understeery and draggy).
    if (!hit.wheelFirst) {
      if (along>0) {
        if (severity>=8) {
          if (detach(parts.frontWing,new T.Vector3(0,.17,-2.5))) {
            mark('front-wing','Front wing','lost',[0,.18,-2.53])
          }
        } else if (severity>=3.5 && parts.frontWing.visible) {
          mark('front-wing','Front wing','damaged',[0,.18,-2.53])
        }
      } else {
        // Rear wing: damaged is driveable (unstable rear); broken/lost is critical.
        if (severity>=14) {
          if (detach(parts.rearWing,new T.Vector3(0,.75,2))) {
            mark('rear-wing','Rear wing','lost',[0,.82,1.98])
          }
        } else if (severity>=10 && parts.rearWing.visible) {
          mark('rear-wing','Rear wing','broken',[0,.82,1.98])
        } else if (severity>=3.5 && parts.rearWing.visible) {
          mark('rear-wing','Rear wing','damaged',[0,.82,1.98])
        }
      }
    }

    if (!hit.lateral && !hit.wheelFirst) {
      if (along>0) {
        // Nose cone (non-critical: more drag & aero loss).
        if (severity>=14) {
          if (detach(parts.nose,new T.Vector3(0,.28,-2))) {
            mark('nose','Nose cone','lost',[0,.30,-1.95])
          }
        } else if (severity>=7.5 && parts.nose.visible) {
          mark('nose','Nose cone','damaged',[0,.30,-1.95])
        }
      } else {
        // Engine cover (critical when damaged/broken/lost).
        if (severity>=15) {
          if (detach(parts.tail,new T.Vector3(0,.5,1.25))) {
            mark('tail','Engine cover','lost',[0,.68,1.25])
          }
        } else if (severity>=10 && parts.tail.visible) {
          mark('tail','Engine cover','damaged',[0,.68,1.25])
        }
      }
    }

    // Sidepods (critical when broken/lost) & bargeboards (non-critical).
    if (hit.lateral || severity>=20) {
      for (const flank of parts.flanks) {
        if (flank.side*side<0 || Math.abs(side)<.1) continue
        const label = flank.side<0 ? 'Left' : 'Right'
        const key = flank.side<0 ? 'left' : 'right'
        if (severity>=6) {
          if (detach(flank.board,new T.Vector3(flank.side*.5,.18,-.45))) {
            mark(`board-${key}`,`${label} bargeboard`,'lost',[flank.side*.55,.15,-.25])
          }
        } else if (severity>=3.5 && flank.board.visible) {
          mark(`board-${key}`,`${label} bargeboard`,'damaged',[flank.side*.55,.15,-.25])
        }
        if (severity>=16.5) {
          if (detach(flank.pod,new T.Vector3(flank.side*.42,.3,.3))) {
            mark(`pod-${key}`,`${label} sidepod`,'lost',[flank.side*.44,.38,.22])
          }
        } else if (severity>=13 && flank.pod.visible) {
          flank.pod.rotation.z = flank.side*.09
          mark(`pod-${key}`,`${label} sidepod`,'broken',[flank.side*.44,.38,.22])
        } else if (severity>=6.5 && flank.pod.visible) {
          mark(`pod-${key}`,`${label} sidepod`,'damaged',[flank.side*.44,.38,.22])
        }
      }
    }

    // Floor: damaged hurts ground-effect grip; broken is critical.
    if (hit.lateral ? severity>=11 : severity>=18) {
      mark('floor','Floor',severity>=20 ? 'broken' : 'damaged',[0,.12,.15])
    }

    // Tyres, suspension, brakes & rear driveshafts.
    if (hit.wheelFirst ? severity>=6.5 : severity>=15) {
      for (const {wheel,arms} of parts.suspension) {
        if (wheel.position.z*along>0 || (wheel.position.x*side<0 && severity<52)) continue
        if (!wheel.visible) continue
        const front = wheel.position.z<0
        const left = wheel.position.x<0
        const corner = (front?'Front':'Rear')+(left?' left':' right')
        const key = (front?'f':'r')+(left?'l':'r')
        const xSign = Math.sign(wheel.position.x)
        const zPos = wheel.position.z

        const loseWheel = severity>=(hit.wheelFirst ? 16 : 25)
        const breakSusp = severity>=(hit.wheelFirst ? 10.5 : 15)
        const suspHit = severity>=(hit.wheelFirst ? 7.5 : 15)

        if (loseWheel) {
          detach(wheel,new T.Vector3(),true)
          for (const arm of arms) arm.visible=false
          mark(`susp-${key}`,`${corner} suspension`,'lost',[xSign*.46,.32,zPos])
          mark(`tyre-${key}`,`${corner} wheel & tyre`,'lost',[xSign*.82,.35,zPos])
          if (!front) mark(`driveshaft-${key}`,`${corner} driveshaft`,'broken',[xSign*.36,.28,zPos])
        } else if (breakSusp) {
          arms[0].visible=false
          wheel.rotation.z = xSign*Math.min(.85,severity*.045)
          mark(`susp-${key}`,`${corner} suspension`,'broken',[xSign*.46,.32,zPos])
          if (severity>=13) {
            mark(`tyre-${key}`,`${corner} tyre puncture`,'damaged',[xSign*.82,.32,zPos])
          }
        } else if (suspHit) {
          mark(`susp-${key}`,`${corner} suspension`,'damaged',[xSign*.46,.32,zPos])
        } else {
          mark(`tyre-${key}`,`${corner} tyre puncture`,'damaged',[xSign*.82,.32,zPos])
          if (Math.abs(wheel.rotation.z)<.08) wheel.rotation.z = xSign*.08
        }

        if (severity>=14) {
          mark(`brakes-${key}`,`${corner} brakes`,severity>=24 ? 'broken' : 'damaged',[xSign*.68,.32,zPos])
        }
        if (!front && !loseWheel && severity>=15) {
          mark(`driveshaft-${key}`,`${corner} driveshaft`,severity>=21 ? 'broken' : 'damaged',[xSign*.36,.28,zPos])
        }
      }
    }

    // Internal mechanical, electrical, cooling, structural & safety systems.
    if (along<0 && severity>=14) {
      mark('gearbox','Gearbox',severity>=23 ? 'broken' : 'damaged',[0,.28,1.55])
    }
    if ((hit.lateral && severity>=17) || severity>=23) {
      mark('cooling','Cooling system',severity>=23 ? 'broken' : 'damaged',[Math.sign(side||1)*.38,.42,.25])
    }
    if (((hit.lateral || along<0) && severity>=19) || severity>=25) {
      mark('hydraulics','Hydraulics',severity>=25 ? 'broken' : 'damaged',[0,.34,1.25])
    }
    if (severity>=19) {
      mark('wiring','Wiring & looms',severity>=26 ? 'broken' : 'damaged',[0,.36,.55])
    }
    if (severity>=18) {
      mark('chassis','Chassis / monocoque',severity>=29 ? 'broken' : 'damaged',[0,.44,-.95])
    }
    if ((along<0 && severity>=20) || (hit.lateral && severity>=26) || severity>=28) {
      const puStatus:DamageStatus = severity>=36 ? 'lost' : severity>=28 ? 'broken' : 'damaged'
      mark('power-unit','Power unit',puStatus,[0,.46,.95])
    }
    if (severity>=22) {
      mark('fuel-tank','Fuel tank',severity>=28 ? 'broken' : 'damaged',[0,.38,.05])
    }
    if (along>0 && severity>=24) {
      mark('steering-wheel','Steering wheel',severity>=33 ? 'broken' : 'damaged',[0,.52,-.55])
    }
    if (severity>=26) {
      mark('halo','Halo',severity>=34 ? 'broken' : 'damaged',[0,.78,-.28])
    }

    if (severity>4) loosePanels = Math.max(loosePanels,Math.min(12,Math.ceil(severity/2)))
    if (cooldown>0 && severity<8) return
    cooldown=.16
    const count = Math.min(36,Math.floor(severity*.85+Math.abs(slide)*.09))
    for (let i=0;i<count && debris.length<90;i++) {
      const fragment = new T.Mesh(parts.cube,parts.materials[i%parts.materials.length])
      fragment.scale.set(.04+Math.random()*.17,.018,.06+Math.random()*(.09+energy*.24))
      fragment.position.set(hit.position.x,ground+.22,hit.position.y)
      launch(fragment,.022,false,.6)
    }
  }

  function items():DamageItem[] {
    if (!records.size) return []
    return [...records.values()].sort((a,b)=>
      Number(b.critical)-Number(a.critical)
      || statusRank[b.status]-statusRank[a.status]
      || b.cost-a.cost
    )
  }

  function computeState():DamageState {
    let cost = 0
    let critical = false
    let frontAeroLoss = 0
    let rearAeroLoss = 0
    let aeroLoss = 0
    let powerLoss = 0
    let suspensionLoss = 0
    let brakeLoss = 0
    let dragLoss = 0
    let pull = 0

    for (const item of records.values()) {
      cost += item.cost
      if (item.critical) critical = true
      const full = item.status === 'lost' ? 1 : item.status === 'broken' ? .75 : .4
      const sideSign = item.anchor[0] < -.05 ? -1 : item.anchor[0] > .05 ? 1 : 0

      if (item.id === 'front-wing') {
        frontAeroLoss += .36*full
        aeroLoss += .18*full
        dragLoss += .12*full
      } else if (item.id === 'nose') {
        frontAeroLoss += .22*full
        aeroLoss += .12*full
        dragLoss += .18*full
      } else if (item.id === 'rear-wing') {
        rearAeroLoss += .40*full
        aeroLoss += .22*full
        dragLoss += .14*full
      } else if (item.id === 'floor') {
        aeroLoss += .26*full
        rearAeroLoss += .16*full
        dragLoss += .16*full
      } else if (item.id.startsWith('board-')) {
        aeroLoss += .07*full
        dragLoss += .05*full
        pull += sideSign*.055*full
      } else if (item.id.startsWith('pod-')) {
        aeroLoss += .09*full
        powerLoss += .10*full
        dragLoss += .12*full
        pull += sideSign*.08*full
      } else if (item.id === 'tail') {
        powerLoss += .22*full
        dragLoss += .15*full
      } else if (item.id === 'gearbox') {
        powerLoss += .25*full
      } else if (item.id === 'cooling') {
        powerLoss += .18*full
      } else if (item.id === 'hydraulics') {
        powerLoss += .16*full
        brakeLoss += .12*full
      } else if (item.id === 'fuel-tank') {
        powerLoss += .10*full
      } else if (item.id === 'wiring') {
        powerLoss += .15*full
      } else if (item.id === 'power-unit') {
        powerLoss += .50*full
      } else if (item.id === 'chassis') {
        dragLoss += .10*full
        suspensionLoss += .12*full
      } else if (item.id === 'steering-wheel') {
        pull += .14*full
      } else if (item.id.startsWith('brakes-')) {
        brakeLoss += .16*full
        pull += sideSign*.04*full
      } else if (item.id.startsWith('driveshaft-')) {
        powerLoss += .18*full
        pull += sideSign*.07*full
      } else if (item.id.startsWith('susp-') || item.id.startsWith('tyre-')) {
        suspensionLoss += .28*full
        pull += sideSign*.16*full
      }
    }

    return {
      cost,
      critical,
      items: items(),
      frontAeroLoss: Math.min(.55,frontAeroLoss),
      rearAeroLoss: Math.min(.55,rearAeroLoss),
      aeroLoss: Math.min(.72,aeroLoss),
      powerLoss: Math.min(.75,powerLoss),
      suspensionLoss: Math.min(.65,suspensionLoss),
      brakeLoss: Math.min(.55,brakeLoss),
      dragLoss: Math.min(.65,dragLoss),
      pull: T.MathUtils.clamp(pull,-.45,.45),
    }
  }

  function breakdown() {
    return items().map(item=>`${item.label} ${item.status} (${formatDamageCost(item.cost)})`)
  }

  function debrisFocus(carPos:T.Vector3,maxRadius=12) {
    let wx = 0, wz = 0, totalW = 0, spread = 0
    for (const piece of debris) {
      const dx = piece.mesh.position.x - carPos.x
      const dz = piece.mesh.position.z - carPos.z
      const dist = Math.hypot(dx,dz)
      if (dist > maxRadius) continue
      const w = piece.weight * (1 - .4*dist/maxRadius)
      wx += dx*w
      wz += dz*w
      totalW += w
      spread = Math.max(spread,dist)
    }
    if (totalW < .01) return {offsetX:0,offsetZ:0,spread:0,hasDebris:false}
    return {
      offsetX: wx/totalW,
      offsetZ: wz/totalW,
      spread,
      hasDebris: true,
    }
  }

  function hasMovingDebris() {
    for (const piece of debris) {
      if (piece.velocity.lengthSq() > .02) return true
    }
    return false
  }

  function update(dt:number,car:T.Vector3,contacts?:Contact[],retiringSpeed?:number):DamageState {
    const ground = car.y
    cooldown -= dt
    internalCooldown = Math.max(0,internalCooldown - dt)
    if (contacts) for (const hit of contacts) scatter(hit,ground)
    // Loose bodywork shakes free during the final slide, leaving a trail to the wreck.
    if (dt && retiringSpeed!==undefined && retiringSpeed>0 && retiringSpeed<14 &&
        loosePanels && cooldown<=0 && debris.length<110) {
      const mesh = new T.Mesh(parts.cube,parts.materials[loosePanels%parts.materials.length])
      mesh.scale.set(.16,.025,.26)
      mesh.position.copy(car).y+=.35
      const velocity = new T.Vector3((loosePanels%2 ? 1 : -1)*(2+Math.random()*3),1,Math.random()*4-2)
      debris.push({mesh,velocity,spin:new T.Vector3(4,6,3),floor:ground+.04,wheel:false,weight:1.2})
      scene.add(mesh)
      loosePanels--
      cooldown=.12
    }
    for (const {mesh,velocity,spin,floor,wheel} of debris) {
      if (!dt || !velocity.lengthSq()) continue
      velocity.y -= 9.81*dt
      mesh.position.addScaledVector(velocity,dt)
      mesh.rotateX(spin.x*dt).rotateY(spin.y*dt).rotateZ(spin.z*dt)
      if (mesh.position.y<=floor) {
        mesh.position.y = floor
        velocity.y = Math.abs(velocity.y)*(wheel ? .54 : .28)
        if (velocity.y<.6) velocity.y=0
        const damping = Math.exp(-dt*(wheel?1.4:5))
        velocity.multiplyScalar(damping)
        spin.multiplyScalar(damping)
        if (velocity.lengthSq()<.04) velocity.setScalar(0)
      }
    }
    return computeState()
  }

  return {reset,update,breakdown,items,debrisFocus,hasMovingDebris}
}
