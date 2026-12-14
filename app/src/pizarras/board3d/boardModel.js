// Modelo de la pizarra tactica 3D (logica pura, sin three.js, para poder probarla).
//
// Medidas REALES en metros: la pista de futbol sala mide 40 x 20 m. Ejes: x = largo (-20..20),
// z = ancho (-10..10), y = altura. Una pizarra tiene piezas (jugadores, porteros, balon, conos),
// fotogramas (la posicion de TODAS las piezas en un instante) y flechas dibujadas a mano.
// Reproducir = interpolar entre fotogramas; las trayectorias se deducen de los fotogramas.

export const COURT = {
  length: 40,
  width: 20,
  goalWidth: 3,
  goalHeight: 2,
  areaRadius: 6, // area: cuartos de circulo de 6 m desde cada poste
  centerRadius: 3,
  margin: 2.5, // cuanto se puede sacar una pieza de la pista
}

// Zonas del modelo de juego del club (0-12 m, 12-28 m, 28-40 m desde la porteria propia)
export const ZONES = [
  { id: 1, from: 0, to: 12, label: 'Zona 1' },
  { id: 2, from: 12, to: 28, label: 'Zona 2' },
  { id: 3, from: 28, to: 40, label: 'Zona 3' },
]

export const PIECE_KINDS = ['player', 'gk', 'ball', 'cone']
export const KIND_LABEL = { player: 'Jugador', gk: 'Portero', ball: 'Balón', cone: 'Cono' }

export const DEFAULT_TEAMS = {
  a: { name: 'Mi equipo', color: '#8c1424', numberColor: '#ffffff', gk: '#f2c500', shorts: '#f4f4f4' },
  b: { name: 'Rival', color: '#1f6fe0', numberColor: '#ffffff', gk: '#2bd2a0', shorts: '#f4f4f4' },
}

export const ARROW_KINDS = { player: { label: 'Movimiento de jugador', color: '#ffffff' }, ball: { label: 'Pase / balón', color: '#ffd400' } }

const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
const round2 = (v) => Math.round(v * 100) / 100

export function clampToCourt(x, z, margin = COURT.margin) {
  const mx = COURT.length / 2 + margin
  const mz = COURT.width / 2 + margin
  return { x: round2(Math.min(mx, Math.max(-mx, x))), z: round2(Math.min(mz, Math.max(-mz, z))) }
}

// ---------- sistemas de juego (posiciones de salida, editables arrastrando) ----------
// Posiciones del equipo que defiende la porteria de la izquierda (x < 0) y ataca hacia +x.
// Son disposiciones genericas de partida, no jugadas prediseñadas.
export const FORMATIONS = {
  '3-1': { label: '3-1', field: [[-7, -6], [-7, 0], [-7, 6], [-1, 0]], note: 'tres jugadores en línea y un pívot' },
  '4-0': { label: '4-0', field: [[-4, -7], [-4, -2.5], [-4, 2.5], [-4, 7]], note: 'cuatro en línea, sin pívot fijo' },
  '2-2': { label: '2-2', field: [[-9, -4.5], [-9, 4.5], [-2.5, -4.5], [-2.5, 4.5]], note: 'dos líneas de dos' },
  '1-2-1': { label: '1-2-1 (rombo)', field: [[-10, 0], [-5, -6], [-5, 6], [0, 0]], note: 'cierre, dos alas y pívot' },
}
export const FORMATION_IDS = Object.keys(FORMATIONS)

// Piezas de un equipo en un sistema: portero + 4 de campo. side 'a' ataca hacia +x, 'b' (espejo) hacia -x.
export function teamPieces(team, formation, side = team) {
  const f = FORMATIONS[formation] || FORMATIONS['3-1']
  const sign = side === 'a' ? 1 : -1
  const gk = { id: uid(), kind: 'gk', team, number: 1, x: -18.5 * sign, z: 0, rot: sign > 0 ? Math.PI / 2 : -Math.PI / 2 }
  const field = f.field.map(([x, z], i) => ({
    id: uid(), kind: 'player', team, number: i + 2, x: round2(x * sign), z: round2(z * sign), rot: sign > 0 ? Math.PI / 2 : -Math.PI / 2,
  }))
  return [gk, ...field]
}

export function createPiece(kind, team = null, x = 0, z = 0, number = null) {
  return { id: uid(), kind, team: kind === 'ball' || kind === 'cone' ? null : team, number: number ?? (kind === 'player' ? 2 : kind === 'gk' ? 1 : null), x: round2(x), z: round2(z), rot: 0 }
}

