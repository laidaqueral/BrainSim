import { Camera, Material, Mesh, Plane, Raycaster, Vector2, Vector3 } from 'three'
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
  private neighbourStart = new Uint32Array(0)
  private neighbours = new Uint32Array(0)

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
    const { edges, count } = solver
    const start = new Uint32Array(count + 1)
    for (const v of edges) start[v + 1]++
    for (let i = 0; i < count; i++) start[i + 1] += start[i]
    const neighbours = new Uint32Array(edges.length)
    const next = start.slice(0, count)
    for (let e = 0; e < edges.length; e += 2) {
      neighbours[next[edges[e]]++] = edges[e + 1]
      neighbours[next[edges[e + 1]]++] = edges[e]
    }
    this.neighbourStart = start
    this.neighbours = neighbours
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
    const planes = (this.mesh.material as Material).clippingPlanes ?? []
    const hit = this.raycaster.intersectObject(this.mesh).find((h) => planes.every((pl) => pl.distanceToPoint(h.point) >= 0))
    if (!hit || !hit.face) return

    // full pull at the click, fading out towards the grab radius: a smooth bump instead of a
    // plateau with a sharp edge
    const near = this.surfaceDistances(hit.point, [hit.face.a, hit.face.b, hit.face.c])
    const weight = (d: number) => (this.radius > 0 ? (1 - (d / this.radius) ** 2) ** 2 : 1)
    this.solver.grab([...near.keys()], [...near.values()].map(weight))

    this.start.copy(hit.point)
    const normal = this.camera.getWorldDirection(new Vector3()).negate()
    this.plane.setFromNormalAndCoplanarPoint(normal, hit.point)
    this.dragging = true
    this.controls.enabled = false
    this.dom.setPointerCapture(e.pointerId)
  }

  // distance along the surface (shortest path over the mesh edges) instead of straight-line
  // distance, so a grab next to a sulcus does not also take the opposite wall
  private surfaceDistances(centre: Vector3, seeds: number[]) {
    const p = this.solver!.pos
    const between = (i: number, j: number) =>
      Math.hypot(p[3 * i] - p[3 * j], p[3 * i + 1] - p[3 * j + 1], p[3 * i + 2] - p[3 * j + 2])
    const dist = new Map<number, number>()
    for (const i of seeds) {
      dist.set(i, Math.hypot(p[3 * i] - centre.x, p[3 * i + 1] - centre.y, p[3 * i + 2] - centre.z))
    }
    const closest = seeds.reduce((a, b) => (dist.get(a)! <= dist.get(b)! ? a : b))
    const open = seeds.filter((i) => dist.get(i)! <= this.radius)
    const done = new Set<number>()
    while (open.length > 0) {
      let k = 0
      for (let n = 1; n < open.length; n++) if (dist.get(open[n])! < dist.get(open[k])!) k = n
      const i = open[k]
      open[k] = open[open.length - 1]
      open.pop()
      if (done.has(i)) continue
      done.add(i)
      for (let n = this.neighbourStart[i]; n < this.neighbourStart[i + 1]; n++) {
        const j = this.neighbours[n]
        const d = dist.get(i)! + between(i, j)
        if (d > this.radius || done.has(j) || d >= (dist.get(j) ?? Infinity)) continue
        dist.set(j, d)
        open.push(j)
      }
    }
    const near = new Map<number, number>()
    for (const i of done) near.set(i, dist.get(i)!)
    if (near.size === 0) near.set(closest, 0)
    return near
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
