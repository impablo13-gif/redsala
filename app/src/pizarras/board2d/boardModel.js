// Modelo de las pizarras 2D (logica pura): fondos de pista, fichas, balon, marcas, flechas, zonas, textos y
// muñecos articulados. Las posiciones estan en METROS del fondo elegido (la pista mide 40 x 20, centro en 0,0;
// el fondo "portería de frente" usa su propio espacio: suelo en y = 0, y hacia abajo).

import { DEFAULT_POSE, POSES, clampPose, lerpPose } from './puppet.js'

const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
const round2 = (v) => Math.round(v * 100) / 100
const finite = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d)

// view = [x, y, ancho, alto] de la ventana visible, en metros
export const BACKGROUNDS = {
  pista: { label: 'Pista completa (azul)', view: [-22.5, -12, 45, 24], theme: 'azul', puppetScale: 2.3 },
  media: { label: 'Media pista (ataque)', view: [-2.5, -12, 25, 24], theme: 'azul', puppetScale: 2.3, goalSide: 1 },
  area: { label: 'Plano de portería · cenital derecha (área)', view: [7, -8.5, 14.5, 17], theme: 'azul', puppetScale: 1.8, goalSide: 1 },
  areaIzq: { label: 'Plano de portería · cenital izquierda (área)', view: [-21.5, -8.5, 14.5, 17], theme: 'azul', puppetScale: 1.8, goalSide: -1 },
  mediaIzq: { label: 'Media pista (ataque a portería izquierda)', view: [-22.5, -12, 25, 24], theme: 'azul', puppetScale: 2.3, goalSide: -1 },
  lateral: { label: 'Vista lateral (perfil de portería y área)', view: [-2.4, -3.4, 15.2, 4.4], theme: 'lateral', puppetScale: 1 },
  blanca: { label: 'Pista blanca (para imprimir)', view: [-22.5, -12, 45, 24], theme: 'blanca', puppetScale: 2.3 },
  porteria: { label: 'Plano de portería · frontal (3 × 2 m)', view: [-3.7, -2.9, 7.4, 3.9], theme: 'porteria', puppetScale: 1 },
}
export const BACKGROUND_IDS = Object.keys(BACKGROUNDS)

// El mismo editor sirve a dos pizarras distintas: «Pizarra 2D» (pista, tactica de campo) y «Pizarra Porteros» (plano de porteria).
export const BOARD_MODES = {
  '2d': { title: 'Pizarra 2D', backgrounds: ['pista', 'media', 'blanca'], defaultBg: 'pista' },
  porteros: { title: 'Pizarra Porteros', backgrounds: ['porteria', 'area', 'areaIzq', 'media', 'mediaIzq', 'lateral'], defaultBg: 'porteria' },
}
const GK_ONLY_BG = ['porteria', 'area', 'areaIzq', 'mediaIzq', 'lateral']
export const COURT = { length: 40, width: 20, goalWidth: 3, goalHeight: 2, areaRadius: 6, centerRadius: 3 }

// Cuadricula de zonas de tiro sobre el plano frontal de la porteria (3 m x 2 m)
export const GOAL_GRIDS = {
  none: { label: 'Sin cuadrícula', cols: 0, rows: 0 },
  '6': { label: '6 zonas (3 × 2)', cols: 3, rows: 2 },
  '9': { label: '9 zonas (3 × 3)', cols: 3, rows: 3 },
}