export function snapshotOf(pieces) {
  const pos = {}
  for (const p of pieces) pos[p.id] = { x: p.x, z: p.z }
  return pos
}

export function createKeyframe(pieces, { durationMs = 1600, note = '' } = {}) {
  return { id: uid(), durationMs, note, pos: snapshotOf(pieces) }
}

// Pizarra nueva: los dos equipos en su sistema y el balon al centro
export function createBoard(name = 'Pizarra 3D', { formationA = '3-1', formationB = '2-2' } = {}) {
  const pieces = [...teamPieces('a', formationA), ...teamPieces('b', formationB), createPiece('ball', null, 0, 0)]
  return {
    id: uid(),
    name,
    createdAt: Date.now(),
    teams: JSON.parse(JSON.stringify(DEFAULT_TEAMS)),
    pieces,
    keyframes: [createKeyframe(pieces, { durationMs: 600 })], // el primero es la pausa inicial
    arrows: [],
  }
}

// Coloca de nuevo un equipo en un sistema, moviendo SUS piezas (en el fotograma activo se anota aparte)
export function applyFormation(board, team, formation) {
  const target = teamPieces(team, formation)
  const mine = board.pieces.filter((p) => p.team === team && (p.kind === 'player' || p.kind === 'gk'))
  const gks = mine.filter((p) => p.kind === 'gk')
  const players = mine.filter((p) => p.kind === 'player')
  const place = (p, t) => ({ ...p, x: t.x, z: t.z, rot: t.rot })
  const tg = target.find((t) => t.kind === 'gk')
  const tp = target.filter((t) => t.kind === 'player')
  const map = new Map()
  gks.forEach((p, i) => { if (i === 0) map.set(p.id, place(p, tg)) })
  players.forEach((p, i) => { if (tp[i]) map.set(p.id, place(p, tp[i])) })
  return board.pieces.map((p) => map.get(p.id) || p)
}

// ---------- animacion ----------

export const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2)

const lerp = (a, b, t) => a + (b - a) * t

// Duracion total: pausa inicial del fotograma 0 + las transiciones + una pausa final
export function totalDuration(board, endHoldMs = 700) {
  const kfs = board.keyframes
  if (!kfs.length) return 0
  if (kfs.length === 1) return kfs[0].durationMs
  return kfs.reduce((n, k) => n + k.durationMs, 0) + endHoldMs
}

// Instante (ms) en que se llega al fotograma i
export function timeOfKeyframe(board, i) {
  let t = board.keyframes[0]?.durationMs || 0
  for (let k = 1; k <= i; k++) t += board.keyframes[k].durationMs
  return t
}

// Posicion de cada pieza en el instante t (ms). Devuelve { [id]: { x, z, rot } }.
// La orientacion de cada pieza mira hacia donde se mueve en ese tramo (y mantiene la ultima si esta quieta).
export function positionsAt(board, t) {
  const kfs = board.keyframes
  const out = {}
  if (!kfs.length) {
    for (const p of board.pieces) out[p.id] = { x: p.x, z: p.z, rot: p.rot || 0 }
    return out
  }
  const at = (kf, p) => kf.pos[p.id] || { x: p.x, z: p.z }
  let i = 0
  let local = 1
  if (kfs.length > 1) {
    let start = kfs[0].durationMs
    if (t <= start) { i = 0; local = 1 } else {
      i = kfs.length - 1
      for (let k = 1; k < kfs.length; k++) {
        const end = start + kfs[k].durationMs
        if (t <= end) { i = k; local = (t - start) / Math.max(1, kfs[k].durationMs); break }
        start = end
        local = 1
      }
    }
  }
  const to = kfs[i]
  const from = kfs[Math.max(0, i - 1)]
  for (const p of board.pieces) {
    const a = at(from, p)
    const b = at(to, p)
    const e = i === 0 ? 1 : easeInOut(Math.min(1, Math.max(0, local)))
    const dx = b.x - a.x
    const dz = b.z - a.z
    // la orientacion mira hacia donde va (si se mueve de forma apreciable); si no, conserva la de la pieza
    const moving = Math.hypot(dx, dz) > 0.05
    out[p.id] = { x: round2(lerp(a.x, b.x, e)), z: round2(lerp(a.z, b.z, e)), rot: moving ? Math.atan2(dx, dz) : (p.rot || 0) }
  }
  return out
}

