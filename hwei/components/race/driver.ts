import { MathUtils, Vector2, type Vector3 } from 'three'
import { at, heading, length, point, right } from './raceRoute'
import type { DriveInput } from './driveControls'

type Panel = { start:Vector2, tangent:Vector2, normal:Vector2, span:number }
export type Contact = {
  position:Vector2, severity:number, normal:Vector2, along:number, side:number, slide:number
  lateral:boolean, wheelFirst:boolean
}
// Sample both shoulders of each tyre, in addition to the wing endplates.
const footprint = [[2.73,.89],[1.98,.905],[1.42,.905],[-1.42,.935],[-1.98,.935],[-2.2,.69]]
const xz = (p:Vector3) => new Vector2(p.x,p.z)

// Keep panels in station order so the overpass never collides with the road below.
export class Barriers {
  private walls:Panel[][] = [[],[]]

  add(a:Vector3,b:Vector3,side:number) {
    const start = xz(a)
    const tangent = xz(b).sub(start)
    const span = tangent.length()
    tangent.normalize()
    const normal = new Vector2(tangent.y,-tangent.x).multiplyScalar(side)
    this.walls[side>0 ? 1 : 0].push({start,tangent,normal,span})
  }

  contact(station:number,center:Vector2,forward:Vector2,lateral:Vector2) {
    let depth = 0
    let hit
    for (const wall of this.walls) {
      const index = Math.floor(station/length*wall.length)
      for (const [along,width] of footprint) for (const side of [-1,1]) {
        const arm = forward.clone().multiplyScalar(along).addScaledVector(lateral,width*side)
        const position = center.clone().add(arm)
        let nearest = Infinity
        let panel:Panel | undefined
        for (let j=-3;j<=3;j++) {
          const p = wall[(index+j+wall.length)%wall.length]
          const x = position.x-p.start.x, y = position.y-p.start.y
          const t = MathUtils.clamp(x*p.tangent.x+y*p.tangent.y,0,p.span)
          const d = (x-t*p.tangent.x)**2+(y-t*p.tangent.y)**2
          if (d<nearest) { nearest=d; panel=p }
        }
        if (!panel) continue
        // The base of the rendered barrier is 52 cm thick.
        const penetration = .26 - (position.dot(panel.normal)-panel.start.dot(panel.normal))
        // A square hit loads both wing tips together, without artificial yaw.
        if (hit && panel.normal===hit.normal && Math.abs(penetration-depth)<.005) {
          hit.arm.lerp(arm,.5)
          hit.position.lerp(position,.5)
        } else if (penetration>depth) {
          depth = penetration
          hit = {depth,arm,position,...panel}
        }
      }
    }
    return hit
  }

  // Clamp a camera XZ point so the sightline from pivot (car center) never clips
  // through or ends outside the solid barrier or catch fence.
  clipCamera(station:number,pivot:Vector2,desired:Vector2,clearance=.44) {
    const pad = .26 + clearance
    const dx = desired.x - pivot.x
    const dy = desired.y - pivot.y
    const rayLen = Math.hypot(dx,dy)
    if (rayLen < 1e-4) return {point:pivot.clone(),t:1}
    let bestT = 1
    for (const wall of this.walls) {
      const count = wall.length
      if (!count) continue
      const index = Math.floor(station/length*count)
      const span = Math.min(26,Math.floor(count/2))
      for (let j=-span;j<=span;j++) {
        const p = wall[(index+j+count)%count]
        const dn = dx*p.normal.x + dy*p.normal.y
        if (dn >= -1e-5) continue
        const startDist = (pivot.x-p.start.x)*p.normal.x + (pivot.y-p.start.y)*p.normal.y - pad
        if (startDist < -1.2) continue
        const tHit = startDist <= 0 ? 0 : -startDist/dn
        if (tHit >= bestT) continue
        const hx = pivot.x + dx*tHit - p.start.x
        const hy = pivot.y + dy*tHit - p.start.y
        const u = hx*p.tangent.x + hy*p.tangent.y
        if (u >= -.45 && u <= p.span+.45) bestT = tHit
      }
    }
    const point = new Vector2(pivot.x + dx*bestT, pivot.y + dy*bestT)
    // Secondary push-in pass against the nearest wall panels to guard tight bends.
    for (let pass=0;pass<2;pass++) {
      for (const wall of this.walls) {
        const count = wall.length
        if (!count) continue
        const index = Math.floor(station/length*count)
        let nearest = Infinity
        let panel:Panel | undefined
        for (let j=-10;j<=10;j++) {
          const p = wall[(index+j+count)%count]
          const rx = point.x-p.start.x, ry = point.y-p.start.y
          const t = MathUtils.clamp(rx*p.tangent.x+ry*p.tangent.y,0,p.span)
          const d = (rx-t*p.tangent.x)**2+(ry-t*p.tangent.y)**2
          if (d<nearest) { nearest=d; panel=p }
        }
        if (!panel) continue
        const signed = (point.x-panel.start.x)*panel.normal.x + (point.y-panel.start.y)*panel.normal.y
        if (signed < pad) point.addScaledVector(panel.normal,pad-signed)
      }
    }
    return {point,t:bestT}
  }

