// Muñeco articulado 2D (vista frontal): esqueleto con articulaciones movibles y cinematica directa.
// Logica pura (sin DOM). Origen = centro de la cadera, y hacia abajo (como SVG), medidas en metros.
//
// Convencion de angulos (radianes):
//   torso  = inclinacion del tronco hacia +x (0 = de pie, +90° = tumbado hacia la derecha)
//   head   = giro de la cabeza respecto al tronco
//   ua*/fa* (brazo / antebrazo), th*/sh*/ft* (muslo / pierna / pie): angulo RELATIVO al segmento anterior,
//   positivo = se ABRE hacia fuera del cuerpo (en ambos lados); 0 = colgando en linea con el segmento anterior.
//   Lado L = izquierda de la pantalla (x < 0), lado R = derecha.

export const RIG = {
  torso: 0.52, neck: 0.07, headR: 0.115,
  shoulderHalf: 0.2, shoulderDrop: 0.05, hipHalf: 0.085,
  upperArm: 0.3, foreArm: 0.27, hand: 0.075,
  thigh: 0.44, shin: 0.43, foot: 0.17,
}

export const ANGLE_KEYS = ['torso', 'head', 'uaL', 'faL', 'uaR', 'faR', 'thL', 'shL', 'ftL', 'thR', 'shR', 'ftR']
const SIDE = { L: -1, R: 1 }
const deg = (d) => (d * Math.PI) / 180
const down = (a) => ({ x: Math.sin(a), y: Math.cos(a) })
const add = (p, d, len) => ({ x: p.x + d.x * len, y: p.y + d.y * len })
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a))

export const DEFAULT_POSE = {
  torso: 0, head: 0, uaL: deg(14), faL: deg(10), uaR: deg(14), faR: deg(10),
  thL: deg(5), shL: 0, ftL: deg(35), thR: deg(5), shR: 0, ftR: deg(35),
}

// Posiciones de todas las articulaciones para una pose (coordenadas locales, origen en la cadera)
export function computeJoints(pose) {
  const p = { ...DEFAULT_POSE, ...pose }
  const tau = p.torso
  const hip = { x: 0, y: 0 }
  const up = { x: Math.sin(tau), y: -Math.cos(tau) }
  const perp = { x: Math.cos(tau), y: Math.sin(tau) }
  const a0 = -tau // direccion "hacia abajo" del tronco
  const neckBase = add(hip, up, RIG.torso)
  const headA = tau + p.head
  const headDir = { x: Math.sin(headA), y: -Math.cos(headA) }
  const headCenter = add(neckBase, headDir, RIG.neck + RIG.headR)
  const out = { hip, neckBase, headCenter, headDir }
  for (const [side, s] of Object.entries(SIDE)) {
    const shoulder = add(add(hip, up, RIG.torso - RIG.shoulderDrop), perp, s * RIG.shoulderHalf)
    const ua = a0 + s * p[`ua${side}`]
    const elbow = add(shoulder, down(ua), RIG.upperArm)
    const fa = ua + s * p[`fa${side}`]
    const wrist = add(elbow, down(fa), RIG.foreArm)
    const hand = add(wrist, down(fa), RIG.hand)
    const hipJ = add(hip, perp, s * RIG.hipHalf)
    const th = a0 + s * p[`th${side}`]
    const knee = add(hipJ, down(th), RIG.thigh)
    const sh = th + s * p[`sh${side}`]
    const ankle = add(knee, down(sh), RIG.shin)
    const ft = sh + s * p[`ft${side}`]
    const toe = add(ankle, down(ft), RIG.foot)
    out[side] = { shoulder, elbow, wrist, hand, hipJ, knee, ankle, toe, angles: { ua, fa, th, sh, ft } }
  }
  return out
}

// Manijas que se arrastran: cada una esta al final de un segmento y gira ese segmento
export const HANDLES = [
  { id: 'torso', label: 'Tronco' },
  { id: 'head', label: 'Cabeza' },
  { id: 'elbowL', label: 'Codo izq.' }, { id: 'wristL', label: 'Muñeca izq.' },
  { id: 'elbowR', label: 'Codo der.' }, { id: 'wristR', label: 'Muñeca der.' },
  { id: 'kneeL', label: 'Rodilla izq.' }, { id: 'ankleL', label: 'Tobillo izq.' }, { id: 'toeL', label: 'Pie izq.' },
  { id: 'kneeR', label: 'Rodilla der.' }, { id: 'ankleR', label: 'Tobillo der.' }, { id: 'toeR', label: 'Pie der.' },
]

