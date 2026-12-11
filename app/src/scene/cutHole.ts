import * as THREE from 'three'

export function cutHole(mesh: THREE.Mesh, holeMiddle: THREE.Vector3, radius: number) {
    const index = mesh.geometry.index!.array;
    const positions = mesh.geometry.attributes.position;
    const newIndex: number[] = [];
    const cornerA = new THREE.Vector3()
    const cornerB = new THREE.Vector3()
    const cornerC = new THREE.Vector3()
    for (let i = 0; i < index.length; i += 3) {
        const a = index[i];
        const b = index[i + 1];
        const c = index[i + 2];
        cornerA.fromBufferAttribute(positions, a);
        cornerB.fromBufferAttribute(positions, b);
        cornerC.fromBufferAttribute(positions, c);
        const triangleMiddle = (cornerA.add(cornerB).add(cornerC)).divideScalar(3);
        if (triangleMiddle.distanceTo(holeMiddle) > radius) {
            newIndex.push(a, b, c);
        }
    }

    mesh.geometry.setIndex(newIndex);
    mesh.geometry.computeBoundsTree();
}