// Zonas de finalizacion: de donde sale el tiro, sobre las vistas de pista (area y media pista). Reparto geometrico generico
// (no es el catalogo del club): profundidad = distancia a la linea de fondo (el area llega a 6 m, 10 m = segundo penalti) y
// tres pasillos de la pista (los lados 3,5 m a cada lado del eje). Se numeran desde la linea de fondo hacia fuera y de arriba abajo.
export const FIN_LANES = [-10, -3.5, 3.5, 10]
export const FIN_GRIDS = {
  none: { label: 'Sin zonas', depths: [] },
  '6': { label: '6 zonas (3 pasillos × área / fuera del área)', depths: [0, 6, 14] },
  '9': { label: '9 zonas (3 pasillos × área / 6–10 m / más de 10 m)', depths: [0, 6, 10, 14] },
}
// Numero de zona (1..n) de un punto de la pista respecto a la porteria de goalX (+20 o -20), o null si queda fuera
export function finishingZone(point, grid, goalX) {
  const g = FIN_GRIDS[grid]
  if (!g || g.depths.length < 2 || !point) return null
  const d = goalX > 0 ? goalX - point.x : point.x - goalX
  let k = -1
  for (let i = 0; i < g.depths.length - 1; i++) if (d >= g.depths[i] && d < g.depths[i + 1]) k = i
  let l = -1
  for (let i = 0; i < 3; i++) if (point.y >= FIN_LANES[i] && point.y < FIN_LANES[i + 1] + (i === 2 ? 1e-9 : 0)) l = i
  return k < 0 || l < 0 ? null : k * 3 + l + 1
}
// Goles y paradas por zona de finalizacion, a partir de las marcas «gol» y «parada» del tablero
export function finishingStats(items, grid, goalX) {
  const g = FIN_GRIDS[grid]
  const n = g && g.depths.length > 1 ? (g.depths.length - 1) * 3 : 0
  const zones = Array.from({ length: n }, (_, i) => ({ n: i + 1, goals: 0, saves: 0 }))
  let outside = 0
  for (const it of items || []) {
    if (it.type !== 'mark' || (it.style !== 'gol' && it.style !== 'parada')) continue
    const z = finishingZone(it, grid, goalX)
    if (!z) { outside += 1; continue }
    zones[z - 1][it.style === 'gol' ? 'goals' : 'saves'] += 1
  }
  return { zones, outside }
}

// Angulo bajo el que se ve la porteria desde un punto de la pista (el hueco que el portero tiene que cubrir) y distancia
// al centro de la porteria. goalX = +20 o -20 (linea de fondo). Los postes estan a +-1,5 m del centro.
export function shotAngle(point, goalX) {
  const half = COURT.goalWidth / 2
  const a = { x: goalX, y: -half }
  const b = { x: goalX, y: half }
  const v1 = { x: a.x - point.x, y: a.y - point.y }
  const v2 = { x: b.x - point.x, y: b.y - point.y }
  const dot = v1.x * v2.x + v1.y * v2.y
  const cross = v1.x * v2.y - v1.y * v2.x
  const angle = Math.abs(Math.atan2(cross, dot)) * (180 / Math.PI)
  return { angle, distance: Math.hypot(goalX - point.x, point.y), postA: a, postB: b }
}
// Porteria que mira un punto: la mas cercana por el signo de x (o la elegida)
export const goalSideX = (item) => (item.goal === 'left' ? -20 : item.goal === 'right' ? 20 : item.x >= 0 ? 20 : -20)

// Estilos de ficha: todos son circulos vistos desde arriba, cada uno con su acabado
export const TOKEN_STYLES = {
  partida: { label: 'Partida (dos mitades)' },
  solida: { label: 'Sólida con borde' },
  brillo: { label: 'Brillante (relieve)' },
  dorsal: { label: 'Aro y dorsal (imprimir)' },
}
export const TOKEN_STYLE_IDS = Object.keys(TOKEN_STYLES)

export const ARROW_KINDS = {
  pase: { label: 'Pase', color: '#ffffff', dashed: false, wavy: false, width: 0.22 },
  movimiento: { label: 'Desplazamiento', color: '#ffffff', dashed: true, wavy: false, width: 0.2 },
  conduccion: { label: 'Conducción', color: '#ffffff', dashed: false, wavy: true, width: 0.2 },
  tiro: { label: 'Tiro', color: '#ffd400', dashed: false, wavy: false, width: 0.32 },
}

