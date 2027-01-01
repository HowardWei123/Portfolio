export type Source = 'WASD' | 'Arrows' | 'Touch' | 'Tilt' | 'Mouse'

export function devices():Source[] {
  const touch = navigator.maxTouchPoints>0 || matchMedia('(any-pointer: coarse)').matches
  const fine = matchMedia('(any-pointer: fine)').matches
  const options:Source[] = []
  if (touch) {
    options.push('Touch')
    if (window.isSecureContext && 'DeviceOrientationEvent' in window) options.push('Tilt')
  }
  if (fine || !touch) options.push('WASD','Arrows')
  if (fine) options.push('Mouse')
  return options
}

export type Control = 'left' | 'right' | 'gas' | 'brake'
export type DriveInput = { steer:number, gas:number, brake:number, reset?:boolean, mouseSteering?:boolean }

const bindings:Record<string,[Source,Control]> = {
  a:['WASD','left'], d:['WASD','right'], w:['WASD','gas'], s:['WASD','brake'],
  arrowleft:['Arrows','left'], arrowright:['Arrows','right'],
  arrowup:['Arrows','gas'], arrowdown:['Arrows','brake'],
}
export class DriveControls {
  source:Source = 'WASD'
  sensitivity = 1
  deadzone = 2
  private mouse = 0
  private tilt = 0
  private neutral?:number
  private orientation?:number
  private forceLandscape = false
  private resetting = false
  held = new Map<string,Control>()

  setForceLandscape(force:boolean) {
    if (this.forceLandscape===force) return
    this.forceLandscape = force
    this.neutral = undefined
    this.orientation = undefined
  }

  configure(source:Source) {
    if (this.source===source) return
    this.source = source
    this.clear()
  }

  tune(sensitivity:number,deadzone:number) {
    this.sensitivity = sensitivity
    this.deadzone = deadzone
  }

  clear() {
    this.releaseMouse()
    this.tilt = 0
    this.neutral = undefined
    this.held.clear()
  }

  reset() {
    this.clear()
    this.resetting = true
  }

  moveMouse(x:number,width:number,buttons:number) {
    if (this.source!=='Mouse') return
    const offset = x-width/2
    const displacement = Math.min(1,Math.max(0,Math.abs(offset)-this.deadzone)/Math.max(1,width/2-this.deadzone))
    this.mouse = Math.sign(offset)*Math.min(1,this.sensitivity*Math.pow(displacement,.58))
    if (buttons&1) this.held.set('mouseLeft','gas')
    else this.held.delete('mouseLeft')
    if (buttons&2) this.held.set('mouseRight','brake')
    else this.held.delete('mouseRight')
  }

  releaseMouse() {
    this.mouse = 0
    this.held.delete('mouseLeft')
    this.held.delete('mouseRight')
  }

  listen() {
    const orient = ({beta,gamma}:DeviceOrientationEvent)=>{
      if (beta===null || gamma===null) return
      const rawAngle = screen.orientation?.angle ?? window.orientation ?? 0
      const angle = this.forceLandscape && (rawAngle===0 || rawAngle===180) ? 90 : rawAngle
      const roll = angle===90 ? beta : angle===270 || angle===-90 ? -beta : angle===180 ? -gamma : gamma
      if (angle!==this.orientation || this.neutral===undefined) {
        this.neutral = roll
        this.orientation = angle
      }
      const delta = roll-this.neutral
      this.tilt = Math.sign(delta)*Math.min(1,Math.max(0,Math.abs(delta)-2)/23)
    }
    if (this.source==='Tilt') window.addEventListener('deviceorientation',orient)
    const down = (event:KeyboardEvent) => {
      const key = event.key.toLowerCase()
      const binding = bindings[key]
      if (!binding || event.ctrlKey || event.metaKey || event.altKey ||
          (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]'))) return
      const [source,control] = binding
      if (source!==this.source) return
      event.preventDefault()
      if (!event.repeat) this.held.set(key,control)
    }
    const up = (event:KeyboardEvent) => this.held.delete(event.key.toLowerCase())
    const clear = () => this.clear()
    window.addEventListener('keydown',down)
    window.addEventListener('keyup',up)
    window.addEventListener('blur',clear)
    document.addEventListener('visibilitychange',clear)
    return () => {
      window.removeEventListener('deviceorientation',orient)
      window.removeEventListener('keydown',down)
      window.removeEventListener('keyup',up)
      window.removeEventListener('blur',clear)
      document.removeEventListener('visibilitychange',clear)
      clear()
    }
  }

  read():DriveInput {
    if (this.resetting) {
      this.resetting = false
      return {steer:0,gas:0,brake:0,reset:true}
    }
    const pressed = new Set(this.held.values())
    const mouseSteering = this.source==='Mouse'
    const steer = mouseSteering ? this.mouse : this.source==='Tilt' ? this.tilt :
      Number(pressed.has('right'))-Number(pressed.has('left'))
    return {steer,gas:Number(pressed.has('gas')),brake:Number(pressed.has('brake')),mouseSteering}
  }
}
