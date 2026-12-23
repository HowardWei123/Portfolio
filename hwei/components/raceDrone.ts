import * as T from 'three'
import { cameraPath, racingLine, speedAt, straightWeight, wrap } from './raceRoute'

export function createDrone(camera:T.PerspectiveCamera, start:number) {
  const cruiseGap = 9.15
  let gap = cruiseGap
  let droneSpeed = speedAt(start)
  const aim = new T.Vector3()
  const heading = new T.Vector3()

  return function follow(station:number, dt:number) {
    const carSpeed = speedAt(station)
    // The drone responds to relative speed and distance error. It carries
    // momentum under braking, then needs time to regain speed on corner exit.
    const desired = cruiseGap + 1.6*straightWeight(station)
    const steps = Math.max(1, Math.ceil(dt*120))
    const h = dt/steps
    for (let i=0;i<steps;i++) {
      const relativeSpeed = carSpeed-droneSpeed
      droneSpeed += (4.7*relativeSpeed + 6.4*(gap-desired))*h
      gap += (carSpeed-droneSpeed)*h
    }

    const trail = gap < cruiseGap
      ? cruiseGap - 2.15*Math.tanh((cruiseGap-gap)/2.15)
      : gap
    camera.position.copy(cameraPath.getPoint(wrap(station-trail)))

    // Damping the viewing direction lets the car drift slightly across the frame.
    aim.copy(racingLine.getPoint(wrap(station+.45))).setY(.58)
      .sub(camera.position).normalize()
    const blend = heading.lengthSq() ? 1-Math.exp(-dt/.19) : 1
    heading.lerp(aim,blend).normalize()
    camera.lookAt(aim.copy(camera.position).add(heading))
  }
}
