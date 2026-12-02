import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js'
import GUI from 'three/addons/libs/lil-gui.module.min.js'
import { PBDSolver } from './sim/pbd'
import { Dragger } from './sim/drag'

const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(devicePixelRatio)
renderer.setSize(innerWidth, innerHeight)
document.body.appendChild(renderer.domElement)

const scene = new THREE.Scene()
scene.background = new THREE.Color(0x111111)
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 1, 5000)
const controls = new OrbitControls(camera, renderer.domElement)
scene.add(new THREE.HemisphereLight(0xffffff, 0x333344, 1.5))
const light = new THREE.DirectionalLight(0xffffff, 1.5)
scene.add(light)

const dragger = new Dragger(camera, renderer.domElement, controls)
const stats = document.getElementById('stats')!

const tissue = new THREE.MeshStandardMaterial({ color: 0xd9a3a0, roughness: 0.7, side: THREE.DoubleSide })
const pinMaterial = new THREE.PointsMaterial({ color: 0x44aaff, size: 4, sizeAttenuation: false })

let solver: PBDSolver
let mesh: THREE.Mesh
let pins: THREE.Points
let tumour: THREE.Object3D | null = null
let meshIndex: number[] = []

const params = {
  scene: 'cortex patch',
  running: true,
  substeps: 10,
  edgeStiffness: 4,
  bendStiffness: 0,
  tetherStiffness: 3,
  damping: 4,
  grabRadius: 6,
  wireframe: false,
  showPins: true,
  reset: () => solver.reset(),
}

function setup(next: PBDSolver, view: { target: THREE.Vector3; from: THREE.Vector3 }) {
  if (mesh) {
    scene.remove(mesh, pins)
    mesh.geometry.dispose()
  }
  solver = next
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(solver.pos, 3))
  geometry.setIndex(meshIndex)
  geometry.computeVertexNormals()
  mesh = new THREE.Mesh(geometry, tissue)

  const pinGeometry = new THREE.BufferGeometry()
  pinGeometry.setAttribute('position', geometry.getAttribute('position'))
  pinGeometry.setIndex([...solver.pinned.keys()].filter((i) => solver.pinned[i]))
  pins = new THREE.Points(pinGeometry, pinMaterial)
  pins.visible = params.showPins
  scene.add(mesh, pins)

  controls.target.copy(view.target)
  camera.position.copy(view.from)
  light.position.copy(view.from).multiplyScalar(2)
  controls.update()
  applyParams()
  dragger.attach(mesh, solver)
}

function makeCloth() {
  const n = 31
  const spacing = 4
  const positions: number[] = []
  const faces: number[] = []
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) positions.push((c - (n - 1) / 2) * spacing, 0, r * spacing)
  }
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const i = r * n + c
      faces.push(i, i + n, i + 1, i + 1, i + n, i + n + 1)
    }
  }
  meshIndex = faces
  const cloth = new PBDSolver(positions, faces, [0, n - 1])
  cloth.gravity = [0, -9810, 0]
  params.edgeStiffness = 7
  params.tetherStiffness = 0
  params.substeps = 40
  setup(cloth, { target: new THREE.Vector3(0, -40, 40), from: new THREE.Vector3(150, 0, 220) })
  if (tumour) tumour.visible = false
}

async function makePatch() {
  const [patch, boundary] = await Promise.all([
    fetch('/data/cortex_patch.json').then((r) => r.json()),
    fetch('/data/patch_boundary.json').then((r) => r.json()),
  ])
  meshIndex = patch.faces
  const entry = new THREE.Vector3(...(boundary.entry as [number, number, number]))
  const outward = entry.clone().sub(new THREE.Vector3(...(boundary.tumour_centre as [number, number, number]))).normalize()
  params.edgeStiffness = 4
  params.tetherStiffness = 3
  params.substeps = 10
  setup(new PBDSolver(patch.vertices, patch.faces, boundary.boundary_vertices), {
    target: entry,
    from: entry.clone().addScaledVector(outward, 120),
  })

  if (!tumour) {
    tumour = await new OBJLoader().loadAsync('/data/tumor.obj')
    tumour.traverse((o) => {
      if (o instanceof THREE.Mesh) o.material = new THREE.MeshStandardMaterial({ color: 0x8a2be2 })
    })
    scene.add(tumour)
  }
  tumour.visible = true
}

function applyParams() {
  solver.substeps = params.substeps
  solver.edgeCompliance = 10 ** -params.edgeStiffness
  solver.bendCompliance = params.bendStiffness > 0 ? 10 ** -params.bendStiffness : 0
  solver.tetherCompliance = params.tetherStiffness > 0 ? 10 ** -params.tetherStiffness : 0
  solver.damping = params.damping
  dragger.radius = params.grabRadius
  tissue.wireframe = params.wireframe
  if (pins) pins.visible = params.showPins
  gui.controllersRecursive().forEach((c) => c.updateDisplay())
}

const gui = new GUI()
gui.add(params, 'scene', ['cortex patch', 'test cloth']).onChange((v: string) => (v === 'test cloth' ? makeCloth() : makePatch()))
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
view.add(params, 'showPins').name('pinned border').onChange(applyParams)

let simMs = 0
let frameMs = 16
let last = performance.now()
renderer.setAnimationLoop(() => {
  const now = performance.now()
  frameMs = 0.95 * frameMs + 0.05 * (now - last)
  last = now
  if (solver && params.running) {
    const t0 = performance.now()
    solver.step(1 / 60)
    simMs = 0.95 * simMs + 0.05 * (performance.now() - t0)
    const position = mesh.geometry.getAttribute('position')
    position.needsUpdate = true
    mesh.geometry.computeVertexNormals()
    mesh.geometry.computeBoundingSphere()
    stats.textContent =
      `${solver.count} particles, ${solver.edges.length / 2} edges | ` +
      `sim ${simMs.toFixed(2)} ms | ${(1000 / frameMs).toFixed(0)} fps | ` +
      `max stretch ${((solver.maxStretch() - 1) * 100).toFixed(1)}%`
  }
  renderer.render(scene, camera)
})

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
})

makePatch()
