// Escena 3D de la pizarra tactica (three.js): pista de futbol sala a escala real, jugadores, balon,
// conos, flechas sobre el suelo y camara orbital. No guarda datos: la fuente de verdad es el modelo
// (boardModel.js) y la interfaz (Board3DModal.jsx); aqui solo se dibuja y se recogen los gestos.

import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { ARROW_KINDS, COURT, ZONES, clampToCourt } from './boardModel.js'

export const CAMERA_PRESETS = {
  tribuna: { label: 'Tribuna', pos: [0, 21, 26], target: [0, 0, 0] },
  cenital: { label: 'Cenital', pos: [0, 50, 0.01], target: [0, 0, 0] },
  esquina: { label: 'Esquina', pos: [-27, 15, 25], target: [0, 0, 0] },
  porteriaA: { label: 'Tras portería', pos: [-36, 9.5, 0], target: [4, 0, 0] },
  porteriaB: { label: 'Tras portería rival', pos: [36, 9.5, 0], target: [-4, 0, 0] },
}

const PIECE_SCALE = 1.3 // las figuras se agrandan un poco para que se lean desde una vista de pista completa

function darker(hex, k = 0.6) {
  const c = new THREE.Color(hex)
  c.multiplyScalar(k)
  return c
}

// ---------- texturas dibujadas en canvas ----------