export const DEFAULT_TEAMS = {
  a: { name: 'Mi equipo', color: '#8c1424', color2: '#ffffff', gk: '#f2c500' },
  b: { name: 'Rival', color: '#10264f', color2: '#ffffff', gk: '#2bd2a0' },
  n: { name: 'Neutral', color: '#9aa3b2', color2: '#ffffff', gk: '#9aa3b2' },
}

export function createItem(type, props = {}) {
  const base = { id: uid(), type, x: 0, y: 0 }
  switch (type) {
    // rot: hacia donde mira la ficha (radianes; 0 = hacia la derecha (+x), pi/2 = hacia abajo). Muestra dos brazos y una marca de frente.
    case 'token': return { ...base, style: 'partida', team: 'a', number: null, gk: false, size: 1, rot: props.team === 'b' ? Math.PI : 0, ...props }
    case 'ball': return { ...base, size: 1, ...props }
    case 'mark': return { ...base, style: 'dot', label: '', ...props } // 'dot' | 'cone' | 'gol' (disparo que entra) | 'parada' (disparo detenido); label = numero del tiro
    case 'shotangle': return { ...base, goal: 'auto', ...props } // punto de disparo con el angulo que deja a la porteria
    case 'arrow': return { ...base, kind: 'pase', from: { x: 0, y: 0 }, to: { x: 4, y: 0 }, bend: 0, color: null, ...props }
    case 'zone': return { ...base, shape: 'rect', w: 8, h: 5, color: '#ffd400', fill: false, ...props }
    case 'text': return { ...base, text: 'Texto', size: 1, color: '#ffffff', ...props }
    case 'puppet': return { ...base, role: 'player', team: 'a', number: null, scale: 1, flip: false, pose: { ...DEFAULT_POSE }, poseId: 'neutral', ...props }
    default: throw new Error(`tipo desconocido: ${type}`)
  }
}

// Muñeco colocado en un fondo: el portero con su kit y la pose indicada
export function createPuppet(bg, role = 'player', team = 'a', x = 0, poseId = null) {
  const b = BACKGROUNDS[bg] || BACKGROUNDS.pista
  const pid = poseId || (role === 'gk' ? 'gk_base' : 'neutral')
  const y = bg === 'porteria' ? -0.93 * b.puppetScale : 0
  return createItem('puppet', { role, team, x, y, scale: b.puppetScale, pose: { ...DEFAULT_POSE, ...(POSES[pid]?.pose || {}) }, poseId: pid, number: role === 'gk' ? 1 : null })
}

export function createBoard(name = 'Pizarra 2D', bg = 'pista') {
  return { id: uid(), name, createdAt: Date.now(), bg, goalGrid: 'none', rulers: true, teams: JSON.parse(JSON.stringify(DEFAULT_TEAMS)), finGrid: 'none', items: [], frames: [] }
}

// ---------- edicion (funciones puras sobre el tablero) ----------
// Angulo en (-pi, pi]
export const normAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a))

// Gira una ficha para que mire hacia el angulo dado (radianes); con `step` (radianes) lo ajusta a multiplos de ese paso
export function rotateItemTo(board, id, angle, step = 0) {
  const a = step > 0 ? Math.round(angle / step) * step : angle
  return updateItem(board, id, { rot: Math.round(normAngle(a) * 1000) / 1000 })
}

// Angulo desde el centro de una ficha hacia un punto (para girarla arrastrando)
export const angleToward = (item, p) => Math.atan2(p.y - item.y, p.x - item.x)

export const updateItem = (board, id, patch) => ({ ...board, items: board.items.map((it) => (it.id === id ? { ...it, ...(typeof patch === 'function' ? patch(it) : patch) } : it)) })
export const removeItem = (board, id) => ({ ...board, items: board.items.filter((it) => it.id !== id) })
export const addItem = (board, item) => ({ ...board, items: [...board.items, item] })