export function handlePositions(pose) {
  const j = computeJoints(pose)
  return {
    torso: j.neckBase, head: j.headCenter,
    elbowL: j.L.elbow, wristL: j.L.hand, elbowR: j.R.elbow, wristR: j.R.hand,
    kneeL: j.L.knee, ankleL: j.L.ankle, toeL: j.L.toe, kneeR: j.R.knee, ankleR: j.R.ankle, toeR: j.R.toe,
  }
}

// Nueva pose al arrastrar la manija `id` hasta el punto `pt` (coordenadas locales). Solo cambia el angulo de su segmento.
export function solveHandle(pose, id, pt) {
  const p = { ...DEFAULT_POSE, ...pose }
  const j = computeJoints(p)
  const angleDown = (from) => Math.atan2(pt.x - from.x, pt.y - from.y)
  const angleUp = (from) => Math.atan2(pt.x - from.x, -(pt.y - from.y))
  if (id === 'torso') return { ...p, torso: wrapAngle(angleUp(j.hip)) }
  if (id === 'head') return { ...p, head: wrapAngle(angleUp(j.neckBase) - p.torso) }
  const m = /^(elbow|wrist|knee|ankle|toe)([LR])$/.exec(id)
  if (!m) return p
  const [, part, side] = m
  const s = SIDE[side]
  const a = j[side].angles
  const next = { ...p }
  if (part === 'elbow') next[`ua${side}`] = wrapAngle((angleDown(j[side].shoulder) - -p.torso) * s)
  else if (part === 'wrist') next[`fa${side}`] = wrapAngle((angleDown(j[side].elbow) - a.ua) * s)
  else if (part === 'knee') next[`th${side}`] = wrapAngle((angleDown(j[side].hipJ) - -p.torso) * s)
  else if (part === 'ankle') next[`sh${side}`] = wrapAngle((angleDown(j[side].knee) - a.th) * s)
  else next[`ft${side}`] = wrapAngle((angleDown(j[side].ankle) - a.sh) * s)
  return next
}

// Limites de movimiento razonables para que no se doblen al reves
export const LIMITS = {
  head: [-deg(70), deg(70)],
  ua: [-deg(20), deg(180)], fa: [-deg(5), deg(160)],
  th: [-deg(45), deg(110)], sh: [-deg(150), deg(5)], ft: [-deg(20), deg(110)],
}
export function clampPose(pose) {
  const out = { ...pose }
  out.head = Math.min(LIMITS.head[1], Math.max(LIMITS.head[0], out.head))
  for (const side of ['L', 'R']) {
    out[`ua${side}`] = Math.min(LIMITS.ua[1], Math.max(LIMITS.ua[0], out[`ua${side}`]))
    out[`fa${side}`] = Math.min(LIMITS.fa[1], Math.max(LIMITS.fa[0], out[`fa${side}`]))
    out[`th${side}`] = Math.min(LIMITS.th[1], Math.max(LIMITS.th[0], out[`th${side}`]))
    out[`sh${side}`] = Math.min(LIMITS.sh[1], Math.max(LIMITS.sh[0], out[`sh${side}`]))
    out[`ft${side}`] = Math.min(LIMITS.ft[1], Math.max(LIMITS.ft[0], out[`ft${side}`]))
  }
  return out
}

// Espejo izquierda <-> derecha (y el tronco se inclina al otro lado)
export function mirrorPose(pose) {
  const p = { ...DEFAULT_POSE, ...pose }
  const out = { ...p, torso: -p.torso, head: -p.head }
  for (const k of ['ua', 'fa', 'th', 'sh', 'ft']) { out[`${k}L`] = p[`${k}R`]; out[`${k}R`] = p[`${k}L`] }
  return out
}

