import * as THREE from 'three'
import { MeshBVH } from 'three-mesh-bvh'

const tissueColour = new THREE.Color(0.85, 0.64, 0.62);
const red = new THREE.Color(0.9, 0.04, 0.04);
const yellow = new THREE.Color(0.9, 0.9, 0.04);

// red up to 5 mm, yellow at 20 mm and the normal tissue colour from 35 mm on: the tumour lies
// about 20 mm under the surface, so the surface above it shows a gradient towards the closest spot
const near = 5;
const middle = 20;
const far = 35;

function colourFor(distance: number, out: THREE.Color) {
    if (distance <= middle) return out.copy(red).lerp(yellow, THREE.MathUtils.smoothstep(distance, near, middle));
    return out.copy(yellow).lerp(tissueColour, THREE.MathUtils.smoothstep(distance, middle, far));
}

export function createDistanceColours(tissue: THREE.Mesh, tumour: THREE.Object3D) {
    const tumourMeshes: THREE.Mesh[] = [];
    tumour.traverse((o) => { if (o instanceof THREE.Mesh) tumourMeshes.push(o) });
    const tumourBvhs = tumourMeshes.map((m) => new MeshBVH(m.geometry));
    const tumourMaterial = tumourMeshes[0].material as THREE.MeshStandardMaterial;
    const tumourBase = tumourMaterial.color.clone();

    const positions = tissue.geometry.attributes.position;
    const colours = new THREE.BufferAttribute(new Float32Array(positions.count * 3), 3);
    tissue.geometry.setAttribute('color', colours);
    for (const m of tumourMeshes) {
        m.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(m.geometry.attributes.position.count * 3), 3));
    }

    const material = tissue.material as THREE.MeshStandardMaterial;
    material.vertexColors = true;
    material.color.set(0xffffff);
    material.needsUpdate = true;

    const sphere = new THREE.Box3().setFromObject(tumour).getBoundingSphere(new THREE.Sphere());
    const reach2 = (sphere.radius + far) ** 2;

    // the OBJ repeats every vertex for each triangle it is in, so each position is queried once
    const tumourPoints: THREE.Vector3[] = [];
    const tumourSlots: number[][][] = [];
    tumourMeshes.forEach((m, k) => {
        const p = m.geometry.attributes.position;
        const seen = new Map<string, number>();
        for (let i = 0; i < p.count; i++) {
            const key = `${p.getX(i)},${p.getY(i)},${p.getZ(i)}`;
            let n = seen.get(key);
            if (n === undefined) {
                n = tumourPoints.length;
                seen.set(key, n);
                tumourPoints.push(new THREE.Vector3().fromBufferAttribute(p, i));
                tumourSlots.push([]);
            }
            tumourSlots[n].push([k, i]);
        }
    });

    const queryPoint = new THREE.Vector3();
    const closestPoint = new THREE.Vector3();
    const colour = new THREE.Color();
    const hitTarget = { point: closestPoint, distance: Infinity, faceIndex: -1 };

    // the tumour only needs the cortex close to it; a bounds tree over that part, with room for
    // the tissue to be pulled in, refits much faster than one over the whole brain
    const brainBvh = tissue.geometry.boundsTree as MeshBVH;
    let farthest = 0;
    for (const point of tumourPoints) farthest = Math.max(farthest, brainBvh.closestPointToPoint(point, hitTarget)!.distance);
    const tissueIndex = tissue.geometry.index!.array;
    const nearFaces: number[] = [];
    const corner = new THREE.Vector3();
    for (let f = 0; f < tissueIndex.length; f += 3) {
        corner.fromBufferAttribute(positions, tissueIndex[f]);
        if (corner.distanceTo(sphere.center) < sphere.radius + farthest + 25) nearFaces.push(tissueIndex[f], tissueIndex[f + 1], tissueIndex[f + 2]);
    }
    const nearCortex = new THREE.BufferGeometry();
    nearCortex.setAttribute('position', positions);
    nearCortex.setIndex(nearFaces);
    const nearBvh = new MeshBVH(nearCortex);

    // a vertex is only recoloured once it has moved 0.2 mm since its last colour; less than
    // that does not change the colour visibly
    const p = positions.array;
    const coloredAt = new Float32Array(p.length);

    function updateCortex(vertices?: ArrayLike<number>) {
        const count = vertices ? vertices.length : positions.count;
        for (let v = 0; v < count; v++) {
            const i = vertices ? vertices[v] : v;
            const dx = p[3 * i] - coloredAt[3 * i];
            const dy = p[3 * i + 1] - coloredAt[3 * i + 1];
            const dz = p[3 * i + 2] - coloredAt[3 * i + 2];
            if (vertices && dx * dx + dy * dy + dz * dz < 0.04) continue;
            coloredAt[3 * i] = p[3 * i];
            coloredAt[3 * i + 1] = p[3 * i + 1];
            coloredAt[3 * i + 2] = p[3 * i + 2];
            queryPoint.fromBufferAttribute(positions, i);
            let distance = Infinity;
            if (queryPoint.distanceToSquared(sphere.center) < reach2) for (const bvh of tumourBvhs) {
                const hit = bvh.closestPointToPoint(queryPoint, hitTarget, 0, far);
                if (hit && hit.distance < distance) distance = hit.distance;
            }
            colourFor(distance, colour);
            colours.setXYZ(i, colour.r, colour.g, colour.b);
        }
        colours.needsUpdate = true;
    }

    // the cortex moves while it is pulled, so the bounds tree has to be refitted first
    function updateTumour() {
        nearBvh.refit();
        tumourPoints.forEach((point, n) => {
            const hit = nearBvh.closestPointToPoint(point, hitTarget, 0, far);
            colourFor(hit ? hit.distance : Infinity, colour);
            for (const [k, i] of tumourSlots[n]) tumourMeshes[k].geometry.attributes.color.setXYZ(i, colour.r, colour.g, colour.b);
        });
        for (const m of tumourMeshes) m.geometry.attributes.color.needsUpdate = true;
    }

    function show(on: boolean) {
        if (on) {
            updateCortex();
            updateTumour();
        } else {
            for (let i = 0; i < colours.count; i++) colours.setXYZ(i, tissueColour.r, tissueColour.g, tissueColour.b);
            colours.needsUpdate = true;
        }
        tumourMaterial.vertexColors = on;
        tumourMaterial.color.copy(on ? new THREE.Color(0xffffff) : tumourBase);
        tumourMaterial.needsUpdate = true;
    }

    function closestOnTumour(point: THREE.Vector3, target: THREE.Vector3) {
        let distance = Infinity;
        for (const bvh of tumourBvhs) {
            const hit = bvh.closestPointToPoint(point, hitTarget);
            if (hit && hit.distance < distance) {
                distance = hit.distance;
                target.copy(hit.point);
            }
        }
        return distance;
    }

    return { updateCortex, updateTumour, show, closestOnTumour };
}