function courtTexture() {
  const PX = 64 // pixeles por metro
  const W = COURT.length * PX
  const H = COURT.width * PX
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')
  const X = (x) => (x + COURT.length / 2) * PX
  const Z = (z) => (z + COURT.width / 2) * PX
  // suelo con ligeras franjas (como un parquet / pista sintetica)
  const base = g.createLinearGradient(0, 0, 0, H)
  base.addColorStop(0, '#2c64ad')
  base.addColorStop(1, '#25579a')
  g.fillStyle = base
  g.fillRect(0, 0, W, H)
  for (let i = 0; i < 20; i++) {
    g.fillStyle = i % 2 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.035)'
    g.fillRect(i * (W / 20), 0, W / 20, H)
  }
  g.strokeStyle = '#f4f6fa'
  g.lineWidth = 0.1 * PX
  g.lineCap = 'round'
  g.strokeRect(X(-20), Z(-10), W, H)
  g.beginPath(); g.moveTo(X(0), Z(-10)); g.lineTo(X(0), Z(10)); g.stroke()
  g.beginPath(); g.arc(X(0), Z(0), COURT.centerRadius * PX, 0, Math.PI * 2); g.stroke()
  g.fillStyle = '#f4f6fa'
  g.beginPath(); g.arc(X(0), Z(0), 0.17 * PX, 0, Math.PI * 2); g.fill()
  const gw = COURT.goalWidth / 2
  const r = COURT.areaRadius * PX
  for (const s of [-1, 1]) {
    // area: dos cuartos de circulo de 6 m desde los postes + el segmento entre ellos
    const gx = s * 20
    g.beginPath()
    if (s < 0) {
      g.arc(X(gx), Z(gw), r, 0, Math.PI / 2)
    } else {
      g.arc(X(gx), Z(gw), r, Math.PI / 2, Math.PI)
    }
    g.stroke()
    g.beginPath()
    if (s < 0) g.arc(X(gx), Z(-gw), r, -Math.PI / 2, 0)
    else g.arc(X(gx), Z(-gw), r, Math.PI, Math.PI * 1.5)
    g.stroke()
    g.beginPath(); g.moveTo(X(gx - s * 6), Z(-gw)); g.lineTo(X(gx - s * 6), Z(gw)); g.stroke()
    // punto de penalti (6 m) y segundo penalti (10 m)
    g.beginPath(); g.arc(X(gx - s * 6), Z(0), 0.14 * PX, 0, Math.PI * 2); g.fill()
    g.beginPath(); g.arc(X(gx - s * 10), Z(0), 0.14 * PX, 0, Math.PI * 2); g.fill()
    // arcos de esquina (25 cm)
    for (const zc of [-10, 10]) {
      g.beginPath()
      const a0 = s < 0 ? (zc < 0 ? 0 : -Math.PI / 2) : (zc < 0 ? Math.PI / 2 : Math.PI)
      g.arc(X(gx), Z(zc), 0.25 * PX, a0, a0 + Math.PI / 2)
      g.stroke()
    }
  }
  const t = new THREE.CanvasTexture(c)
  t.anisotropy = 8
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function numberTexture(number, bg, fg) {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')
  g.fillStyle = bg
  g.beginPath(); g.arc(64, 64, 58, 0, Math.PI * 2); g.fill()
  g.lineWidth = 7
  g.strokeStyle = '#ffffff'
  g.stroke()
  if (number != null && number !== '') {
    g.fillStyle = fg
    g.font = '800 70px Inter, Arial, sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(String(number), 64, 70)
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function textPlane(text, w, h) {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = Math.round(512 * (h / w))
  const g = c.getContext('2d')
  g.fillStyle = 'rgba(255,255,255,0.85)'
  g.font = '700 70px Inter, Arial, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(text, c.width / 2, c.height / 2)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }))
  m.rotation.x = -Math.PI / 2
  return m
}

function ballTexture() {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 128
  const g = c.getContext('2d')
  g.fillStyle = '#f5f5f5'
  g.fillRect(0, 0, 256, 128)
  g.fillStyle = '#222'
  for (let i = 0; i < 12; i++) {
    const x = (i % 6) * 44 + 18 + (i > 5 ? 22 : 0)
    const y = i > 5 ? 90 : 36
    g.beginPath()
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 - Math.PI / 2
      g.lineTo(x + Math.cos(a) * 13, y + Math.sin(a) * 13)
    }
    g.closePath(); g.fill()
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

// ---------- figuras humanas ----------

// Variedad de piel y pelo, fija para cada pieza (mismo dorsal = misma persona al recargar)
const SKINS = ['#f1c7a3', '#e0ac82', '#c68c63', '#8d5a3b']
const HAIRS = ['#1b1511', '#3a271a', '#6b4a2b', '#c9a24b', '#2a2a2e']
function hashOf(s) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return h
}

// Extremidad colgando de su pivote: la geometria se desplaza para que el origen quede en la articulacion de arriba
function limb(r1, r2, len, mat) {
  const geo = new THREE.CapsuleGeometry((r1 + r2) / 2, len, 6, 12)
  geo.translate(0, -(len / 2 + (r1 + r2) / 2), 0)
  const m = new THREE.Mesh(geo, mat)
  m.castShadow = true
  return m
}

function backNumberTexture(number, color) {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')
  if (number != null && number !== '') {
    g.fillStyle = color
    g.font = '800 96px Inter, Arial, sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(String(number), 64, 70)
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

// Jugador de unos 1,75 m: pelvis y pantalon corto, torso con camiseta y dorsal en la espalda, cuello, cabeza con pelo y cara,
// brazos (hombro + codo) y piernas (cadera + rodilla) articulados para poder animar la carrera.
function buildHumanoid(piece, team) {
  const id = String(piece.id)
  const skin = new THREE.MeshStandardMaterial({ color: SKINS[hashOf(id) % SKINS.length], roughness: 0.75 })
  const hairMat = new THREE.MeshStandardMaterial({ color: HAIRS[hashOf(id + 'h') % HAIRS.length], roughness: 0.9 })
  const gk = piece.kind === 'gk'
  const shirtColor = gk ? team.gk : team.color
  const shirt = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.62 })
  const trim = new THREE.MeshStandardMaterial({ color: darker(shirtColor, 0.55), roughness: 0.65 })
  const shortsColor = gk ? '#20232b' : team.shorts || '#f4f4f4'
  const shorts = new THREE.MeshStandardMaterial({ color: shortsColor, roughness: 0.7 })
  const sock = new THREE.MeshStandardMaterial({ color: gk ? '#20232b' : shirtColor, roughness: 0.75 })
  const boot = new THREE.MeshStandardMaterial({ color: '#15161a', roughness: 0.5 })
  const glove = new THREE.MeshStandardMaterial({ color: gk ? '#f5f7fa' : SKINS[hashOf(id) % SKINS.length], roughness: 0.6 })

  const root = new THREE.Group()
  root.userData.pieceId = piece.id
  const rig = {}
  const add = (parent, mesh) => { mesh.castShadow = true; parent.add(mesh); return mesh }

  const HIP_Y = 0.93
  // pelvis / pantalon corto
  const pelvis = add(root, new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.08, 4, 12), shorts))
  pelvis.scale.set(1.3, 1, 0.82)
  pelvis.position.y = HIP_Y + 0.02

  // piernas
  for (const side of [-1, 1]) {
    const hip = new THREE.Group()
    hip.position.set(side * 0.092, HIP_Y, 0)
    const thigh = add(hip, limb(0.078, 0.066, 0.3, skin))
    const shortLeg = add(hip, new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.112, 0.24, 14), shorts))
    shortLeg.position.y = -0.12
    const knee = new THREE.Group()
    knee.position.y = -0.46
    const shin = add(knee, limb(0.058, 0.05, 0.3, sock))
    const foot = add(knee, new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.07, 0.27), boot))
    foot.position.set(0, -0.395, 0.06)
    hip.add(knee)
    root.add(hip)
    rig[side < 0 ? 'hipL' : 'hipR'] = hip
    rig[side < 0 ? 'kneeL' : 'kneeR'] = knee
  }

  // torso
  const torso = add(root, new THREE.Mesh(new THREE.CapsuleGeometry(0.135, 0.24, 6, 14), shirt))
  torso.scale.set(1.38, 1, 0.8)
  torso.position.y = 1.19
  const hem = add(root, new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.185, 0.04, 16), trim))
  hem.scale.set(1, 1, 0.78)
  hem.position.y = 1.0
  // dorsal en la espalda
  const back = new THREE.Mesh(new THREE.PlaneGeometry(0.27, 0.27), new THREE.MeshBasicMaterial({ map: backNumberTexture(piece.number, team.numberColor), transparent: true, polygonOffset: true, polygonOffsetFactor: -2 }))
  back.position.set(0, 1.22, -0.118)
  back.rotation.y = Math.PI
  root.add(back)

  // cuello y cabeza
  const neck = add(root, new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.055, 0.09, 12), skin))
  neck.position.y = 1.46
  const head = new THREE.Group()
  head.position.y = 1.595
  const skull = add(head, new THREE.Mesh(new THREE.SphereGeometry(0.105, 24, 18), skin))
  skull.scale.set(0.92, 1.1, 1)
  const hair = add(head, new THREE.Mesh(new THREE.SphereGeometry(0.109, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat))
  hair.scale.set(0.94, 1.12, 1.02)
  hair.rotation.x = -0.28 // el pelo cae un poco por detras
  const eyeMat = new THREE.MeshBasicMaterial({ color: '#1b1b1f' })
  for (const ex of [-0.037, 0.037]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0125, 8, 8), eyeMat)
    eye.position.set(ex, 0.012, 0.096)
    head.add(eye)
  }
  const nose = add(head, new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 8), skin))
  nose.position.set(0, -0.018, 0.105)
  root.add(head)

  // brazos
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group()
    shoulder.position.set(side * 0.215, 1.385, 0)
    shoulder.rotation.z = side * 0.09
    add(shoulder, limb(0.05, 0.043, 0.2, gk ? shirt : skin))
    const sleeve = add(shoulder, new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.064, 0.15, 12), shirt))
    sleeve.position.y = -0.1
    const elbow = new THREE.Group()
    elbow.position.y = -0.3
    add(elbow, limb(0.043, 0.036, 0.2, gk ? shirt : skin))
    const hand = add(elbow, new THREE.Mesh(new THREE.SphereGeometry(gk ? 0.058 : 0.045, 12, 10), glove))
    hand.position.y = -0.285
    shoulder.add(elbow)
    root.add(shoulder)
    rig[side < 0 ? 'shoulderL' : 'shoulderR'] = shoulder
    rig[side < 0 ? 'elbowL' : 'elbowR'] = elbow
  }
  root.userData.rig = rig
  return root
}

