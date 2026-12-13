// XPBD (Macklin et al. 2016) with substepping (Macklin et al. 2019): one constraint
// iteration per substep, so the Lagrange multipliers start at zero every substep and
// do not have to be stored.

export class PBDSolver {
  readonly count: number
  readonly pos: Float32Array
  readonly rest: Float32Array
  readonly edges: Uint32Array
  readonly bends: Uint32Array
  readonly pinned: Uint8Array
  readonly regionRadius: number

  substeps = 10
  gravity = [0, 0, 0]
  damping = 4
  edgeCompliance = 1e-4
  bendCompliance = 0
  tetherCompliance = 1e-3
  sleepDistance = 0.01

  private prev: Float32Array
  private vel: Float32Array
  private invMass: Float32Array
  private restLengths: Float32Array
  private bendLengths: Float32Array
  private grabbed: number[] = []
  private grabStart = new Float32Array(0)
  private grabWeight = new Float32Array(0)
  private awake: Uint8Array
  private particles = new Uint32Array(0)
  private activeEdges = new Uint32Array(0)
  private activeBends = new Uint32Array(0)
  private moved: ArrayLike<number> = []

  constructor(positions: ArrayLike<number>, faces: ArrayLike<number>, pinned: Iterable<number> = [], regionRadius = 0) {
    this.count = positions.length / 3
    this.pos = Float32Array.from(positions)
    this.rest = Float32Array.from(positions)
    this.prev = Float32Array.from(positions)
    this.vel = new Float32Array(positions.length)
    this.invMass = new Float32Array(this.count)
    this.pinned = new Uint8Array(this.count)
    for (const i of pinned) this.pinned[i] = 1
    this.awake = new Uint8Array(this.count)
    this.regionRadius = regionRadius
    const [edges, bends] = edgesAndBends(faces, this.count)
    this.edges = edges
    this.bends = bends
    this.restLengths = lengths(this.pos, this.edges)
    this.bendLengths = lengths(this.pos, this.bends)
    if (regionRadius === 0) this.wake(this.pinned.keys())
  }

  get active(): ArrayLike<number> {
    return this.particles
  }

  // the particles that moved since the last call, so the renderer only has to update those
  takeMoved() {
    const moved = this.moved
    this.moved = []
    return moved
  }

  step(dt: number) {
    if (this.particles.length === 0) return
    const h = dt / this.substeps
    const [gx, gy, gz] = this.gravity
    const keep = Math.max(0, 1 - this.damping * h)
    const { pos, prev, vel, invMass, particles } = this

    for (let s = 0; s < this.substeps; s++) {
      for (const i of particles) {
        if (invMass[i] === 0) continue
        const k = 3 * i
        vel[k] = (vel[k] + gx * h) * keep
        vel[k + 1] = (vel[k + 1] + gy * h) * keep
        vel[k + 2] = (vel[k + 2] + gz * h) * keep
        prev[k] = pos[k]
        prev[k + 1] = pos[k + 1]
        prev[k + 2] = pos[k + 2]
        pos[k] += vel[k] * h
        pos[k + 1] += vel[k + 1] * h
        pos[k + 2] += vel[k + 2] * h
      }

      this.solveDistances(this.edges, this.restLengths, this.activeEdges, this.edgeCompliance / (h * h))
      if (this.bendCompliance > 0) this.solveDistances(this.bends, this.bendLengths, this.activeBends, this.bendCompliance / (h * h))
      if (this.tetherCompliance > 0) this.solveTethers(h)

      for (const i of particles) {
        const k = 3 * i
        if (invMass[i] === 0) {
          vel[k] = vel[k + 1] = vel[k + 2] = 0
          continue
        }
        vel[k] = (pos[k] - prev[k]) / h
        vel[k + 1] = (pos[k + 1] - prev[k + 1]) / h
        vel[k + 2] = (pos[k + 2] - prev[k + 2]) / h
      }
    }
    this.moved = particles
    if (this.regionRadius > 0 && this.grabbed.length === 0) this.sleepIfSettled(dt)
  }