// Movimientos de un tramo (fotograma i-1 -> i): las piezas que se desplazan mas de 0,3 m
export function movementsBetween(board, i) {
  if (i < 1 || i >= board.keyframes.length) return []
  const a = board.keyframes[i - 1].pos
  const b = board.keyframes[i].pos
  const out = []
  for (const p of board.pieces) {
    const pa = a[p.id]
    const pb = b[p.id]
    if (!pa || !pb) continue
    if (Math.hypot(pb.x - pa.x, pb.z - pa.z) > 0.3) out.push({ pieceId: p.id, kind: p.kind, from: pa, to: pb })
  }
  return out
}

// ---------- edicion ----------

export function movePieceInKeyframe(board, keyframeIndex, pieceId, x, z) {
  const c = clampToCourt(x, z)
  const keyframes = board.keyframes.map((k, i) => (i === keyframeIndex ? { ...k, pos: { ...k.pos, [pieceId]: c } } : k))
  const pieces = keyframeIndex === 0 ? board.pieces.map((p) => (p.id === pieceId ? { ...p, ...c } : p)) : board.pieces
  return { ...board, pieces, keyframes }
}

export function addPiece(board, piece) {
  const keyframes = board.keyframes.map((k) => ({ ...k, pos: { ...k.pos, [piece.id]: { x: piece.x, z: piece.z } } }))
  return { ...board, pieces: [...board.pieces, piece], keyframes }
}

export function removePiece(board, pieceId) {
  const keyframes = board.keyframes.map((k) => {
    const pos = { ...k.pos }
    delete pos[pieceId]
    return { ...k, pos }
  })
  return { ...board, pieces: board.pieces.filter((p) => p.id !== pieceId), keyframes }
}

// Nuevo fotograma a continuacion del indicado, empezando con las mismas posiciones
export function addKeyframeAfter(board, index, durationMs = 1600) {
  const base = board.keyframes[index] || board.keyframes[board.keyframes.length - 1]
  const kf = { id: uid(), durationMs, note: '', pos: { ...base.pos } }
  const keyframes = [...board.keyframes]
  keyframes.splice(index + 1, 0, kf)
  return { ...board, keyframes }
}

export function removeKeyframe(board, index) {
  if (board.keyframes.length <= 1) return board
  return { ...board, keyframes: board.keyframes.filter((_, i) => i !== index) }
}

export function addArrow(board, kind, from, to) {
  const a = clampToCourt(from.x, from.z)
  const b = clampToCourt(to.x, to.z)
  if (Math.hypot(b.x - a.x, b.z - a.z) < 0.6) return board
  return { ...board, arrows: [...board.arrows, { id: uid(), kind, from: a, to: b }] }
}

// ---------- migracion / validacion (proyectos guardados) ----------

const finite = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d)

// Devuelve una lista de pizarras valida a partir de lo que haya guardado (o nada)
export function normalizeBoards(list) {
  if (!Array.isArray(list)) return []
  const out = []
  for (const b of list) {
    if (!b || typeof b !== 'object' || !Array.isArray(b.pieces)) continue
    const pieces = b.pieces
      .filter((p) => p && PIECE_KINDS.includes(p.kind) && p.id)
      .map((p) => ({ id: String(p.id), kind: p.kind, team: p.team === 'a' || p.team === 'b' ? p.team : null, number: p.number ?? null, ...clampToCourt(finite(p.x), finite(p.z)), rot: finite(p.rot) }))
    if (!pieces.length) continue
    let keyframes = (Array.isArray(b.keyframes) ? b.keyframes : [])
      .filter((k) => k && k.pos && typeof k.pos === 'object')
      .map((k) => ({ id: String(k.id || uid()), durationMs: Math.max(200, finite(k.durationMs, 1600)), note: String(k.note || ''), pos: k.pos }))
    if (!keyframes.length) keyframes = [createKeyframe(pieces, { durationMs: 600 })]
    out.push({
      id: String(b.id || uid()),
      name: String(b.name || 'Pizarra 3D'),
      createdAt: finite(b.createdAt, Date.now()),
      teams: { a: { ...DEFAULT_TEAMS.a, ...(b.teams?.a || {}) }, b: { ...DEFAULT_TEAMS.b, ...(b.teams?.b || {}) } },
      pieces,
      keyframes,
      arrows: (Array.isArray(b.arrows) ? b.arrows : [])
        .filter((a) => a && a.from && a.to)
        .map((a) => ({ id: String(a.id || uid()), kind: a.kind === 'ball' ? 'ball' : 'player', from: clampToCourt(finite(a.from.x), finite(a.from.z)), to: clampToCourt(finite(a.to.x), finite(a.to.z)) })),
    })
  }
  return out
}
