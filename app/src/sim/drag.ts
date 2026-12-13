import { Camera, Mesh, Plane, Raycaster, Vector2, Vector3 } from 'three'
import type { PBDSolver } from './pbd'

export class Dragger {
  radius = 4

  private camera: Camera
  private dom: HTMLElement
  private controls: { enabled: boolean }
  private mesh: Mesh | null = null
  private solver: PBDSolver | null = null
  private raycaster = new Raycaster()
  private pointer = new Vector2()
  private plane = new Plane()
  private start = new Vector3()
  private hit = new Vector3()
  private dragging = false

  constructor(camera: Camera, dom: HTMLElement, controls: { enabled: boolean }) {
    this.camera = camera
    this.dom = dom
    this.controls = controls
    // capture phase, so this runs before OrbitControls and can switch it off for the drag
    dom.addEventListener('pointerdown', (e) => this.down(e), { capture: true })
    dom.addEventListener('pointermove', (e) => this.move(e))
    dom.addEventListener('pointerup', (e) => this.up(e))
  }

  attach(mesh: Mesh, solver: PBDSolver) {
    this.mesh = mesh
    this.solver = solver
  }

  private cast(e: PointerEvent) {
    const r = this.dom.getBoundingClientRect()
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    this.raycaster.setFromCamera(this.pointer, this.camera)
  }

  private down(e: PointerEvent) {
    if (e.button !== 0 || !this.mesh || !this.solver) return
    this.cast(e)
    // the tissue may have moved since the bounds tree was built; a refit is ~12 ms on the whole brain
    this.mesh.geometry.boundsTree?.refit()
    const hit = this.raycaster.intersectObject(this.mesh)[0]
    if (!hit) return

    const p = this.solver.pos
    const near: number[] = []
    for (let i = 0; i < this.solver.count; i++) {
      const d = Math.hypot(p[3 * i] - hit.point.x, p[3 * i + 1] - hit.point.y, p[3 * i + 2] - hit.point.z)
      if (d <= this.radius) near.push(i)
    }
    if (near.length === 0 && hit.face) near.push(hit.face.a)
    this.solver.grab(near)

    this.start.copy(hit.point)
    const normal = this.camera.getWorldDirection(new Vector3()).negate()
    this.plane.setFromNormalAndCoplanarPoint(normal, hit.point)
    this.dragging = true
    this.controls.enabled = false
    this.dom.setPointerCapture(e.pointerId)
  }

  private move(e: PointerEvent) {
    if (!this.dragging || !this.solver) return
    this.cast(e)
    if (!this.raycaster.ray.intersectPlane(this.plane, this.hit)) return
    this.solver.moveGrabbed(this.hit.x - this.start.x, this.hit.y - this.start.y, this.hit.z - this.start.z)
  }

  private up(e: PointerEvent) {
    if (!this.dragging) return
    this.dragging = false
    this.solver?.release()
    this.controls.enabled = true
    this.dom.releasePointerCapture(e.pointerId)
  }
}
