import * as T from 'three'
import { advance, cameraPath, elevation, positionAt, speedAt, straightWeight, wrap } from './raceRoute'

export function createDrone(camera:T.PerspectiveCamera, start:number) {
  const cruiseGap = 9.15
  let gap = cruiseGap
  let previousSpeed = speedAt(start)
  let droneSpeed = previousSpeed
  let trail = cruiseGap
  const aim = new T.Vector3()
  const heading = new T.Vector3()
  const sample = new T.Vector3()

  return function follow(station:number, dt:number, rain:number) {
    const carSpeed = speedAt(station,rain)
    // The drone responds to relative speed and distance error. It carries
    // momentum under braking, then needs time to regain speed on corner exit.
    const desired = cruiseGap + 1.3*straightWeight(station)
    const steps = Math.max(1, Math.ceil(dt*120))
    const h = dt/steps
    for (let i=0;i<steps;i++) {
      const speed = T.MathUtils.lerp(previousSpeed,carSpeed,(i+.5)/steps)
      const relativeSpeed = speed-droneSpeed
      droneSpeed += (5.8*relativeSpeed + 8.5*(gap-desired))*h
      gap += (speed-droneSpeed)*h
      const target = cruiseGap + 1.85*Math.tanh((gap-cruiseGap)/1.85)
      trail = T.MathUtils.damp(trail,target,5,h)
    }
    previousSpeed = carSpeed
    // Blend neighbouring flight positions in driven metres to soften turn-in.
    const behind = advance(station,-trail,rain)
    cameraPath.getPoint(wrap(behind),camera.position).multiplyScalar(.5)
    for (const offset of [-4,4]) {
      cameraPath.getPoint(wrap(advance(behind,offset,rain)),sample)
      camera.position.addScaledVector(sample,.25)
    }

    // Damping the viewing direction lets the car drift slightly across the frame.
    aim.copy(positionAt(advance(station,.45,rain),rain)).setY(elevation(station)+.58)
      .sub(camera.position).normalize()
    const blend = heading.lengthSq() ? 1-Math.exp(-dt/.22) : 1
    heading.lerp(aim,blend).normalize()
    camera.lookAt(aim.lerp(heading,.72).add(camera.position))
  }
}