// Pose de carrera segun la fase (radianes) y la intensidad (0 parado - 1 a tope)
export function poseRig(rig, phase, amount) {
  if (!rig) return
  const a = Math.min(1, Math.max(0, amount))
  const s = Math.sin(phase)
  const c = Math.cos(phase)
  const swing = 0.85 * a
  rig.hipL.rotation.x = s * swing
  rig.hipR.rotation.x = -s * swing
  // la rodilla se dobla cuando la pierna va hacia atras
  rig.kneeL.rotation.x = Math.max(0, -c) * 1.0 * a + 0.04
  rig.kneeR.rotation.x = Math.max(0, c) * 1.0 * a + 0.04
  rig.shoulderL.rotation.x = -s * swing * 0.9
  rig.shoulderR.rotation.x = s * swing * 0.9
  rig.elbowL.rotation.x = -0.25 - 0.8 * a
  rig.elbowR.rotation.x = -0.25 - 0.8 * a
}

function buildPiece(piece, team) {
  const group = new THREE.Group()
  group.userData.pieceId = piece.id
  const add = (mesh) => { mesh.castShadow = true; mesh.userData.pieceId = piece.id; group.add(mesh); return mesh }
  if (piece.kind === 'ball') {
    const m = add(new THREE.Mesh(new THREE.SphereGeometry(0.3, 28, 20), new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.5 })))
    m.position.y = 0.3
  } else if (piece.kind === 'cone') {
    const m = add(new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.7, 24), new THREE.MeshStandardMaterial({ color: '#ff8a3d', roughness: 0.6 })))
    m.position.y = 0.35
  } else {
    const shirtColor = piece.kind === 'gk' ? team.gk : team.color
    const body = buildHumanoid(piece, team)
    body.traverse((n) => { n.userData.pieceId = piece.id })
    group.add(body)
    group.userData.rig = body.userData.rig
    // aro del color del equipo en el suelo (se lee desde cualquier camara) y dorsal sobre la cabeza
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.44, 0.54, 40), new THREE.MeshBasicMaterial({ color: shirtColor, transparent: true, opacity: 0.95, side: THREE.DoubleSide }))
    ring.rotation.x = -Math.PI / 2
    ring.position.y = 0.025
    ring.userData.pieceId = piece.id
    group.add(ring)
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: numberTexture(piece.number, shirtColor, team.numberColor), depthTest: false, transparent: true }))
    sprite.scale.set(0.62, 0.62, 1)
    sprite.position.y = 2.12
    sprite.renderOrder = 10
    sprite.userData.pieceId = piece.id
    group.add(sprite)
    poseRig(group.userData.rig, 0, 0)
  }
  // anillo de seleccion
  const sel = new THREE.Mesh(new THREE.RingGeometry(0.66, 0.78, 48), new THREE.MeshBasicMaterial({ color: '#45e9ad', transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false }))
  sel.rotation.x = -Math.PI / 2
  sel.position.y = 0.035
  sel.visible = false
  sel.name = 'selection'
  group.add(sel)
  group.scale.setScalar(piece.kind === 'ball' ? 1 : PIECE_SCALE)
  return group
}

