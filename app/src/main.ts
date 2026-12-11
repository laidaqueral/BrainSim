import './style.css'
import * as THREE from 'three'
import { createScene } from './scene/setup.ts';
import { loadPLY, loadOBJ } from './scene/loaders.ts';
import { pick } from './scene/pick.ts';

const { scene, camera, controls, renderer, start } = createScene();

const brain = await loadPLY('/data/ernie/1002_gray_matter.ply', new THREE.MeshStandardMaterial({ color: 0xe8b4a8, side : THREE.DoubleSide }));
const tumor = await loadOBJ('/data/tumor.obj', new THREE.MeshStandardMaterial({ color: 0xcc2222, transparent : true, opacity: 0.8, depthTest : false }));

scene.add(brain, tumor);

const brainMiddle = new THREE.Box3().setFromObject(brain).getCenter(new THREE.Vector3());
controls.target.copy(brainMiddle);
camera.position.set(brainMiddle.x, brainMiddle. y, brainMiddle. z + 400);

const entryPoint = new THREE.Mesh(new THREE.SphereGeometry(2), new THREE.MeshBasicMaterial({ color: 0x00ff66 }));
entryPoint.visible = false;
scene.add(entryPoint);

renderer.domElement.addEventListener('pointerdown', (event) => {
    if (!event.shiftKey) return;
    const point = pick(event, camera, brain);
    if (!point) return;
    entryPoint.position.copy(point);
    entryPoint.visible = true;
});

start();