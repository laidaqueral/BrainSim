import type { BufferAttribute, BufferGeometry } from 'three'

// computeVertexNormals takes about 15 ms on the whole brain, longer than the solver, so
// only the normals of the particles that moved are recomputed
export function createNormalUpdater(geometry: BufferGeometry) {
  const index = geometry.index!.array
  const n = geometry.attributes.position.count
  const start = new Uint32Array(n + 1)
  for (let k = 0; k < index.length; k++) start[index[k] + 1]++
  for (let i = 0; i < n; i++) start[i + 1] += start[i]
  const faces = new Uint32Array(index.length)
  const next = start.slice(0, n)
  for (let k = 0; k < index.length; k++) faces[next[index[k]]++] = Math.floor(k / 3)

  return function update(vertices: ArrayLike<number>) {
    const p = geometry.attributes.position.array
    const normal = geometry.attributes.normal as BufferAttribute
    const out = normal.array as Float32Array
    for (let v = 0; v < vertices.length; v++) {
      const i = vertices[v]
      let nx = 0
      let ny = 0
      let nz = 0
      for (let k = start[i]; k < start[i + 1]; k++) {
        const f = 3 * faces[k]
        const a = 3 * index[f]
        const b = 3 * index[f + 1]
        const c = 3 * index[f + 2]
        const ux = p[b] - p[a]
        const uy = p[b + 1] - p[a + 1]
        const uz = p[b + 2] - p[a + 2]
        const wx = p[c] - p[a]
        const wy = p[c + 1] - p[a + 1]
        const wz = p[c + 2] - p[a + 2]
        nx += uy * wz - uz * wy
        ny += uz * wx - ux * wz
        nz += ux * wy - uy * wx
      }
      const len = Math.hypot(nx, ny, nz) || 1
      out[3 * i] = nx / len
      out[3 * i + 1] = ny / len
      out[3 * i + 2] = nz / len
    }
    normal.needsUpdate = true
  }
}
