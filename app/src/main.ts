import './style.css'
import * as THREE from 'three'
import { createScene } from './scene/setup.ts';
import { loadPLY, loadOBJ } from './scene/loaders.ts';
import { pick } from './scene/pick.ts';
import { enterMicroscope, setZoom } from './scene/microscope.ts';
import { PBDSolver } from './sim/pbd.ts';
import { Dragger } from './sim/drag.ts';
import { createNormalUpdater } from './sim/normals.ts';
import { createDistanceColours } from './geometry/distance.ts';
import { keepLargestComponent } from './geometry/components.ts';
import { createSimControls } from './ui/gui.ts';

const helpOverview = document.getElementById('help-overview')!
const helpMicroscope = document.getElementById('help-microscope')!
const zoomText = document.getElementById('zoom')!
const eyepiece = document.getElementById('eyepiece')!

const { scene, camera, controls, renderer, start } = createScene();

const brain = await loadPLY('/data/ernie/1002_gray_matter.ply', new THREE.MeshStandardMaterial({ color: 0xe8b4a8, side : THREE.DoubleSide }));
brain.geometry = keepLargestComponent(brain.geometry);
brain.geometry.computeVertexNormals();
brain.geometry.computeBoundsTree();
const tumor = await loadOBJ('/data/tumor.obj', new THREE.MeshStandardMaterial({ color: 0xcc2222, transparent : true, opacity: 0.8, depthTest : false }));

const solver = new PBDSolver(brain.geometry.attributes.position.array, brain.geometry.index!.array, [], 30);
brain.geometry.setAttribute('position', new THREE.BufferAttribute(solver.pos, 3));
const updateNormals = createNormalUpdater(brain.geometry);
const { entry } = await fetch('/data/patch_boundary.json').then((r) => r.json());
const startEntry = new THREE.Vector3(...entry);

const dragger = new Dragger(camera, renderer.domElement, controls);
dragger.attach(brain, solver);

const params = createSimControls(solver, dragger, brain);

scene.add(brain, tumor);
const distances = createDistanceColours(brain, tumor);
let distancesShown = false;
let framesSinceTumour = 0;
let tumourStale = false;

// a plane through the tumour centre, facing the camera: everything between the camera and the
// tumour is cut away, so the cortex next to the tumour shows
const tumourMiddle = new THREE.Box3().setFromObject(tumor).getCenter(new THREE.Vector3());
const cutPlane = new THREE.Plane();
const viewDirection = new THREE.Vector3();
const cutPlanes = [cutPlane];
const noPlanes: THREE.Plane[] = [];
renderer.localClippingEnabled = true;

const brainMiddle = new THREE.Box3().setFromObject(brain).getCenter(new THREE.Vector3());
controls.target.copy(brainMiddle);
camera.position.set(brainMiddle.x, brainMiddle. y, brainMiddle. z + 400);
const initialPosition = camera.position.clone();

const entryPoint = new THREE.Mesh(new THREE.SphereGeometry(2), new THREE.MeshBasicMaterial({ color: 0x00ff66 }));
entryPoint.position.copy(startEntry);
entryPoint.visible = true;
scene.add(entryPoint);

// the straight line from the entry point to the nearest point of the tumour, and its length
const tumourNearest = new THREE.Vector3();
let depth = 0;
const depthLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x00ff66, depthTest: false }));
depthLine.renderOrder = 1;
scene.add(depthLine);
function updateDepth() {
    depth = distances.closestOnTumour(entryPoint.position, tumourNearest);
    depthLine.geometry.setFromPoints([entryPoint.position, tumourNearest]);
}
updateDepth();

let inMicroscope = false;
let zoom = 1;
const baseFOV = camera.fov;

renderer.domElement.addEventListener('dblclick', (event) => {
    const point = pick(event, camera, [brain]);
    if (!point) return;
    entryPoint.position.copy(point);
    entryPoint.visible = true;
    updateDepth();
    if (inMicroscope) {
        enterMicroscope(tumor, entryPoint, camera, controls);
    }
});

window.addEventListener('keydown', (event) => {
    if (event.key.toLowerCase() === 'm') {
        if(entryPoint.visible) {
            enterMicroscope(tumor, entryPoint, camera, controls);
            inMicroscope = true;
            controls.enableRotate = controls.enablePan = controls.enableZoom = false;
            helpOverview.style.display = 'none';
            helpMicroscope.style.display = 'block';
            eyepiece.style.display = 'block';
            zoom = 1.5;
            setZoom(camera, baseFOV, zoom);
            zoomText.textContent = 'x1.5';
        }   
    }

    if (event.key === 'Escape') {
        camera.position.copy(initialPosition);
        controls.target.copy(brainMiddle);
        inMicroscope = false;
        controls.enableRotate = controls.enablePan = true;
        helpOverview.style.display = 'block';
        helpMicroscope.style.display = 'none';
        eyepiece.style.display = 'none';
        controls.enableZoom = true;
        zoom = 1;
        setZoom(camera, baseFOV, zoom);
        zoomText.textContent = 'x1.0';
    }

    if (event.key.toLowerCase() === 'r') {
        solver.reset();
    }

    if (event.key.toLowerCase() === 'c') {
        params.cut = !params.cut;
    }
})

renderer.domElement.addEventListener('wheel', (event) => {
    if (!inMicroscope) return;
    event.deltaY < 0 ? zoom *= 1.25 : zoom /= 1.25;
    zoom = THREE.MathUtils.clamp(zoom, 1, 12);
    setZoom(camera, baseFOV, zoom);
    zoomText.textContent = 'x' + zoom.toFixed(1);
})

const stats = document.getElementById('stats')!;
let simMs = 0;
let frameMs = 16;
let last = performance.now();

start(() => {
    const now = performance.now();
    frameMs = 0.95 * frameMs + 0.05 * (now - last);
    last = now;

    if (params.running) {
        const t0 = performance.now();
        solver.step(1 / 60);
        simMs = 0.95 * simMs + 0.05 * (performance.now() - t0);
    }
    const moved = solver.takeMoved();
    if (params.showDistance !== distancesShown) {
        distances.show(params.showDistance);
        distancesShown = params.showDistance;
    } else if (params.showDistance && moved.length > 0) {
        distances.updateCortex(moved);
    }
    if (moved.length > 0) {
        brain.geometry.attributes.position.needsUpdate = true;
        updateNormals(moved);
        tumourStale = true;
    }
    // recolouring the tumour takes about 6 ms, so it waits up to 10 frames while the tissue moves
    framesSinceTumour++;
    if (params.showDistance && tumourStale && (framesSinceTumour >= 10 || solver.active.length === 0)) {
        distances.updateTumour();
        tumourStale = false;
        framesSinceTumour = 0;
    }

    camera.getWorldDirection(viewDirection);
    cutPlane.setFromNormalAndCoplanarPoint(viewDirection, tumourMiddle);
    brain.material.clippingPlanes = params.cut ? cutPlanes : noPlanes;

    stats.textContent =
        `entry point ${depth.toFixed(0)} mm from the tumour | ` +
        `${solver.active.length} of ${solver.count} particles moving | ` +
        `sim ${simMs.toFixed(2)} ms | ${(1000 / frameMs).toFixed(0)} fps | ` +
        `max stretch ${((solver.maxStretch() - 1) * 100).toFixed(1)}%`;
});