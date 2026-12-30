import * as T from 'three'
import type { makeCar } from './raceCar'
import type { Contact } from './driver'

export type DamageStatus = 'damaged' | 'broken' | 'lost'
export type DamageItem = {
  id:string
  label:string
  status:DamageStatus
  anchor:[number,number,number]
}

const statusRank:Record<DamageStatus,number> = {damaged:1,broken:2,lost:3}

type Piece = {
  mesh:T.Object3D, velocity:T.Vector3, spin:T.Vector3, floor:number, wheel:boolean, weight:number
}

export function createDamage(scene:T.Scene,parts:ReturnType<typeof makeCar>['parts']) {
  const debris:Piece[] = []
  const records = new Map<string,DamageItem>()
  let lastImpactLocal:[number,number,number] | undefined
  let loosePanels = 0
  let cooldown = 0

  function mark(id:string,label:string,status:DamageStatus,anchor:[number,number,number]) {
    const prev = records.get(id)
    if (!prev || statusRank[status] >= statusRank[prev.status]) {
      records.set(id,{id,label,status,anchor})
    }
  }

  function reset() {
    cooldown = 0
    records.clear()
    lastImpactLocal = undefined
    loosePanels = 0
    for (const piece of debris) scene.remove(piece.mesh)
    debris.length = 0
    parts.frontWing.visible = parts.rearWing.visible = true
    parts.nose.visible = parts.tail.visible = true
    for (const {pod,board} of parts.flanks) pod.visible = board.visible = true
    for (const {wheel,arms} of parts.suspension) {
      wheel.visible = true
      wheel.rotation.z = 0
      for (const arm of arms) arm.visible = true
    }
  }

  function scatter(hit:Contact,ground:number,totalDamage=0) {
    const {severity,normal,slide,along,side} = hit
    const energy = Math.min(1,severity/42)
    lastImpactLocal = [
      T.MathUtils.clamp(side,-.88,.88),
      .38,
      T.MathUtils.clamp(-along,-2.5,2.1),
    ]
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

    if (!hit.wheelFirst) {
      if (along>0) {
        if (severity>=8) {
          if (detach(parts.frontWing,new T.Vector3(0,.17,-2.5))) {
            mark('front-wing','Front wing','lost',[0,.18,-2.53])
          }
        } else if (severity>=4 && parts.frontWing.visible) {
          mark('front-wing','Front wing','damaged',[0,.18,-2.53])
        }
      } else {
        if (severity>=8) {
          if (detach(parts.rearWing,new T.Vector3(0,.75,2))) {
            mark('rear-wing','Rear wing','lost',[0,.82,1.98])
          }
        } else if (severity>=4 && parts.rearWing.visible) {
          mark('rear-wing','Rear wing','damaged',[0,.82,1.98])
        }
      }
    }
    if (!hit.lateral && !hit.wheelFirst) {
      if (along>0) {
        if (severity>=15) {
          if (detach(parts.nose,new T.Vector3(0,.28,-2))) {
            mark('nose','Nose cone','lost',[0,.30,-1.95])
          }
        } else if (severity>=7.5 && parts.nose.visible) {
          mark('nose','Nose cone','damaged',[0,.30,-1.95])
        }
      } else {
        if (severity>=15) {
          if (detach(parts.tail,new T.Vector3(0,.5,1.25))) {
            mark('tail','Engine cover','lost',[0,.68,1.25])
          }
        } else if (severity>=7.5 && parts.tail.visible) {
          mark('tail','Engine cover','damaged',[0,.68,1.25])
        }
      }
    }
    if (hit.lateral || severity>=23) {
      for (const flank of parts.flanks) {
        if (flank.side*side<0 || Math.abs(side)<.1) continue
        const label = flank.side<0 ? 'Left' : 'Right'
        const key = flank.side<0 ? 'left' : 'right'
        if (severity>=6) {
          if (detach(flank.board,new T.Vector3(flank.side*.5,.18,-.45))) {
            mark(`board-${key}`,`${label} bargeboard`,'lost',[flank.side*.55,.15,-.25])
          }
        } else if (severity>=4 && flank.board.visible) {
          mark(`board-${key}`,`${label} bargeboard`,'damaged',[flank.side*.55,.15,-.25])
        }
        if (severity>=13) {
          if (detach(flank.pod,new T.Vector3(flank.side*.42,.3,.3))) {
            mark(`pod-${key}`,`${label} sidepod`,'lost',[flank.side*.44,.38,.22])
          }
        } else if (severity>=6.5 && flank.pod.visible) {
          mark(`pod-${key}`,`${label} sidepod`,'damaged',[flank.side*.44,.38,.22])
        }
      }
    }
    if (hit.wheelFirst ? severity>4 : severity>=15) {
      for (const {wheel,arms} of parts.suspension) {
        if (wheel.position.z*along>0 || (wheel.position.x*side<0 && severity<52)) continue
        if (!wheel.visible) continue
        const front = wheel.position.z<0
        const left = wheel.position.x<0
        const corner = (front?'Front':'Rear')+(left?' left':' right')
        const key = (front?'f':'r')+(left?'l':'r')
        const xSign = Math.sign(wheel.position.x)
        const zPos = wheel.position.z
        // Light wheel kisses mark the suspension as damaged without bending or hiding arms.
        const severeBreak = hit.wheelFirst ? (severity>=10 || totalDamage>=.48) : severity>=15
        if (!severeBreak) {
          mark(`susp-${key}`,`${corner} suspension`,'damaged',[xSign*.46,.32,zPos])
          continue
        }
        mark(`susp-${key}`,`${corner} suspension`,'broken',[xSign*.46,.32,zPos])
        if (severity>=(hit.wheelFirst ? 16 : 27)) {
          detach(wheel,new T.Vector3(),true)
          mark(`wheel-${key}`,`${corner} wheel`,'lost',[xSign*.82,.35,zPos])
          for (const arm of arms) arm.visible=false
        } else {
          arms[0].visible=false
          wheel.rotation.z = Math.sign(wheel.position.x)*Math.min(.85,severity*.045)
        }
      }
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
    if (records.size) {
      // Show lost parts first, then broken, then damaged.
      return [...records.values()].sort((a,b)=>statusRank[b.status]-statusRank[a.status])
    }
    return [{
      id:'chassis',
      label:'Chassis impact',
      status:'damaged',
      anchor:lastImpactLocal ?? [0,.42,0],
    }]
  }

  function breakdown() {
    return items().map(item=>`${item.label} ${item.status}`)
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

  function update(dt:number,car:T.Vector3,contacts?:Contact[],retiringSpeed?:number,totalDamage=0) {
    const ground = car.y
    cooldown -= dt
    if (contacts) for (const hit of contacts) scatter(hit,ground,totalDamage)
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
  }
  return {reset,update,breakdown,items,debrisFocus,hasMovingDebris}
}