// Mezcla de dos poses (para secuencias)
export function lerpPose(a, b, t) {
  const A = { ...DEFAULT_POSE, ...a }
  const B = { ...DEFAULT_POSE, ...b }
  const out = {}
  for (const k of ANGLE_KEYS) out[k] = A[k] + (B[k] - A[k]) * t
  return out
}

// Rectangulo que ocupa el muñeco (para centrarlo / exportar)
export function poseBounds(pose) {
  const j = computeJoints(pose)
  const pts = [j.hip, j.neckBase, j.headCenter]
  for (const s of ['L', 'R']) pts.push(j[s].elbow, j[s].hand, j[s].knee, j[s].ankle, j[s].toe)
  const xs = pts.map((q) => q.x)
  const ys = pts.map((q) => q.y)
  return { minX: Math.min(...xs) - 0.12, maxX: Math.max(...xs) + 0.12, minY: Math.min(...ys) - 0.2, maxY: Math.max(...ys) + 0.1 }
}

// ---------- poses de partida (genericas y editables) ----------
// No son jugadas ni tecnica validada por un entrenador de porteros: sirven de punto de partida para colocar al muñeco.
const D = deg
export const POSES = {
  neutral: { label: 'De pie', kind: 'player', pose: { ...DEFAULT_POSE } },
  carrera: { label: 'Corriendo', kind: 'player', pose: { torso: D(8), head: -D(8), uaL: D(30), faL: D(80), uaR: D(-10), faR: D(80), thL: D(40), shL: -D(70), ftL: D(20), thR: D(-20), shR: -D(10), ftR: D(30) } },
  disparo: { label: 'Disparo', kind: 'player', pose: { torso: -D(10), head: D(10), uaL: D(60), faL: D(20), uaR: D(35), faR: D(20), thL: D(5), shL: -D(8), ftL: D(15), thR: D(-35), shR: -D(75), ftR: D(40) } },
  gk_base: { label: 'Posición básica', kind: 'gk', pose: { torso: 0, head: 0, uaL: D(38), faL: D(125), uaR: D(38), faR: D(125), thL: D(20), shL: -D(14), ftL: D(40), thR: D(20), shR: -D(14), ftR: D(40) } },
  gk_abierto: { label: 'Cerrar el ángulo (abierto)', kind: 'gk', pose: { torso: 0, head: 0, uaL: D(105), faL: D(12), uaR: D(105), faR: D(12), thL: D(30), shL: -D(20), ftL: D(45), thR: D(30), shR: -D(20), ftR: D(45) } },
  gk_lateral: { label: 'Desplazamiento lateral', kind: 'gk', pose: { torso: D(5), head: -D(5), uaL: D(40), faL: D(120), uaR: D(40), faR: D(120), thL: D(-6), shL: D(2), ftL: D(30), thR: D(34), shR: -D(10), ftR: D(55) } },
  gk_blocaje: { label: 'Blocaje (manos arriba)', kind: 'gk', pose: { torso: 0, head: 0, uaL: D(150), faL: D(15), uaR: D(150), faR: D(15), thL: D(14), shL: -D(10), ftL: D(35), thR: D(14), shR: -D(10), ftR: D(35) } },
  gk_estirada_baja: { label: 'Estirada baja', kind: 'gk', pose: { torso: D(78), head: 0, uaL: D(165), faL: D(5), uaR: D(172), faR: D(2), thL: D(-30), shL: -D(25), ftL: D(30), thR: D(25), shR: -D(40), ftR: D(30) } },
  gk_estirada_alta: { label: 'Estirada alta', kind: 'gk', pose: { torso: D(48), head: 0, uaL: D(160), faL: D(8), uaR: D(172), faR: D(3), thL: D(-18), shL: -D(10), ftL: D(35), thR: D(20), shR: -D(30), ftR: D(35) } },
  gk_puños: { label: 'Despeje de puños', kind: 'gk', pose: { torso: 0, head: 0, uaL: D(120), faL: D(-5), uaR: D(135), faR: D(-5), thL: D(10), shL: -D(8), ftL: D(40), thR: D(10), shR: -D(8), ftR: D(40) } },
}
export const POSE_IDS = Object.keys(POSES)