  roomAt(station:number,origin:Vector2,dir:Vector2,maxDist:number,clearance=.5) {
    const desired = origin.clone().addScaledVector(dir,maxDist)
    return this.clipCamera(station,origin,desired,clearance).t * maxDist
  }
}

export class Driver {
  station:number
  offset:number
  position:Vector2
  yaw:number
  velocity = new Vector2()
  spin = 0
  damage = 0
  impact?:Contact
  readonly contacts:Contact[] = []
  private aeroLoss = 0
  private powerLoss = 0
  private suspensionLoss = 0
  private pull = 0
  steering = 0
  straightMode = false
  rearAeroOpen = false
  get retired() { return this.damage>=.5 }
  get stopped() { return this.retired && this.speed===0 && this.spin===0 }
  get wheelAngle() { return this.steering*.46/(1+(this.speed/36)**2) }
  private progress:number
  private started = false
  private reverseHold = 0
  private scrapeCooldown = 0
  private barriers:Barriers

  constructor(station:number, offset:number, barriers:Barriers) {
    this.station = this.progress = station
    this.offset = offset
    this.position = xz(at(station,offset))
    this.yaw = -heading(station)
    this.barriers = barriers
  }

  get speed() { return this.velocity.length() }
  get rollingSpeed() { return this.velocity.x*Math.sin(this.yaw)-this.velocity.y*Math.cos(this.yaw) }

  step(input:DriveInput, dt:number, wet:number) {
    this.impact = undefined
    this.contacts.length = 0
    if (this.stopped) return
    if (dt) this.steering = MathUtils.clamp(input.steer+this.pull,-1,1)
    if (!input.brake) this.reverseHold = 0
    if (!dt || (!this.started && !input.gas && !input.brake)) return
    // Limit travel per collision check even on a slow frame.
    const steps = Math.ceil(dt*180)
    for (let i=0;i<steps;i++) this.integrate(input,dt/steps,1-.28*wet)
    if (this.retired && this.speed<.08 && Math.abs(this.spin)<.06) {
      this.velocity.setScalar(0)
      this.spin = 0
    }
  }

