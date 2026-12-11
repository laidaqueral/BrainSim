import * as THREE from 'three'

const raycaster = new THREE.Raycaster();

export function pick(event: PointerEvent, camera: THREE.Camera, mesh: THREE.Object3D) {
    const rect = (event.target as HTMLElement).getBoundingClientRect();
    const vector = new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
    raycaster.setFromCamera(vector, camera);
    const hits = raycaster.intersectObject(mesh);
    return hits[0]?.point;
}