function disposeObject(o) {
  o.traverse((n) => {
    if (n.geometry) n.geometry.dispose()
    if (n.material) {
      const ms = Array.isArray(n.material) ? n.material : [n.material]
      for (const m of ms) { m.map?.dispose?.(); m.dispose() }
    }
  })
}

// Flecha plana sobre el suelo: cuerpo (continuo o a trazos) + punta triangular
function floorArrow(from, to, color, { dashed = false, width = 0.3, y = 0.04 } = {}) {
  const group = new THREE.Group()
  const dx = to.x - from.x
  const dz = to.z - from.z
  const len = Math.hypot(dx, dz)
  if (len < 0.2) return group
  const ux = dx / len
  const uz = dz / len
  const headLen = Math.min(1.5, len * 0.4)
  const bodyLen = len - headLen
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })
  const seg = (a, b) => {
    const l = b - a
    const m = new THREE.Mesh(new THREE.PlaneGeometry(l, width), mat)
    m.rotation.x = -Math.PI / 2
    m.rotation.z = -Math.atan2(uz, ux) // alinea el eje x local con la direccion
    const mid = a + l / 2
    m.position.set(from.x + ux * mid, y, from.z + uz * mid)
    group.add(m)
  }
  if (dashed) {
    for (let d = 0; d < bodyLen - 0.05; d += 0.9) seg(d, Math.min(bodyLen, d + 0.55))
  } else seg(0, bodyLen)
  const tri = new THREE.Shape()
  tri.moveTo(0, -width * 1.8)
  tri.lineTo(headLen, 0)
  tri.lineTo(0, width * 1.8)
  tri.closePath()
  const head = new THREE.Mesh(new THREE.ShapeGeometry(tri), mat)
  head.rotation.x = -Math.PI / 2
  head.rotation.z = -Math.atan2(uz, ux)
  head.position.set(from.x + ux * bodyLen, y, from.z + uz * bodyLen)
  group.add(head)
  return group
}

