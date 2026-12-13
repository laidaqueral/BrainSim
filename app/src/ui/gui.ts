import * as THREE from 'three'
import type { Dragger } from "../sim/drag"
import type { PBDSolver } from "../sim/pbd"
import GUI from 'three/addons/libs/lil-gui.module.min.js'

export function createSimControls(solver :PBDSolver, dragger: Dragger, tissue: THREE.Mesh) {
    const legend = document.getElementById('distance-legend')!
    const params = {
        running: true,
        substeps: 10,
        edgeStiffness: 3.5,
        bendStiffness: 0,
        tetherStiffness: 3,
        damping: 4,
        grabRadius: 8,
        wireframe: false,
        showDistance: true,
        reset: () => solver.reset(),
    }


    function applyParams() {
        solver.substeps = params.substeps
        solver.edgeCompliance = 10 ** -params.edgeStiffness
        solver.bendCompliance = params.bendStiffness > 0 ? 10 ** -params.bendStiffness : 0
        solver.tetherCompliance = params.tetherStiffness > 0 ? 10 ** -params.tetherStiffness : 0
        solver.damping = params.damping
        dragger.radius = params.grabRadius
        if (tissue.material instanceof THREE.MeshStandardMaterial) tissue.material.wireframe = params.wireframe
        gui.controllersRecursive().forEach((c) => c.updateDisplay())
    }

    const gui = new GUI()
    gui.add(params, 'running')
    gui.add(params, 'reset')
    const sim = gui.addFolder('simulation')
    sim.add(params, 'substeps', 1, 40, 1).onChange(applyParams)
    sim.add(params, 'edgeStiffness', 3, 10, 0.5).name('edge stiffness (-log c)').onChange(applyParams)
    sim.add(params, 'bendStiffness', 0, 8, 0.5).name('bending (-log c)').onChange(applyParams)
    sim.add(params, 'tetherStiffness', 0, 6, 0.5).name('spring back (-log c)').onChange(applyParams)
    sim.add(params, 'damping', 0, 20, 0.5).onChange(applyParams)
    sim.add(params, 'grabRadius', 0, 15, 0.5).name('grab radius (mm)').onChange(applyParams)
    const view = gui.addFolder('view')
    view.add(params, 'wireframe').onChange(applyParams)
    view.add(params, 'showDistance').name('tumour distance').onChange(() => {
        legend.style.display = params.showDistance ? 'block' : 'none';
        if (!params.showDistance) {
            const colours = tissue.geometry.getAttribute('color')
            if (colours) { for (let i = 0; i < colours.count; i++) colours.setXYZ(i, 0.85, 0.64, 0.62); colours.needsUpdate = true }
        }   
    })

    applyParams();

    return params;
}