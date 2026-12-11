import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

export function enterMicroscope(tumor: THREE.Object3D, entryPoint: THREE.Object3D, camera: THREE.Camera, controls: OrbitControls) {
    const tumourMiddle = new THREE.Box3().setFromObject(tumor).getCenter(new THREE.Vector3());

    const direction = entryPoint.position.clone().sub(tumourMiddle);
    direction.normalize();
    camera.position.copy(entryPoint.position.clone().add(direction.multiplyScalar(250)));
    controls.target.copy(tumourMiddle);
}

export function setZoom(camera : THREE.PerspectiveCamera, baseFOV: number, zoom: number) {
    const baseFOVRadians = THREE.MathUtils.degToRad(baseFOV / 2);
    const newFOV = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(baseFOVRadians) / zoom));

    camera.fov = newFOV;
    camera.updateProjectionMatrix();
}