  private integrate({steer,gas,brake,mouseSteering}:DriveInput,dt:number,grip:number) {
    const forward = new Vector2(Math.sin(this.yaw),-Math.cos(this.yaw))
    const lateral = new Vector2(-forward.y,forward.x)
    const longitudinal = this.velocity.dot(forward)
    const speed = this.speed
    // Instant steering response (no input lag); high speeds naturally limit max sharpness.
    this.steering = MathUtils.clamp((this.retired ? 0 : steer)+this.pull,-1,1)
    // Brake to rest first. A short hold avoids shifting during a quick stop.
    this.reverseHold = brake && !gas && (speed<.1 || this.reverseHold>=.35) ? this.reverseHold+dt : 0
    const reverse = this.reverseHold>=.35
    // Damaged suspension limits traction. Aero losses matter most at speed.
    const load = Math.min(1,(speed/65)**2)
    const traction = grip*(1-.42*this.suspensionLoss)*(1-this.aeroLoss*load)
    // Calibrated dry straight-line acceleration (2026 modern trim):
    //   0–100 km/h ≈ 2.63 s | 0–200 km/h ≈ 4.64–4.69 s | 0–300 km/h ≈ 8.21–8.74 s
    // Low-speed launch is traction-limited; downforce raises traction with speed
    // until engine power (P/v) and aero drag take over.
    const launchCap = Math.min(16.2,10.2+.005*speed*speed)
    const powerThrust = 930/Math.max(speed,10)
    const forwardThrust = Math.min(launchCap*traction,powerThrust)
    const thrust = this.retired ? 0 : reverse ? -8*brake*Math.max(0,1+longitudinal/13)*traction
      : brake ? 0 : forwardThrust*gas
    const braking = reverse ? 0 : longitudinal<0 && gas ? gas : brake
    // Combined tyre grip: mild mouse boost (1.08×) tuned slightly faster while preventing
    // flat-out 300+ km/h through T5–T8 and T11.
    const limit = (17.5+Math.min(36,speed*speed*.0075))*traction*(mouseSteering ? 1.08 : 1)
    const latDemand = speed*speed*Math.abs(Math.tan(this.wheelAngle))/3.4
    const latUsed = Math.min(limit*.94,latDemand)
    const latG = latUsed/9.81
    const remainingLongGrip = Math.sqrt(Math.max(0,limit*limit-latUsed*latUsed))*Math.cos(this.wheelAngle)
    const dragMult = !this.straightMode ? 1 : this.rearAeroOpen ? .86 : .94
    const drag = .00105*dragMult*(1+.45*this.damage)*speed**2 + .14*latG*(speed/80)
    // Lift-off engine braking / MGU-K harvest plus cornering scrub so lifting off
    // in a 260–300 km/h bend yields ~1.0–1.5 G without penalizing full throttle.
    const liftOff = !reverse && !this.retired ? 1-gas : 0
    const engineBrake = liftOff*(1.0+.00025*dragMult*speed*speed+.68*latG)
    // Calibrated so dry straight-line braking from 350 to 0 km/h takes ~4.0 ± 0.2 s.
    const maxBrake = (14.8+.0021*speed*speed)*braking*traction
    const appliedBrake = Math.min(maxBrake,remainingLongGrip)
    const resistance = .55+3*this.suspensionLoss+drag+engineBrake
      + (this.retired ? 6 : 0) + appliedBrake
    if (speed) this.velocity.multiplyScalar(Math.max(0,1-resistance*dt/speed))
    const driveAccel = reverse ? Math.abs(thrust) : Math.min(Math.abs(thrust),remainingLongGrip)
    this.velocity.addScaledVector(forward,Math.sign(thrust)*driveAccel*(1-this.powerLoss)*dt)
    if (!this.started && !this.speed) return
    this.started = true

    // Tyre grip opposes sideways slip. Steering changes world yaw only.
    const slip = this.velocity.dot(lateral)
    this.velocity.addScaledVector(lateral,-MathUtils.clamp(slip,-limit*dt,limit*dt))
    const rate = Math.min(Math.abs(longitudinal)*(mouseSteering ? .132 : .105),mouseSteering ? 2.15 : 1.8,limit/Math.max(speed,1))
    this.yaw += (this.spin + this.steering*rate*Math.sign(longitudinal))*dt
    this.spin *= Math.exp(-2.2*grip*dt)
    this.position.addScaledVector(this.velocity,dt)

    forward.set(Math.sin(this.yaw),-Math.cos(this.yaw))
    lateral.set(-forward.y,forward.x)
    this.scrapeCooldown = Math.max(0,this.scrapeCooldown-dt)
    let scraped = false
    for (let i=0;i<4;i++) {
      const hit = this.barriers.contact(this.station,this.position,forward,lateral)
      if (!hit) break
      const {arm,normal,tangent,depth,position} = hit
      this.position.addScaledVector(normal,depth+.0001)
      // Rigid-body impulse at the wing or tyre. Inertia is per unit mass.
      const inertia = 2.6
      const lever = arm.cross(normal)
      const closing = -this.velocity.dot(normal)-this.spin*lever
      const along = arm.dot(forward)
      const side = arm.dot(lateral)
      const wheelFirst = Math.abs(along)<2.2
      const isLateral = Math.abs(normal.dot(lateral))>.72
      let impulse = 0
      if (closing>0) {
        const restitution = .08+.24*Math.exp(-closing/12)
        impulse = (1+restitution)*closing/(1+lever**2/inertia)
        this.velocity.addScaledVector(normal,impulse)
        this.spin += impulse*lever/inertia
        const dragArm = arm.cross(tangent)
        const sliding = this.velocity.dot(tangent)+this.spin*dragArm
        const friction = MathUtils.clamp(-sliding/(1+dragArm**2/inertia),-.52*impulse,.52*impulse)
        this.velocity.addScaledVector(tangent,friction)
        this.spin = MathUtils.clamp(this.spin+friction*dragArm/inertia,-7,7)
      }
      // Sustained wall-riding friction & tyre/wheel scrape damage (even at shallow angles).
      const tanSpeed = this.velocity.dot(tangent)
      const absTan = Math.abs(tanSpeed)
      if (!scraped && absTan>1.5) {
        scraped = true
        const dragRate = 7.0 + .34*absTan + Math.max(0,closing)*1.8
        const dv = Math.min(absTan,dragRate*dt)
        this.velocity.addScaledVector(tangent,-Math.sign(tanSpeed)*dv)
        this.spin *= Math.exp(-3.2*dt)
        if (absTan>12) {
          const intensity = Math.min(1.6,absTan/55)
          const scrapeDmg = (.12+.34*intensity*intensity)*dt
          if (wheelFirst) {
            this.suspensionLoss = Math.min(1,this.suspensionLoss+scrapeDmg*.95)
            this.pull = MathUtils.clamp(this.pull+side*scrapeDmg*.45,-.7,.7)
          }
          this.powerLoss = Math.min(.8,this.powerLoss+scrapeDmg*.35)
          this.damage = Math.min(1,Math.max(this.damage+scrapeDmg,
            .45*this.suspensionLoss+.3*this.powerLoss+.55*this.aeroLoss))
          if (this.scrapeCooldown<=0) {
            this.scrapeCooldown = .12
            const maxScrape = this.damage<.45 ? 9 : 13
            const scrapeSeverity = Math.max(closing,Math.min(maxScrape,3.2+absTan*.12))
            const contact:Contact = {position,severity:scrapeSeverity,normal,along,wheelFirst,
              side,slide:normal.cross(this.velocity),lateral:isLateral}
            if (scrapeSeverity>(this.impact?.severity ?? 0)) this.impact = contact
            this.contacts.push(contact)
          }
        }
      }
      if (closing>1) {
        const contact = {position,severity:closing,normal,along,wheelFirst,
          side,slide:normal.cross(this.velocity),lateral:isLateral}
        if (closing>(this.impact?.severity ?? 0)) this.impact = contact
        if (closing>2) this.contacts.push(contact)
        if (closing>4 || (wheelFirst && closing>2.2 && absTan>25)) this.recordDamage(contact)
      }
    }

    // Project back to the local track for camera and timing, without steering the car.
    let s = this.progress
    for (let i=0;i<3;i++) {
      const delta = this.position.clone().sub(xz(point(s)))
      const across = xz(right(s))
      const curvature = xz(right(s-.5)).cross(xz(right(s+.5)))
      s += delta.cross(across)/Math.max(.25,1-curvature*delta.dot(across))
    }
    this.station = MathUtils.euclideanModulo(s,length)
    this.offset = this.position.clone().sub(xz(point(s))).dot(xz(right(s)))
    this.progress = s
  }

  private recordDamage({severity,along,lateral,side,wheelFirst}:Contact) {
    const energy = ((severity-4)/23)**2
    const rear = along<0
    // A scraped wing can be repaired. A bent upright or broken body panel ends the run.
    const wheelHit = wheelFirst || severity>=15
    const chassisHit = severity>=(lateral ? 13 : 15)
    if (wheelHit) {
      const loss = Math.min(1,.08+energy*(lateral ? 1.6 : .65))
      this.suspensionLoss = Math.min(1,this.suspensionLoss+loss)
      this.pull = MathUtils.clamp(this.pull+side*loss*(along>0 ? .85 : .55),-.7,.7)
    }
    this.powerLoss = Math.min(.8,this.powerLoss+energy*(rear ? .85 : lateral ? .5 : .12))
    if (severity>=8) {
      const loss = lateral ? .1 : rear ? .32 : .23
      this.aeroLoss = Math.max(this.aeroLoss,loss)
    }
    this.damage = Math.min(1,Math.max(wheelHit || chassisHit ? .5 : 0,this.damage+energy,
      .45*this.suspensionLoss+.3*this.powerLoss+.55*this.aeroLoss))
  }
}
