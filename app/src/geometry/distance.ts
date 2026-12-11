import * as THREE from 'three'
import { MeshBVH } from 'three-mesh-bvh'

export function createDistanceColours(patch: THREE.Mesh, tumour: THREE.Object3D) {
    const tumourBvhs: MeshBVH[] = [];
    tumour.traverse((o) => { if (o instanceof THREE.Mesh) tumourBvhs.push(new MeshBVH(o.geometry)) })

    const positions = patch.geometry.attributes.position;
    const colours = new THREE.BufferAttribute(new Float32Array(positions.count * 3), 3);
    patch.geometry.setAttribute('color', colours);
    
    const material = patch.material as THREE.MeshStandardMaterial;
    material.vertexColors = true;
    material.color.set(0xffffff);
    material.needsUpdate = true;

    const queryPoint = new THREE.Vector3();
    const closestPoint = new THREE.Vector3();


    return function update() {
        for (let i = 0; i < positions.count; i++) {
          queryPoint.fromBufferAttribute(positions, i)
          let distance = Infinity
          for (const bvh of tumourBvhs) {
            const hit = bvh.closestPointToPoint(queryPoint, { point: closestPoint, distance: Infinity, faceIndex: -1 })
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