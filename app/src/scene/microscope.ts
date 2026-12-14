import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

export function enterMicroscope(tumor: THREE.Object3D, entryPoint: THREE.Object3D, camera: THREE.Camera, controls: OrbitControls) {
    const tumourMiddle = new THREE.Box3().setFromObject(tumor).getCenter(new THREE.Vector3());

    const direction = entryPoint.position.clone().sub(tumourMiddle);
    direction.normalize();
    camera.position.copy(entryPoint.position.clone().add(direction.multiplyScalar(250)));
    controls.target.copy(tumourMiddle);
}

export function setZoom(camera : THREE.PerspectiveCamera, zoom: number) {
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
}