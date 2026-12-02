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

  substeps = 10
  gravity = [0, 0, 0]
  damping = 4
  edgeCompliance = 1e-4
  bendCompliance = 0
  tetherCompliance = 1e-3

  private prev: Float32Array
  private vel: Float32Array
  private invMass: Float32Array
  private restLengths: Float32Array
  private bendLengths: Float32Array
  private grabbed: number[] = []
  private grabStart = new Float32Array(0)

  constructor(positions: ArrayLike<number>, faces: ArrayLike<number>, pinned: Iterable<number> = []) {
    this.count = positions.length / 3
    this.pos = Float32Array.from(positions)
    this.rest = Float32Array.from(positions)
    this.prev = Float32Array.from(positions)
    this.vel = new Float32Array(positions.length)
    this.invMass = new Float32Array(this.count).fill(1)
    this.pinned = new Uint8Array(this.count)
    for (const i of pinned) {
      this.pinned[i] = 1
      this.invMass[i] = 0
    }
    const [edges, bends] = edgesAndBends(faces, this.count)
    this.edges = edges
    this.bends = bends
    this.restLengths = lengths(this.pos, this.edges)
    this.bendLengths = lengths(this.pos, this.bends)
  }

  step(dt: number) {
    const h = dt / this.substeps
    const [gx, gy, gz] = this.gravity
    const keep = Math.max(0, 1 - this.damping * h)
    const { pos, prev, vel, invMass } = this

    for (let s = 0; s < this.substeps; s++) {
      for (let i = 0; i < this.count; i++) {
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

      this.solveDistances(this.edges, this.restLengths, this.edgeCompliance / (h * h))
      if (this.bendCompliance > 0) this.solveDistances(this.bends, this.bendLengths, this.bendCompliance / (h * h))
      if (this.tetherCompliance > 0) this.solveTethers(h)

      for (let i = 0; i < this.count; i++) {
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
  }

  private solveDistances(pairs: Uint32Array, restLengths: Float32Array, alpha: number) {
    const { pos, invMass } = this
    for (let e = 0; e < restLengths.length; e++) {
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
    for (let i = 0; i < this.count; i++) {
      const w = invMass[i]
      if (w === 0) continue
      const f = w / (w + alpha)
      const k = 3 * i
      pos[k] -= f * (pos[k] - rest[k])
      pos[k + 1] -= f * (pos[k + 1] - rest[k + 1])
      pos[k + 2] -= f * (pos[k + 2] - rest[k + 2])
    }
  }

  grab(indices: number[]) {
    this.release()
    this.grabbed = indices.filter((i) => !this.pinned[i])
    this.grabStart = new Float32Array(this.grabbed.length * 3)
    this.grabbed.forEach((i, n) => {
      this.invMass[i] = 0
      this.grabStart.set(this.pos.subarray(3 * i, 3 * i + 3), 3 * n)
    })
  }

  moveGrabbed(dx: number, dy: number, dz: number) {
    this.grabbed.forEach((i, n) => {
      this.pos[3 * i] = this.grabStart[3 * n] + dx
      this.pos[3 * i + 1] = this.grabStart[3 * n + 1] + dy
      this.pos[3 * i + 2] = this.grabStart[3 * n + 2] + dz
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
  }

  maxStretch() {
    let worst = 0
    for (let e = 0; e < this.restLengths.length; e++) {
      const r = dist(this.pos, this.edges[2 * e], this.edges[2 * e + 1]) / this.restLengths[e]
      if (r > worst) worst = r
    }
    return worst
  }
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