export function duplicateItem(board, id) {
  const it = board.items.find((x) => x.id === id)
  if (!it) return board
  const copy = JSON.parse(JSON.stringify(it))
  copy.id = uid()
  if (copy.type === 'arrow') { copy.from = { x: copy.from.x + 1, y: copy.from.y + 1 }; copy.to = { x: copy.to.x + 1, y: copy.to.y + 1 } } else { copy.x += 1; copy.y += 1 }
  return { ...board, items: [...board.items, copy] }
}

export function moveInStack(board, id, where) {
  const i = board.items.findIndex((x) => x.id === id)
  if (i < 0) return board
  const items = [...board.items]
  const [it] = items.splice(i, 1)
  items.splice(where === 'front' ? items.length : 0, 0, it)
  return { ...board, items }
}

// Mueve un elemento a (x, y); las flechas se desplazan enteras
export function moveItemTo(board, id, x, y) {
  return updateItem(board, id, (it) => {
    if (it.type === 'arrow') {
      const dx = x - (it.from.x + it.to.x) / 2
      const dy = y - (it.from.y + it.to.y) / 2
      return { from: { x: round2(it.from.x + dx), y: round2(it.from.y + dy) }, to: { x: round2(it.to.x + dx), y: round2(it.to.y + dy) } }
    }
    return { x: round2(x), y: round2(y) }
  })
}

export function setPuppetPose(board, id, pose, poseId = null) {
  return updateItem(board, id, { pose: clampPose({ ...DEFAULT_POSE, ...pose }), poseId })
}

export function applyPosePreset(board, id, presetId) {
  const p = POSES[presetId]
  return p ? setPuppetPose(board, id, p.pose, presetId) : board
}

// ---------- migracion / validacion (proyectos guardados) ----------
const ITEM_TYPES = ['token', 'ball', 'mark', 'arrow', 'zone', 'text', 'puppet', 'shotangle']
const pt = (p) => ({ x: round2(finite(p?.x)), y: round2(finite(p?.y)) })

function normalizeFrames(list, items) {
  if (!Array.isArray(list) || list.length < 2) return []
  const ids = new Set(items.filter(isAnimated).map((i) => i.id))
  return list.filter((f) => f && f.state && typeof f.state === 'object').map((f) => {
    const state = {}
    for (const [id, st] of Object.entries(f.state)) {
      if (!ids.has(id) || !st) continue
      const o = { x: round2(finite(st.x)), y: round2(finite(st.y)) }
      if (st.rot !== undefined) o.rot = finite(st.rot)
      if (st.pose) { o.pose = clampPose({ ...DEFAULT_POSE, ...st.pose }); o.flip = !!st.flip; o.scale = Math.min(6, Math.max(0.3, finite(st.scale, 1))) }
      state[id] = o
    }
    return { id: String(f.id || uid()), durationMs: Math.max(200, finite(f.durationMs, 1600)), state }
  })
}

