import * as THREE from 'three'
import { PBDSolver } from './pbd';

export async function loadPatch() {
    const boundary = await fetch('/data/patch_boundary.json').then((r) => r.json());
    const patchData = await fetch('/data/cortex_patch.json').then((r) => r.json());

    const solver = new PBDSolver(patchData.vertices, patchData.faces, boundary.boundary_vertices);
    
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(solver.pos, 3));
    geometry.setIndex(patchData.faces);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0xe8b4a8, side: THREE.DoubleSide }));

    const pinGeometry = new THREE.BufferGeometry()
    const pins = new THREE.Points(pinGeometry, new THREE.PointsMaterial({ color: 0x44aaff, size: 4, sizeAttenuation: false }))
    pinGeometry.setAttribute('position', geometry.getAttribute('position'))
    pinGeometry.setIndex([...solver.pinned.keys()].filter((i) => solver.pinned[i]))

    const entry = new THREE.Vector3(...boundary.entry);

    return { solver, mesh, entry, pins };
}