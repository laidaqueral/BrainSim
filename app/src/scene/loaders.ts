import * as THREE from 'three'
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js'
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js'
import { acceleratedRaycast, computeBoundsTree } from 'three-mesh-bvh';

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree
THREE.Mesh.prototype.raycast = acceleratedRaycast

export async function loadPLY(url: string, material: THREE.Material) {
    const geometry = await new PLYLoader().loadAsync(url);
    geometry.computeVertexNormals();
    geometry.computeBoundsTree();
    
    return new THREE.Mesh(geometry, material);
}

export async function loadOBJ(url: string, material: THREE.Material) {
    const group = await new OBJLoader().loadAsync(url);
    for (const child of group.children) {
        (child as THREE.Mesh).material = material;
    }
    
    return group;
}