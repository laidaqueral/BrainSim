import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

export function createScene() {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera( 35, window.innerWidth / window.innerHeight, 1, 5000 );

    const renderer = new THREE.WebGLRenderer( {antialias: true} );
    renderer.setSize( window.innerWidth, innerHeight );
    document.body.appendChild( renderer.domElement );

    const controls = new OrbitControls( camera, renderer.domElement );

    scene.add(new THREE.HemisphereLight(0xffffff, 0x333344, 1.0));
    const headLight = new THREE.DirectionalLight(0xffffff, 2.0);
    scene.add(headLight, headLight.target);

    addEventListener( 'resize', () => {
        camera.aspect = innerWidth / innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(innerWidth, innerHeight);
    });

    function start(onFrame?: () => void) {
        renderer.setAnimationLoop(() => {
            controls.update();
            headLight.position.copy(camera.position);
            headLight.target.position.copy(controls.target);
            onFrame?.();
            renderer.render(scene, camera);
        })
    }

    return { scene, camera, renderer, controls, start }
}