export function normalizeBoards2d(list) {
  if (!Array.isArray(list)) return []
  const out = []
  for (const b of list) {
    if (!b || typeof b !== 'object') continue
    const items = []
    for (const it of Array.isArray(b.items) ? b.items : []) {
      if (!it || !ITEM_TYPES.includes(it.type)) continue
      const base = createItem(it.type)
      const merged = { ...base, ...it, id: String(it.id || base.id), x: round2(finite(it.x)), y: round2(finite(it.y)) }
      if (it.type === 'arrow') {
        merged.from = pt(it.from); merged.to = pt(it.to)
        if (!ARROW_KINDS[merged.kind]) merged.kind = 'pase'
        merged.bend = finite(it.bend)
      }
      if (it.type === 'token' && !TOKEN_STYLES[merged.style]) merged.style = 'partida'
      if (it.type === 'mark') { if (!['dot', 'cone', 'gol', 'parada'].includes(merged.style)) merged.style = 'dot'; merged.label = merged.label == null ? '' : String(merged.label).slice(0, 3) }
      if (it.type === 'shotangle') merged.goal = ['left', 'right'].includes(it.goal) ? it.goal : 'auto'
      if (it.type === 'token') merged.rot = normAngle(finite(it.rot, merged.team === 'b' ? Math.PI : 0))
      if (it.type === 'puppet') {
        merged.pose = clampPose({ ...DEFAULT_POSE, ...(it.pose || {}) })
        merged.scale = Math.min(6, Math.max(0.3, finite(it.scale, 1)))
        merged.flip = !!it.flip
        merged.role = it.role === 'gk' ? 'gk' : 'player'
      }
      if (it.type === 'token' || it.type === 'puppet') merged.team = ['a', 'b', 'n'].includes(it.team) ? it.team : 'a'
      items.push(merged)
    }
    out.push({
      id: String(b.id || uid()),
      name: String(b.name || 'Pizarra 2D'),
      createdAt: finite(b.createdAt, Date.now()),
      bg: BACKGROUNDS[b.bg] ? b.bg : 'pista',
      goalGrid: GOAL_GRIDS[b.goalGrid] ? b.goalGrid : 'none',
      finGrid: FIN_GRIDS[b.finGrid] ? b.finGrid : 'none',
      frames: normalizeFrames(b.frames, items),
      rulers: b.rulers !== false,
      teams: { a: { ...DEFAULT_TEAMS.a, ...(b.teams?.a || {}) }, b: { ...DEFAULT_TEAMS.b, ...(b.teams?.b || {}) }, n: { ...DEFAULT_TEAMS.n, ...(b.teams?.n || {}) } },
      items,
    })
  }
  return out
}

// Puntos de una flecha con curvatura: de from a to, con el punto de control desplazado `bend` (fraccion de la longitud)
export function arrowControl(a) {
  const mx = (a.from.x + a.to.x) / 2
  const my = (a.from.y + a.to.y) / 2
  const dx = a.to.x - a.from.x
  const dy = a.to.y - a.from.y
  return { x: mx - dy * (a.bend || 0), y: my + dx * (a.bend || 0) }
}

// ============================================================ animacion por fotogramas
// Un fotograma guarda el estado de lo que se mueve (fichas, balon, marcas, muñecos, angulos de tiro):
// posicion, orientacion y, en los muñecos, la pose. Los items del tablero muestran SIEMPRE el fotograma activo;
// reproducir interpola entre fotogramas. Flechas, zonas y textos no se animan (se ven siempre).

export const ANIMATED_TYPES = ['token', 'ball', 'mark', 'puppet', 'shotangle']
const isAnimated = (it) => ANIMATED_TYPES.includes(it.type)

function stateOf(it) {
  const st = { x: it.x, y: it.y }
  if (it.type === 'token') st.rot = it.rot || 0
  if (it.type === 'puppet') { st.pose = { ...it.pose }; st.flip = !!it.flip; st.scale = it.scale }
  return st
}
export function snapshotItems(items) {
  const out = {}
  for (const it of items) if (isAnimated(it)) out[it.id] = stateOf(it)
  return out
}

export function createFrame(board, { durationMs = 1600 } = {}) {
  return { id: uid(), durationMs: Math.max(200, durationMs), state: snapshotItems(board.items) }
}

// Anota el estado actual de los items en el fotograma activo (y rellena en los demas lo que les falte: items nuevos)
export function syncFrame(board, index) {
  if (!board.frames?.length) return board
  const i = Math.min(Math.max(0, index), board.frames.length - 1)
  const snap = snapshotItems(board.items)
  const alive = new Set(Object.keys(snap))
  const frames = board.frames.map((fr, k) => {
    const state = {}
    for (const id of Object.keys(fr.state)) if (alive.has(id)) state[id] = fr.state[id] // los items borrados salen de todos los fotogramas
    for (const id of alive) if (k === i || !state[id]) state[id] = snap[id]
    return { ...fr, state }
  })
  return { ...board, frames }
}

