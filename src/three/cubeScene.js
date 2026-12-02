// A 3D picture of the cube. No React in this file.
// It only DRAWS a cube state. The state itself lives in React and in the
// cubeMoves.js / cubeValidator.js utilities, and camera movement never
// changes it.
//
// How it works: the 54 stickers never move. Each has a fixed spot, and
// setCubeState() only changes which color material it shows.
import {
  AmbientLight,
  BoxGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Path,
  PerspectiveCamera,
  Scene,
  Shape,
  ShapeGeometry,
  Spherical,
  Vector3,
  WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { getStickerPlacements } from '../utils/cubeLayout.js'
import { FACE_IDS } from '../utils/cubeValidator.js'
import { focusDirection } from '../utils/highlightPlan.js'
import { applyMove } from '../utils/cubeMoves.js'
import { parseMove } from '../utils/solutionPlayback.js'

const CUBIE_SIZE = 0.96
const STICKER_SIZE = 0.82
const STICKER_RADIUS = 0.12
const STICKER_LIFT = 0.004
const HOME_POSITION = [5, 4.3, 6]
const PLACEMENTS = getStickerPlacements()

const COLOR_NAMES = ['white', 'yellow', 'red', 'orange', 'blue', 'green']

// Used only if a CSS variable cannot be read.
const FALLBACK_COLORS = {
  white: '#f5f5f5',
  yellow: '#ffd500',
  red: '#c41e3a',
  orange: '#ff5800',
  green: '#009b48',
  blue: '#0046ad',
  empty: '#1c1f27',
}

// Reads the same CSS variables the rest of the site uses,
// so the 3D colors always match the flat grids.
function readColor(name) {
  const variable = name === 'empty' ? '--surface-2' : `--cube-${name}`
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(variable)
    .trim()
  return new Color(value || FALLBACK_COLORS[name])
}

// A square with rounded corners, lying flat and facing +z.
function createStickerGeometry() {
  const half = STICKER_SIZE / 2
  const r = STICKER_RADIUS
  const shape = new Shape()
  shape.moveTo(-half + r, -half)
  shape.lineTo(half - r, -half)
  shape.quadraticCurveTo(half, -half, half, -half + r)
  shape.lineTo(half, half - r)
  shape.quadraticCurveTo(half, half, half - r, half)
  shape.lineTo(-half + r, half)
  shape.quadraticCurveTo(-half, half, -half, half - r)
  shape.lineTo(-half, -half + r)
  shape.quadraticCurveTo(-half, -half, -half + r, -half)
  return new ShapeGeometry(shape)
}
function roundedSquarePath(path, half, radius) {
  path.moveTo(-half + radius, -half)
  path.lineTo(half - radius, -half)
  path.quadraticCurveTo(half, -half, half, -half + radius)
  path.lineTo(half, half - radius)
  path.quadraticCurveTo(half, half, half - radius, half)
  path.lineTo(-half + radius, half)
  path.quadraticCurveTo(-half, half, -half, half - radius)
  path.lineTo(-half, -half + radius)
  path.quadraticCurveTo(-half, -half, -half + radius, -half)
}

// A rounded square outline that sits just outside a sticker.
function createRingGeometry(outerHalf, innerHalf) {
  const ring = new Shape()
  roundedSquarePath(ring, outerHalf, 0.15)
  const hole = new Path()
  roundedSquarePath(hole, innerHalf, 0.11)
  ring.holes.push(hole)
  return new ShapeGeometry(ring, 8)
}

// Four corner brackets instead of a full ring, so "related" looks different
// from "confirmed" by shape, not only by color.
function createBracketGeometry() {
  const outer = 0.476
  const inner = 0.42
  const arm = 0.3
  const shapes = [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ].map(([sx, sy]) => {
    const shape = new Shape()
    shape.moveTo(sx * outer, sy * outer)
    shape.lineTo(sx * (outer - arm), sy * outer)
    shape.lineTo(sx * (outer - arm), sy * inner)
    shape.lineTo(sx * inner, sy * inner)
    shape.lineTo(sx * inner, sy * (outer - arm))
    shape.lineTo(sx * outer, sy * (outer - arm))
    shape.closePath()
    return shape
  })
  return new ShapeGeometry(shapes)
}
export class CubeScene {
  constructor(container) {
    this.container = container
    this.disposed = false
    this.frame = 0

    this.renderer = new WebGLRenderer({ antialias: true, alpha: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    container.appendChild(this.renderer.domElement)

    this.scene = new Scene()
    this.camera = new PerspectiveCamera(38, 1, 0.1, 100)

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enablePan = false
    this.controls.minDistance = 6
    this.controls.maxDistance = 14
    this.controls.addEventListener('change', this.requestRender)

    this.scene.add(new AmbientLight(0xffffff, 1.4))
    const sun = new DirectionalLight(0xffffff, 1.2)
    sun.position.set(4, 8, 6)
    this.scene.add(sun)

    this.buildCube()
    this.buildHighlights()

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)

    this.resetView()
    this.resize()
  }

  buildCube() {
    const bodyGeometry = new BoxGeometry(CUBIE_SIZE, CUBIE_SIZE, CUBIE_SIZE)
    const stickerGeometry = createStickerGeometry()
    this.geometries = [bodyGeometry, stickerGeometry]

    this.bodyMaterial = new MeshStandardMaterial({
      color: 0x0b0b0e,
      roughness: 0.65,
    })

    // Flat, unlit materials keep the colors exactly as designed.
    this.colorMaterials = {}
    for (const name of [...COLOR_NAMES, 'empty']) {
      this.colorMaterials[name] = new MeshBasicMaterial({
        color: readColor(name),
      })
    }

    // The group that carries one layer while it turns (see animateMove).
    this.pivot = new Group()
    this.scene.add(this.pivot)
    this.animation = null

    // 27 black pieces.
    this.bodies = []
    for (let x = -1; x <= 1; x++) {
      for (let y = -1; y <= 1; y++) {
        for (let z = -1; z <= 1; z++) {
          const body = new Mesh(bodyGeometry, this.bodyMaterial)
          body.position.set(x, y, z)
          this.scene.add(body)
          this.bodies.push(body)
        }
      }
    }

    // 54 stickers, each placed on the surface of its piece.
    const forward = new Vector3(0, 0, 1)
    this.stickers = getStickerPlacements().map((placement) => {
      const normal = new Vector3(...placement.normal)
      const sticker = new Mesh(stickerGeometry, this.colorMaterials.empty)
      sticker.position
        .set(...placement.position)
        .addScaledVector(normal, CUBIE_SIZE / 2 + STICKER_LIFT)
      sticker.quaternion.setFromUnitVectors(forward, normal)
      this.scene.add(sticker)
      return sticker
    })
  }

  // cube: { U: [9], R: [9], ... } with color names, or null for "not entered".
  setCubeState(cube) {
    this.animation?.cancel() // a new cube ends any running turn
    this.cubeState = cube
    this.stickers.forEach((sticker, flatIndex) => {
      const faceId = FACE_IDS[Math.floor(flatIndex / 9)]
      const color = cube[faceId]?.[flatIndex % 9]
      sticker.material =
        this.colorMaterials[color] ?? this.colorMaterials.empty
    })
    this.requestRender()
  }
  // 54 hidden outline rings, one per sticker, created once and only toggled.
  buildHighlights() {
    this.ringGeometries = {
      confirmed: createRingGeometry(0.476, 0.425),
      empty: createRingGeometry(0.46, 0.43),
      related: createBracketGeometry(),
    }
    this.ringMaterials = {
      confirmed: new MeshBasicMaterial({ color: 0xf5a524, side: DoubleSide }),
      related: new MeshBasicMaterial({ color: 0xffd27a, side: DoubleSide }),
      empty: new MeshBasicMaterial({ color: 0xf4f5f7, side: DoubleSide }),
    }

    const forward = new Vector3(0, 0, 1)
    this.highlightMeshes = getStickerPlacements().map((placement) => {
      const normal = new Vector3(...placement.normal)
      const ring = new Mesh(
        this.ringGeometries.confirmed,
        this.ringMaterials.confirmed
      )
      ring.visible = false
      ring.userData.style = null
      ring.position
        .set(...placement.position)
        .addScaledVector(normal, CUBIE_SIZE / 2 + STICKER_LIFT * 2)
      ring.quaternion.setFromUnitVectors(forward, normal)
      this.scene.add(ring)
      return ring
    })
  }

  // styles: 54 entries, each 'confirmed' | 'related' | 'empty' | null.
  // Only shows or hides rings. Sticker colors and cube state are untouched.
  setHighlights(styles) {
    this.highlightMeshes.forEach((ring, index) => {
      const style = styles[index] ?? null
      if (style === ring.userData.style) return
      ring.userData.style = style
      if (!style) {
        ring.visible = false
        return
      }
      ring.geometry = this.ringGeometries[style]
      ring.material = this.ringMaterials[style]
      ring.visible = true
    })
    this.requestRender()
  }

  // Animates one layer turn, e.g. "R", "R'" or "R2". Resolves true when
  // finished, false if it was ignored (busy) or cancelled. At the end the
  // stickers snap to the post-move colors, which looks identical if the
  // direction is right. Only the displayed cube changes, never React state.
  animateMove(move, durationMs = 600) {
    if (this.disposed || this.animation || !this.cubeState) {
      return Promise.resolve(false)
    }
    const { face, quarterTurns, clockwise } = parseMove(move)
    const nextCube = applyMove(this.cubeState, move)

    if (durationMs <= 0) {
      this.setCubeState(nextCube)
      return Promise.resolve(true)
    }

    // Axis points out of the face, the same one cubeMoves.js turns around.
    const axis = new Vector3(
      ...PLACEMENTS[FACE_IDS.indexOf(face) * 9 + 4].normal
    )
    const inLayer = ([x, y, z]) =>
      Math.round(axis.x * x + axis.y * y + axis.z * z) === 1

    const layer = this.bodies.filter((body) =>
      inLayer(body.position.toArray())
    )
    PLACEMENTS.forEach((placement, i) => {
      if (inLayer(placement.position)) {
        layer.push(this.stickers[i], this.highlightMeshes[i])
      }
    })

    // cubeMoves.js: clockwise (seen from outside) = -90 degrees about the axis.
    const totalAngle = (clockwise ? -1 : 1) * (Math.PI / 2) * quarterTurns

    return new Promise((resolve) => {
      const start = performance.now()

      const finish = (completed) => {
        cancelAnimationFrame(this.animation.frame)
        this.animation = null
        this.pivot.quaternion.identity()
        layer.forEach((mesh) => this.scene.add(mesh)) // back to the scene
        if (completed) this.setCubeState(nextCube)
        else this.requestRender()
        resolve(completed)
      }

      const tick = () => {
        const t = Math.min((performance.now() - start) / durationMs, 1)
        const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
        this.pivot.quaternion.setFromAxisAngle(axis, totalAngle * eased)
        if (t < 1) {
          this.animation.frame = requestAnimationFrame(tick)
          this.requestRender()
        } else {
          finish(true)
        }
      }

      this.animation = { frame: 0, cancel: () => finish(false) }
      layer.forEach((mesh) => this.pivot.add(mesh))
      this.animation.frame = requestAnimationFrame(tick)
    })
  }

  // Turns the camera to look at a face. Instant, and moves only the camera.
  focusOn(faceId) {
    const direction = focusDirection(faceId, HOME_POSITION)
    if (!direction) return
    const distance = this.camera.position.distanceTo(this.controls.target)
    this.camera.position
      .set(...direction)
      .multiplyScalar(distance)
      .add(this.controls.target)
    this.camera.lookAt(this.controls.target)
    this.controls.update()
    this.requestRender()
  }
  resetView() {
    this.camera.position.set(...HOME_POSITION)
    this.controls.target.set(0, 0, 0)
    this.controls.update()
    this.requestRender()
  }

  // Keyboard rotation. Moves the camera around the cube, nothing else.
  rotateBy(deltaAzimuth, deltaPolar) {
    const offset = this.camera.position.clone().sub(this.controls.target)
    const spherical = new Spherical().setFromVector3(offset)
    spherical.theta += deltaAzimuth
    spherical.phi = Math.min(
      Math.max(spherical.phi + deltaPolar, 0.2),
      Math.PI - 0.2
    )
    offset.setFromSpherical(spherical)
    this.camera.position.copy(this.controls.target).add(offset)
    this.camera.lookAt(this.controls.target)
    this.controls.update()
    this.requestRender()
  }

  resize() {
    const width = this.container.clientWidth
    const height = this.container.clientHeight
    if (width === 0 || height === 0) return
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.requestRender()
  }

  // Draws one frame, at most once per screen refresh, and only when needed.
  requestRender = () => {
    if (this.frame || this.disposed) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      this.renderer.render(this.scene, this.camera)
    })
  }

  dispose() {
    this.disposed = true
    this.animation?.cancel()
    cancelAnimationFrame(this.frame)
    this.resizeObserver.disconnect()
    this.controls.dispose()
    this.geometries.forEach((geometry) => geometry.dispose())
    this.bodyMaterial.dispose()
    Object.values(this.ringGeometries).forEach((geometry) => geometry.dispose())
    Object.values(this.ringMaterials).forEach((material) => material.dispose())
    Object.values(this.colorMaterials).forEach((material) => material.dispose())
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}