// ============================================================================

export class TacticsScene {
  constructor(container, handlers = {}) {
    this.container = container
    this.h = handlers
    this.pieces = new Map() // id -> { group, sig }
    this.tool = 'move' // 'move' | 'arrow-player' | 'arrow-ball'
    this.selectedId = null
    this.drag = null
    this.arrowDraft = null
    this.disposed = false
    this.camTween = null

    const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    r.shadowMap.enabled = true
    r.shadowMap.type = THREE.PCFSoftShadowMap
    r.outputColorSpace = THREE.SRGBColorSpace
    container.appendChild(r.domElement)
    r.domElement.style.display = 'block'
    r.domElement.style.touchAction = 'none'
    this.renderer = r

    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#0e1014')
    this.scene = scene
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.5, 300)
    this.setView('tribuna', false)

    this.controls = new OrbitControls(this.camera, r.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.1
    this.controls.maxPolarAngle = Math.PI / 2.02 // no se puede pasar por debajo del suelo
    this.controls.minDistance = 6
    this.controls.maxDistance = 90
    this.controls.screenSpacePanning = false
    this.controls.target.set(...CAMERA_PRESETS.tribuna.target)

    // luces
    scene.add(new THREE.HemisphereLight('#dfe9ff', '#2a3040', 0.75))
    const sun = new THREE.DirectionalLight('#ffffff', 1.5)
    sun.position.set(-14, 34, 18)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    const sc = sun.shadow.camera
    sc.left = -30; sc.right = 30; sc.top = 20; sc.bottom = -20; sc.near = 5; sc.far = 90
    sun.shadow.bias = -0.0004
    scene.add(sun)

    this.buildCourt()
    this.arrowsGroup = new THREE.Group()
    this.trailsGroup = new THREE.Group()
    this.draftGroup = new THREE.Group()
    scene.add(this.arrowsGroup, this.trailsGroup, this.draftGroup)

    this.raycaster = new THREE.Raycaster()
    this.floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
    this.onDown = (e) => this.pointerDown(e)
    this.onMove = (e) => this.pointerMove(e)
    this.onUp = (e) => this.pointerUp(e)
    r.domElement.addEventListener('pointerdown', this.onDown)
    r.domElement.addEventListener('pointermove', this.onMove)
    r.domElement.addEventListener('pointerup', this.onUp)
    r.domElement.addEventListener('pointercancel', this.onUp)

    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(container)
    this.resize()
    this.loop = this.loop.bind(this)
    this.raf = requestAnimationFrame(this.loop)
  }

