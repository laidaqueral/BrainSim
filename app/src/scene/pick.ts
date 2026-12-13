import * as THREE from 'three'

const raycaster = new THREE.Raycaster();

export function pick(event: MouseEvent, camera: THREE.Camera, objects: THREE.Object3D[]) {
    const rect = (event.target as HTMLElement).getBoundingClientRect();
    const vector = new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
    raycaster.setFromCamera(vector, camera);
    const hits = raycaster.intersectObjects(objects).filter((h) => {
        const planes = (h.object as THREE.Mesh<THREE.BufferGeometry, THREE.Material>).material.clippingPlanes ?? [];
        return planes.every((plane) => plane.distanceToPoint(h.point) >= 0);
    });
    return hits[0]?.point;
}