  private solveDistances(pairs: Uint32Array, restLengths: Float32Array, active: Uint32Array, alpha: number) {
    const { pos, invMass } = this
    for (const e of active) {
      const i = pairs[2 * e]
      const j = pairs[2 * e + 1]
      const w = invMass[i] + invMass[j]
      if (w === 0) continue
      const dx = pos[3 * i] - pos[3 * j]
      const dy = pos[3 * i + 1] - pos[3 * j + 1]
      const dz = pos[3 * i + 2] - pos[3 * j + 2]
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz)
      if (len < 1e-9) continue
      const s = -(len - restLengths[e]) / (w + alpha) / len
      pos[3 * i] += invMass[i] * s * dx
      pos[3 * i + 1] += invMass[i] * s * dy
      pos[3 * i + 2] += invMass[i] * s * dz
      pos[3 * j] -= invMass[j] * s * dx
      pos[3 * j + 1] -= invMass[j] * s * dy
      pos[3 * j + 2] -= invMass[j] * s * dz
    }
  }

  // soft zero-length spring from every particle to its rest position: stands in for the
  // tissue under the surface, and is what makes the cortex spring back after release
  private solveTethers(h: number) {
    const { pos, rest, invMass } = this
    const alpha = this.tetherCompliance / (h * h)
    for (const i of this.particles) {
      const w = invMass[i]
      if (w === 0) continue
      const f = w / (w + alpha)
      const k = 3 * i
      pos[k] -= f * (pos[k] - rest[k])
      pos[k + 1] -= f * (pos[k + 1] - rest[k + 1])
      pos[k + 2] -= f * (pos[k + 2] - rest[k + 2])
    }
  }

  // weights below 1 make a grabbed particle follow only part of the mouse movement
  grab(indices: number[], weights?: number[]) {
    this.release()
    if (this.regionRadius > 0 && indices.length > 0) this.wakeAround(indices)
    const keep = indices.map((_, n) => n).filter((n) => !this.pinned[indices[n]])
    this.grabbed = keep.map((n) => indices[n])
    this.grabWeight = Float32Array.from(keep, (n) => weights?.[n] ?? 1)
    this.grabStart = new Float32Array(this.grabbed.length * 3)
    this.grabbed.forEach((i, n) => {
      this.invMass[i] = 0
      this.grabStart.set(this.pos.subarray(3 * i, 3 * i + 3), 3 * n)
    })
  }

  moveGrabbed(dx: number, dy: number, dz: number) {
    this.grabbed.forEach((i, n) => {
      const w = this.grabWeight[n]
      this.pos[3 * i] = this.grabStart[3 * n] + w * dx
      this.pos[3 * i + 1] = this.grabStart[3 * n + 1] + w * dy
      this.pos[3 * i + 2] = this.grabStart[3 * n + 2] + w * dz
    })
  }

  release() {
    for (const i of this.grabbed) this.invMass[i] = 1
    this.grabbed = []
  }

  reset() {
    this.release()
    this.pos.set(this.rest)
    this.prev.set(this.rest)
    this.vel.fill(0)
    if (this.regionRadius > 0) this.sleep()
    else this.moved = this.particles
  }

  maxStretch() {
    let worst = 1
    for (const e of this.activeEdges) {
      const r = dist(this.pos, this.edges[2 * e], this.edges[2 * e + 1]) / this.restLengths[e]
      if (r > worst) worst = r
    }
    return worst
  }

  private wakeAround(indices: number[]) {
    const { rest } = this
    let cx = 0
    let cy = 0
    let cz = 0
    for (const i of indices) {
      cx += rest[3 * i]
      cy += rest[3 * i + 1]
      cz += rest[3 * i + 2]
    }
    cx /= indices.length
    cy /= indices.length
    cz /= indices.length
    const r2 = this.regionRadius * this.regionRadius
    const near: number[] = []
    for (let i = 0; i < this.count; i++) {
      if (this.awake[i]) continue
      const dx = rest[3 * i] - cx
      const dy = rest[3 * i + 1] - cy
      const dz = rest[3 * i + 2] - cz
      if (dx * dx + dy * dy + dz * dz <= r2) near.push(i)
    }
    this.wake(near)
  }

  // a sleeping particle has zero inverse mass, so an edge from an awake particle to a
  // sleeping one holds the awake region in place like a pinned border
  private wake(indices: Iterable<number>) {
    for (const i of indices) {
      this.awake[i] = 1
      this.invMass[i] = this.pinned[i] ? 0 : 1
    }
    const { awake } = this
    const particles: number[] = []
    for (let i = 0; i < this.count; i++) if (awake[i]) particles.push(i)
    this.particles = Uint32Array.from(particles)
    this.activeEdges = touching(this.edges, awake)
    this.activeBends = touching(this.bends, awake)
  }

  private sleepIfSettled(dt: number) {
    const { pos, rest, vel } = this
    const maxSpeed = this.sleepDistance / dt
    for (const i of this.particles) {
      for (let k = 3 * i; k < 3 * i + 3; k++) {
        if (Math.abs(pos[k] - rest[k]) > this.sleepDistance || Math.abs(vel[k]) > maxSpeed) return
      }
    }
    this.sleep()
  }

  private sleep() {
    this.moved = this.particles
    for (const i of this.particles) {
      this.pos.set(this.rest.subarray(3 * i, 3 * i + 3), 3 * i)
      this.prev.set(this.rest.subarray(3 * i, 3 * i + 3), 3 * i)
      this.vel.fill(0, 3 * i, 3 * i + 3)
      this.awake[i] = 0
      this.invMass[i] = 0
    }
    this.particles = new Uint32Array(0)
    this.activeEdges = new Uint32Array(0)
    this.activeBends = new Uint32Array(0)
  }
}

function touching(pairs: Uint32Array, awake: Uint8Array) {
  const out: number[] = []
  for (let e = 0; e < pairs.length / 2; e++) if (awake[pairs[2 * e]] || awake[pairs[2 * e + 1]]) out.push(e)
  return Uint32Array.from(out)
}

// bending as a distance constraint between the two vertices opposite a shared edge, much
// cheaper than a dihedral angle constraint
function edgesAndBends(faces: ArrayLike<number>, n: number) {
  const opposite = new Map<number, number>()
  const edges: number[] = []
  const bends: number[] = []
  for (let f = 0; f < faces.length; f += 3) {
    for (let k = 0; k < 3; k++) {
      const a = faces[f + k]
      const b = faces[f + ((k + 1) % 3)]
      const c = faces[f + ((k + 2) % 3)]
      const key = a < b ? a * n + b : b * n + a
      const other = opposite.get(key)
      if (other === undefined) {
        opposite.set(key, c)
        edges.push(a, b)
      } else {
        bends.push(c, other)
      }
    }
  }
  return [Uint32Array.from(edges), Uint32Array.from(bends)]
}

function lengths(p: Float32Array, pairs: Uint32Array) {
  const out = new Float32Array(pairs.length / 2)
  for (let e = 0; e < out.length; e++) out[e] = dist(p, pairs[2 * e], pairs[2 * e + 1])
  return out
}

function dist(p: Float32Array, i: number, j: number) {
  return Math.hypot(p[3 * i] - p[3 * j], p[3 * i + 1] - p[3 * j + 1], p[3 * i + 2] - p[3 * j + 2])
}