  buildCourt() {
    const s = this.scene
    // alrededor de la pista: suelo oscuro
    const out = new THREE.Mesh(new THREE.PlaneGeometry(COURT.length + 18, COURT.width + 14), new THREE.MeshStandardMaterial({ color: '#171a21', roughness: 1 }))
    out.rotation.x = -Math.PI / 2
    out.position.y = -0.02
    out.receiveShadow = true
    s.add(out)
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(COURT.length, COURT.width), new THREE.MeshStandardMaterial({ map: courtTexture(), roughness: 0.85 }))
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    floor.name = 'floor'
    s.add(floor)
    this.floor = floor
    // porterias (3 x 2 m) con red
    const post = new THREE.MeshStandardMaterial({ color: '#f4f6fa', roughness: 0.4 })
    const net = new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.35 })
    for (const sgn of [-1, 1]) {
      const g = new THREE.Group()
      const gw = COURT.goalWidth
      const gh = COURT.goalHeight
      const tube = (len, rot, pos) => {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, len, 12), post)
        m.castShadow = true
        m.position.set(...pos)
        if (rot === 'z') m.rotation.x = Math.PI / 2
        if (rot === 'x') m.rotation.z = Math.PI / 2
        g.add(m)
      }
      tube(gh, null, [0, gh / 2, -gw / 2]); tube(gh, null, [0, gh / 2, gw / 2]); tube(gw, 'z', [0, gh, 0])
      const depth = 1
      const pts = []
      const box = [[0, 0, -gw / 2], [0, gh, -gw / 2], [0, gh, gw / 2], [0, 0, gw / 2]]
      for (let i = 0; i < 4; i++) { // red: contorno trasero y union con el frente
        const a = box[i]
        const b = box[(i + 1) % 4]
        pts.push(new THREE.Vector3(...a), new THREE.Vector3(...b))
        pts.push(new THREE.Vector3(a[0] + sgn * depth, a[1] * 0.0 + (a[1] > 0 ? gh * 0.85 : 0), a[2] * 0.95), new THREE.Vector3(b[0] + sgn * depth, b[1] * 0.0 + (b[1] > 0 ? gh * 0.85 : 0), b[2] * 0.95))
        pts.push(new THREE.Vector3(...a), new THREE.Vector3(a[0] + sgn * depth, a[1] * 0.0 + (a[1] > 0 ? gh * 0.85 : 0), a[2] * 0.95))
      }
      g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), net))
      g.position.x = sgn * (COURT.length / 2)
      s.add(g)
    }
    // zonas del modelo de juego (ocultas por defecto)
    this.zonesGroup = new THREE.Group()
    this.zonesGroup.visible = false
    const colors = ['#45e9ad', '#ffd400', '#e3241a']
    ZONES.forEach((z, i) => {
      const w = z.to - z.from
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, COURT.width), new THREE.MeshBasicMaterial({ color: colors[i], transparent: true, opacity: 0.14, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }))
      m.rotation.x = -Math.PI / 2
      m.position.set(-COURT.length / 2 + z.from + w / 2, 0.012, 0)
      this.zonesGroup.add(m)
      const label = textPlane(z.label, 5, 1.2)
      label.position.set(-COURT.length / 2 + z.from + w / 2, 0.02, COURT.width / 2 - 1.1)
      this.zonesGroup.add(label)
    })
    s.add(this.zonesGroup)
  }

  setZonesVisible(v) { this.zonesGroup.visible = !!v }

  // ---------- datos ----------
  setBoard(board) {
    const alive = new Set()
    for (const p of board.pieces) {
      alive.add(p.id)
      const team = board.teams[p.team] || board.teams.a
      const sig = `${p.kind}|${p.team}|${p.number}|${team.color}|${team.gk}|${team.numberColor}|${team.shorts}`
      const cur = this.pieces.get(p.id)
      if (!cur || cur.sig !== sig) {
        if (cur) { this.scene.remove(cur.group); disposeObject(cur.group) }
        const group = buildPiece(p, team)
        group.position.set(p.x, 0, p.z)
        group.rotation.y = p.rot || 0
        this.scene.add(group)
        this.pieces.set(p.id, { group, sig, phase: Math.random() * 6, amount: 0, last: null })
      }
    }
    for (const [id, v] of [...this.pieces]) {
      if (!alive.has(id)) { this.scene.remove(v.group); disposeObject(v.group); this.pieces.delete(id) }
    }
    this.applySelection()
  }

  // pos: { [id]: { x, z, rot? } }
  setPositions(pos) {
    for (const [id, p] of Object.entries(pos)) {
      const v = this.pieces.get(id)
      if (!v) continue
      v.group.position.set(p.x, 0, p.z)
      if (p.rot !== undefined) v.group.rotation.y = p.rot
    }
  }

  setSelected(id) { this.selectedId = id; this.applySelection() }
  applySelection() {
    for (const [id, v] of this.pieces) {
      const ring = v.group.getObjectByName('selection')
      if (ring) ring.visible = id === this.selectedId
    }
  }

  setTool(tool) { this.tool = tool; this.renderer.domElement.style.cursor = tool === 'move' ? 'grab' : 'crosshair' }

  rebuildGroup(group, list) {
    for (const c of [...group.children]) { group.remove(c); disposeObject(c) }
    for (const o of list) group.add(o)
  }

  // arrows: flechas dibujadas a mano
  setArrows(arrows) {
    this.rebuildGroup(this.arrowsGroup, arrows.map((a) => floorArrow(a.from, a.to, ARROW_KINDS[a.kind]?.color || '#fff', { dashed: false, width: 0.3 })))
  }

  // moves: trayectorias deducidas de los fotogramas (jugadores a trazos, balon continuo)
  setTrails(moves) {
    this.rebuildGroup(this.trailsGroup, moves.map((m) => floorArrow(m.from, m.to, m.kind === 'ball' ? '#ffd400' : '#ffffff', { dashed: m.kind !== 'ball', width: m.kind === 'ball' ? 0.26 : 0.22, y: 0.05 })))
  }

  // ---------- camara ----------
  setView(name, animate = true) {
    const p0 = CAMERA_PRESETS[name]
    if (!p0) return
    // en un lienzo estrecho / alto la camara se aleja para que la pista siga entrando entera
    const k = Math.max(1, 1.75 / Math.max(0.3, this.camera.aspect))
    const p = { pos: p0.pos.map((v, i) => p0.target[i] + (v - p0.target[i]) * k), target: p0.target }
    if (!animate || !this.controls) {
      this.camera.position.set(...p.pos)
      this.camera.lookAt(...p.target)
      return
    }
    this.camTween = {
      t0: performance.now(), dur: 650,
      fromPos: this.camera.position.clone(), toPos: new THREE.Vector3(...p.pos),
      fromTarget: this.controls.target.clone(), toTarget: new THREE.Vector3(...p.target),
    }
  }

  // ---------- gestos ----------
  ndc(e) {
    const r = this.renderer.domElement.getBoundingClientRect()
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
  }

  floorPoint(e) {
    this.raycaster.setFromCamera(this.ndc(e), this.camera)
    const p = new THREE.Vector3()
    return this.raycaster.ray.intersectPlane(this.floorPlane, p) ? p : null
  }

  pickPiece(e) {
    this.raycaster.setFromCamera(this.ndc(e), this.camera)
    const targets = []
    for (const v of this.pieces.values()) targets.push(v.group)
    const hits = this.raycaster.intersectObjects(targets, true).filter((h) => h.object.userData.pieceId && h.object.name !== 'selection')
    return hits.length ? hits[0].object.userData.pieceId : null
  }

  pointerDown(e) {
    if (e.button !== 0) return
    if (this.tool === 'move') {
      const id = this.pickPiece(e)
      if (id) {
        const fp = this.floorPoint(e)
        const g = this.pieces.get(id).group
        this.drag = { id, dx: fp ? g.position.x - fp.x : 0, dz: fp ? g.position.z - fp.z : 0, moved: false }
        this.controls.enabled = false
        this.renderer.domElement.setPointerCapture(e.pointerId)
        this.renderer.domElement.style.cursor = 'grabbing'
        this.setSelected(id)
        this.h.onSelect?.(id)
      } else {
        this.setSelected(null)
        this.h.onSelect?.(null)
      }
      return
    }
    // herramientas de flecha: se arrastra sobre el suelo
    const fp = this.floorPoint(e)
    if (!fp) return
    this.controls.enabled = false
    this.renderer.domElement.setPointerCapture(e.pointerId)
    this.arrowDraft = { from: { x: fp.x, z: fp.z }, to: { x: fp.x, z: fp.z } }
  }

  pointerMove(e) {
    if (this.drag) {
      const fp = this.floorPoint(e)
      if (!fp) return
      const c = clampToCourt(fp.x + this.drag.dx, fp.z + this.drag.dz)
      const v = this.pieces.get(this.drag.id)
      v.group.position.set(c.x, 0, c.z)
      this.drag.moved = true
      this.drag.last = c
      this.h.onDrag?.(this.drag.id, c.x, c.z)
    } else if (this.arrowDraft) {
      const fp = this.floorPoint(e)
      if (!fp) return
      this.arrowDraft.to = { x: fp.x, z: fp.z }
      this.rebuildGroup(this.draftGroup, [floorArrow(this.arrowDraft.from, this.arrowDraft.to, this.tool === 'arrow-ball' ? '#ffd400' : '#ffffff', { width: 0.3 })])
    } else if (this.tool === 'move') {
      this.renderer.domElement.style.cursor = this.pickPiece(e) ? 'grab' : 'default'
    }
  }

  pointerUp(e) {
    try { this.renderer.domElement.releasePointerCapture(e.pointerId) } catch { /* ya liberado */ }
    if (this.drag) {
      const d = this.drag
      this.drag = null
      this.controls.enabled = true
      this.renderer.domElement.style.cursor = 'grab'
      if (d.moved && d.last) this.h.onMovePiece?.(d.id, d.last.x, d.last.z)
    } else if (this.arrowDraft) {
      const a = this.arrowDraft
      this.arrowDraft = null
      this.controls.enabled = true
      this.rebuildGroup(this.draftGroup, [])
      this.h.onArrow?.(this.tool === 'arrow-ball' ? 'ball' : 'player', a.from, a.to)
    }
  }

  // ---------- ciclo ----------
  resize() {
    const w = Math.max(1, this.container.clientWidth)
    const h = Math.max(1, this.container.clientHeight)
    this.renderer.setSize(w, h, false)
    this.renderer.domElement.style.width = '100%'
    this.renderer.domElement.style.height = '100%'
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  loop() {
    if (this.disposed) return
    if (this.camTween) {
      const k = Math.min(1, (performance.now() - this.camTween.t0) / this.camTween.dur)
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2
      this.camera.position.lerpVectors(this.camTween.fromPos, this.camTween.toPos, e)
      this.controls.target.lerpVectors(this.camTween.fromTarget, this.camTween.toTarget, e)
      if (k >= 1) this.camTween = null
    }
    this.animatePieces()
    this.controls.update()
    this.renderer.render(this.scene, this.camera)
    this.raf = requestAnimationFrame(this.loop)
  }

  // Carrera: las piernas y brazos se mueven segun la velocidad real de cada figura (al arrastrarla, al reproducir
  // la animacion o al mover la barra de tiempo), y la figura se orienta hacia donde se desplaza.
  animatePieces() {
    const now = performance.now()
    const dt = Math.min(0.1, (now - (this.lastT || now)) / 1000)
    this.lastT = now
    if (dt <= 0) return
    for (const v of this.pieces.values()) {
      const rig = v.group.userData.rig
      if (!rig) continue
      const p = v.group.position
      if (!v.last) v.last = p.clone()
      const dx = p.x - v.last.x
      const dz = p.z - v.last.z
      v.last.copy(p)
      const speed = Math.min(12, Math.hypot(dx, dz) / dt)
      v.amount += (Math.min(1, speed / 3.2) - v.amount) * Math.min(1, dt * 9)
      if (v.amount > 0.03) v.phase += dt * (5 + 2.0 * speed)
      poseRig(rig, v.phase, v.amount)
      if (speed > 0.5 && speed < 11) {
        const target = Math.atan2(dx, dz)
        let d = target - v.group.rotation.y
        d = Math.atan2(Math.sin(d), Math.cos(d))
        v.group.rotation.y += d * Math.min(1, dt * 12)
      }
    }
  }

  // PNG de lo que se ve ahora mismo
  snapshot() {
    this.renderer.render(this.scene, this.camera)
    return new Promise((resolve) => this.renderer.domElement.toBlob((b) => resolve(b), 'image/png'))
  }

  get canvas() { return this.renderer.domElement }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.raf)
    this.ro.disconnect()
    const el = this.renderer.domElement
    el.removeEventListener('pointerdown', this.onDown)
    el.removeEventListener('pointermove', this.onMove)
    el.removeEventListener('pointerup', this.onUp)
    el.removeEventListener('pointercancel', this.onUp)
    this.controls.dispose()
    this.scene.traverse((n) => {
      if (n.geometry) n.geometry.dispose()
      if (n.material) { const ms = Array.isArray(n.material) ? n.material : [n.material]; for (const m of ms) { m.map?.dispose?.(); m.dispose() } }
    })
    this.renderer.dispose()
    el.remove()
  }
}
