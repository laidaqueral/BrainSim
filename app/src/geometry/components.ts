import * as THREE from 'three'

// the Ernie grey matter has 78 small loose pieces next to the brain itself, left over from
// the segmentation
export function keepLargestComponent(geometry: THREE.BufferGeometry) {
    const index = geometry.index!.array;
    const positions = geometry.attributes.position.array;
    const count = positions.length / 3;

    const parent = new Int32Array(count);
    for (let i = 0; i < count; i++) parent[i] = i;
    const find = (i: number) => {
        while (parent[i] !== i) {
            parent[i] = parent[parent[i]];
            i = parent[i];
        }
        return i;
    };
    for (let f = 0; f < index.length; f += 3) {
        parent[find(index[f])] = find(index[f + 1]);
        parent[find(index[f + 1])] = find(index[f + 2]);
    }

    const size = new Uint32Array(count);
    let largest = 0;
    for (let i = 0; i < count; i++) {
        const root = find(i);
        if (++size[root] > size[largest]) largest = root;
    }

    const newIndex = new Int32Array(count).fill(-1);
    const kept: number[] = [];
    for (let i = 0; i < count; i++) {
        if (find(i) !== largest) continue;
        newIndex[i] = kept.length / 3;
        kept.push(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]);
    }
    const faces: number[] = [];
    for (let f = 0; f < index.length; f += 3) {
        if (newIndex[index[f]] < 0) continue;
        faces.push(newIndex[index[f]], newIndex[index[f + 1]], newIndex[index[f + 2]]);
    }

    const result = new THREE.BufferGeometry();
    result.setAttribute('position', new THREE.Float32BufferAttribute(kept, 3));
    result.setIndex(faces);
    return result;
}