// Los items pasan al estado del fotograma `index` (el resto de sus propiedades no cambia)
export function applyFrame(board, index) {
  const fr = board.frames?.[index]
  if (!fr) return board
  return { ...board, items: board.items.map((it) => (fr.state[it.id] ? { ...it, ...fr.state[it.id], ...(it.type === 'puppet' ? { poseId: null } : {}) } : it)) }
}

export function addFrameAfter(board, index, durationMs = 1600) {
  const base = board.frames?.length ? board : { ...board, frames: [createFrame(board, { durationMs: 600 })] } // el primero es la pausa inicial
  const at = Math.min(Math.max(0, index), base.frames.length - 1)
  const frames = [...base.frames]
  frames.splice(at + 1, 0, createFrame(base, { durationMs }))
  return { ...base, frames }
}

export function removeFrame(board, index) {
  if (!board.frames?.length) return board
  const frames = board.frames.filter((_, i) => i !== index)
  return { ...board, frames: frames.length > 1 ? frames : [] } // con un solo fotograma no hay animacion
}

export const setFrameDuration = (board, index, ms) => ({ ...board, frames: board.frames.map((f, i) => (i === index ? { ...f, durationMs: Math.max(200, Math.round(ms)) } : f)) })

export const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2)

export function totalDuration(board, endHoldMs = 700) {
  const fr = board.frames || []
  if (fr.length < 2) return 0
  return fr.reduce((n, f) => n + f.durationMs, 0) + endHoldMs
}

export function timeOfFrame(board, index) {
  const fr = board.frames || []
  let t = fr[0]?.durationMs || 0
  for (let k = 1; k <= index && k < fr.length; k++) t += fr[k].durationMs
  return t
}

const lerp = (a, b, t) => a + (b - a) * t
const lerpAngle = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t

// Items con su estado interpolado en el instante t (ms)
export function stateAt(board, t) {
  const fr = board.frames || []
  if (fr.length < 2) return board.items
  let i = 0
  let local = 1
  let start = fr[0].durationMs
  if (t > start) {
    i = fr.length - 1
    for (let k = 1; k < fr.length; k++) {
      const end = start + fr[k].durationMs
      if (t <= end) { i = k; local = (t - start) / Math.max(1, fr[k].durationMs); break }
      start = end
      local = 1
    }
  }
  const e = i === 0 ? 1 : easeInOut(Math.min(1, Math.max(0, local)))
  const from = fr[Math.max(0, i - 1)].state
  const to = fr[i].state
  return board.items.map((it) => {
    const b = to[it.id]
    if (!b) return it
    const a = from[it.id] || b
    const out = { ...it, x: lerp(a.x, b.x, e), y: lerp(a.y, b.y, e) }
    if (it.type === 'token') out.rot = lerpAngle(a.rot ?? 0, b.rot ?? 0, e)
    if (it.type === 'puppet') {
      out.pose = lerpPose(a.pose, b.pose, e)
      out.scale = lerp(a.scale ?? it.scale, b.scale ?? it.scale, e)
      out.flip = e < 0.5 ? !!a.flip : !!b.flip
    }
    return out
  })
}

// Separa las pizarras segun su fondo: las de plano de porteria (frontal o cenital) viven en «Pizarra Porteros».
// Es idempotente; abre sin perdida proyectos guardados cuando todo estaba en boards2d.
export function splitBoards2d(boards2d, boardsGk) {
  const all = [...normalizeBoards2d(boards2d), ...normalizeBoards2d(boardsGk)]
  const seen = new Set()
  const uniq = all.filter((b) => (seen.has(b.id) ? false : (seen.add(b.id), true)))
  return {
    boards2d: uniq.filter((b) => !GK_ONLY_BG.includes(b.bg) && !(boardsGk || []).some((g) => g && g.id === b.id)),
    boardsGk: uniq.filter((b) => GK_ONLY_BG.includes(b.bg) || (boardsGk || []).some((g) => g && g.id === b.id)),
  }
}
