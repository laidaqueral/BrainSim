import * as THREE from 'three'
import { MeshBVH } from 'three-mesh-bvh'

export function createDistanceColours(tissue: THREE.Mesh, tumour: THREE.Object3D) {
    const tumourBvhs: MeshBVH[] = [];
    tumour.traverse((o) => { if (o instanceof THREE.Mesh) tumourBvhs.push(new MeshBVH(o.geometry)) })

    const positions = tissue.geometry.attributes.position;
    const colours = new THREE.BufferAttribute(new Float32Array(positions.count * 3), 3);
    tissue.geometry.setAttribute('color', colours);
    
    const material = tissue.material as THREE.MeshStandardMaterial;
    material.vertexColors = true;
    material.color.set(0xffffff);
    material.needsUpdate = true;

    const queryPoint = new THREE.Vector3();
    const closestPoint = new THREE.Vector3();


    // everything from 16 mm on is the same green, so the search can stop there
    return function update(vertices?: ArrayLike<number>) {
        const count = vertices ? vertices.length : positions.count
        for (let v = 0; v < count; v++) {
          const i = vertices ? vertices[v] : v
          queryPoint.fromBufferAttribute(positions, i)
          let distance = Infinity
          for (const bvh of tumourBvhs) {
            const hit = bvh.closestPointToPoint(queryPoint, { point: closestPoint, distance: Infinity, faceIndex: -1 }, 0, 16)
            if (hit && hit.distance < distance) distance = hit.distance
          }
          // Red below 6 mm, yellow at 10 mm, and green from 16 mm onward.
          const t = distance <= 10 ? THREE.MathUtils.smoothstep(distance, 6, 10) : THREE.MathUtils.smoothstep(distance, 10, 16)
          const r = distance <= 10 ? 0.9 : 0.9 * (1 - t)
          const g = distance <= 10 ? 0.9 * t : 0.9
          colours.setXYZ(i, r, g, 0.04)
        }
        colours.needsUpdate = true;
    }
}