import { ARROW_KINDS, BACKGROUNDS, COURT, FIN_GRIDS, FIN_LANES, GOAL_GRIDS, arrowControl, finishingStats, goalSideX, shotAngle } from './boardModel.js'
import { HANDLES, RIG, computeJoints, handlePositions } from './puppet.js'

// ---------- utilidades de color ----------
const hex = (c) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(c || ''))
  const n = m ? parseInt(m[1], 16) : 0xffffff
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
export const mix = (c, amt) => {
  const t = amt < 0 ? 0 : 255
  const k = Math.min(1, Math.abs(amt))
  return `rgb(${hex(c).map((v) => Math.round(v + (t - v) * k)).join(',')})`
}
const luma = (c) => { const [r, g, b] = hex(c); return 0.299 * r + 0.587 * g + 0.114 * b }

// ============================================================ fondos

const LINE = 0.12

function CourtLines({ stroke }) {
  const common = { stroke, strokeWidth: LINE, fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' }
  const gw = COURT.goalWidth / 2
  return (
    <g {...common}>
      <rect x={-20} y={-10} width={40} height={20} />
      <line x1={0} y1={-10} x2={0} y2={10} />
      <circle cx={0} cy={0} r={COURT.centerRadius} />
      <circle cx={0} cy={0} r={0.18} fill={stroke} />
      <path d={`M -20 ${-gw - 6} A 6 6 0 0 1 -14 ${-gw} L -14 ${gw} A 6 6 0 0 1 -20 ${gw + 6}`} />
      <path d={`M 20 ${-gw - 6} A 6 6 0 0 0 14 ${-gw} L 14 ${gw} A 6 6 0 0 0 20 ${gw + 6}`} />
      {[-14, -10, 10, 14].map((x) => <circle key={x} cx={x} cy={0} r={0.16} fill={stroke} />)}
      <rect x={-21.1} y={-gw} width={1.1} height={COURT.goalWidth} />
      <rect x={20} y={-gw} width={1.1} height={COURT.goalWidth} />
    </g>
  )
}

// Medidas y cuadricula del plano frontal de la porteria (3 m x 2 m; suelo en y = 0, y hacia abajo)
function GoalOverlay({ grid, rulers }) {
  const g = GOAL_GRIDS[grid] || GOAL_GRIDS.none
  const W = COURT.goalWidth
  const H = COURT.goalHeight
  const txt = { fontFamily: 'Inter, Arial, sans-serif', fill: '#ffffff', fillOpacity: 0.8, fontWeight: 700 }
  const cells = []
  if (g.cols) {
    const cw = W / g.cols
    const ch = H / g.rows
    let n = 1
    for (let r = 0; r < g.rows; r++) {
      for (let c = 0; c < g.cols; c++) {
        cells.push(
          <g key={n}>
            <rect x={-W / 2 + c * cw} y={-H + r * ch} width={cw} height={ch} fill={(r + c) % 2 ? '#ffffff' : '#45e9ad'} fillOpacity={0.07} stroke="#ffffff" strokeOpacity={0.55} strokeWidth={0.03} strokeDasharray="0.12 0.08" />
            <text x={-W / 2 + c * cw + cw / 2} y={-H + r * ch + ch / 2} fontSize={0.3} textAnchor="middle" dominantBaseline="central" {...txt}>{n}</text>
          </g>,
        )
        n += 1
      }
    }
  }
  return (
    <g pointerEvents="none">
      {cells}
      {rulers && (
        <g stroke="#ffffff" strokeOpacity={0.85} strokeWidth={0.03}>
          {/* regla horizontal bajo la porteria: distancia desde el poste izquierdo */}
          <line x1={-W / 2} y1={0.42} x2={W / 2} y2={0.42} />
          {[0, 0.5, 1, 1.5, 2, 2.5, 3].map((d) => (
            <g key={d}>
              <line x1={-W / 2 + d} y1={0.42} x2={-W / 2 + d} y2={d % 1 === 0 ? 0.58 : 0.52} />
              {d % 1 === 0 && <text x={-W / 2 + d} y={0.76} fontSize={0.22} textAnchor="middle" stroke="none" {...txt}>{d === 3 ? '3 m' : d}</text>}
            </g>
          ))}
          {/* regla vertical a la izquierda: altura sobre el suelo */}
          <line x1={-W / 2 - 0.42} y1={0} x2={-W / 2 - 0.42} y2={-H} />
          {[0, 0.5, 1, 1.5, 2].map((h) => (
            <g key={h}>
              <line x1={-W / 2 - 0.42} y1={-h} x2={-W / 2 - (h % 1 === 0 ? 0.58 : 0.52)} y2={-h} />
              {h % 1 === 0 && <text x={-W / 2 - 0.66} y={-h} fontSize={0.22} textAnchor="end" dominantBaseline="central" stroke="none" {...txt}>{h === 2 ? '2 m' : h}</text>}
            </g>
          ))}
        </g>
      )}
    </g>
  )
}

// Vista lateral: perfil de la porteria (en x = 0 la linea de fondo, la pista hacia +x) con el suelo en y = 0 y la altura hacia arriba.
// Sirve para marcar la altura y la trayectoria de un tiro y la distancia a la porteria (6 m = area, 10 m = segundo penalti).
function SideView({ view, rulers }) {
  const [vx, vy, vw, vh] = view
  const txt = { fontFamily: 'Inter, Arial, sans-serif', fill: '#ffffff', fillOpacity: 0.85, fontWeight: 700 }
  const D = 1.0 // fondo de la porteria
  return (
    <g>
      <defs>
        <linearGradient id="b2-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1d3358" /><stop offset="1" stopColor="#2b4a7e" /></linearGradient>
        <linearGradient id="b2-ground" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1f4f96" /><stop offset="1" stopColor="#173d78" /></linearGradient>
        <pattern id="b2-net-side" width="0.22" height="0.22" patternUnits="userSpaceOnUse"><path d="M0 0H0.22M0 0V0.22" stroke="#ffffff" strokeOpacity="0.28" strokeWidth="0.018" /></pattern>
      </defs>
      <rect x={vx - 1} y={vy - 1} width={vw + 2} height={-vy + 1} fill="url(#b2-sky)" />
      <rect x={vx - 1} y={0} width={vw + 2} height={vy + vh + 1} fill="url(#b2-ground)" />
      <line x1={vx - 1} y1={0} x2={vx + vw + 1} y2={0} stroke="#ffffff" strokeWidth={0.1} strokeOpacity={0.9} />
      {/* porteria de perfil: poste en la linea de fondo, larguero y red hasta el fondo */}
      <rect x={-D} y={-2} width={D} height={2} fill="url(#b2-net-side)" />
      <rect x={-D} y={-2} width={D} height={2} fill="#000000" fillOpacity={0.18} />
      <g stroke="#f4f6fa" strokeWidth={0.1} strokeLinecap="round" fill="none">
        <line x1={0} y1={0} x2={0} y2={-2} />
        <line x1={0} y1={-2} x2={-D} y2={-2} />
        <line x1={-D} y1={-2} x2={-D} y2={0} strokeOpacity={0.55} />
      </g>
      {/* referencias de distancia: 6 m (borde del area y penalti) y 10 m (segundo penalti) */}
      <g pointerEvents="none">
        {[6, 10].map((m) => (
          <g key={m}>
            <line x1={m} y1={-3.2} x2={m} y2={0} stroke="#ffd400" strokeOpacity={0.55} strokeWidth={0.04} strokeDasharray="0.2 0.16" />
            <text x={m + 0.12} y={-3.0} fontSize={0.26} {...txt}>{m === 6 ? '6 m · área y penalti' : '10 m · 2.º penalti'}</text>
          </g>
        ))}
        {rulers && (
          <g stroke="#ffffff" strokeOpacity={0.85} strokeWidth={0.03}>
            <line x1={0} y1={0.42} x2={13} y2={0.42} />
            {Array.from({ length: 14 }).map((_, m) => (
              <g key={m}>
                <line x1={m} y1={0.42} x2={m} y2={m % 2 === 0 ? 0.58 : 0.52} />
                {m % 2 === 0 && <text x={m} y={0.82} fontSize={0.24} textAnchor="middle" stroke="none" {...txt}>{m === 0 ? '0' : `${m} m`}</text>}
              </g>
            ))}
            <line x1={-D - 0.5} y1={0} x2={-D - 0.5} y2={-3} />
            {[0, 0.5, 1, 1.5, 2, 2.5, 3].map((h) => (
              <g key={h}>
                <line x1={-D - 0.5} y1={-h} x2={-D - (h % 1 === 0 ? 0.68 : 0.62)} y2={-h} />
                {h % 1 === 0 && <text x={-D - 0.74} y={-h} fontSize={0.24} textAnchor="end" dominantBaseline="central" stroke="none" {...txt}>{h === 0 ? '0' : `${h} m`}</text>}
              </g>
            ))}
          </g>
        )}
      </g>
    </g>
  )
}

// Zonas de finalizacion sobre las vistas de pista: rectangulos numerados con los goles (G) y paradas (P) que caen en cada una
export function FinishZones({ board, items }) {
  const side = BACKGROUNDS[board.bg]?.goalSide
  const g = FIN_GRIDS[board.finGrid]
  if (!side || !g || g.depths.length < 2) return null
  const goalX = side * 20
  const { zones } = finishingStats(items || board.items, board.finGrid, goalX)
  const txt = { fontFamily: 'Inter, Arial, sans-serif', fontWeight: 800, textAnchor: 'middle', dominantBaseline: 'central' }
  const out = []
  for (let k = 0; k < g.depths.length - 1; k++) {
    const x0 = goalX - side * g.depths[k]
    const x1 = goalX - side * g.depths[k + 1]
    for (let l = 0; l < 3; l++) {
      const z = zones[k * 3 + l]
      const x = Math.min(x0, x1)
      const w = Math.abs(x1 - x0)
      const y = FIN_LANES[l]
      const h = FIN_LANES[l + 1] - FIN_LANES[l]
      const cx = x + w / 2
      const cy = y + h / 2
      const has = z.goals + z.saves > 0
      out.push(
        <g key={z.n}>
          <rect x={x} y={y} width={w} height={h} fill={has ? (z.goals > z.saves ? '#ff5c5c' : '#45e9ad') : (k + l) % 2 ? '#ffffff' : '#45e9ad'} fillOpacity={has ? 0.2 : 0.07} stroke="#ffffff" strokeOpacity={0.5} strokeWidth={0.05} strokeDasharray="0.3 0.2" />
          <text x={cx} y={cy - (has ? 0.7 : 0)} fontSize={0.9} fill="#ffffff" fillOpacity={0.75} {...txt}>{z.n}</text>
          {has && <text x={cx} y={cy + 0.55} fontSize={0.62} fill="#ffffff" {...txt}>{z.goals > 0 ? `${z.goals} G` : ''}{z.goals > 0 && z.saves > 0 ? ' · ' : ''}{z.saves > 0 ? `${z.saves} P` : ''}</text>}
        </g>,
      )
    }
  }
  return <g pointerEvents="none">{out}</g>
}

export function CourtBackground({ bg, view, goalGrid = 'none', rulers = true }) {
  const [vx, vy, vw, vh] = view
  if (bg === 'porteria') {
    return (
      <g>
        <defs>
          <linearGradient id="b2-wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1d3358" /><stop offset="1" stopColor="#2b4a7e" /></linearGradient>
          <linearGradient id="b2-floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1f4f96" /><stop offset="1" stopColor="#173d78" /></linearGradient>
          <pattern id="b2-net" width="0.22" height="0.22" patternUnits="userSpaceOnUse"><path d="M0 0H0.22M0 0V0.22" stroke="#ffffff" strokeOpacity="0.28" strokeWidth="0.018" /></pattern>
        </defs>
        <rect x={vx - 1} y={vy - 1} width={vw + 2} height={-vy + 1} fill="url(#b2-wall)" />
        <rect x={vx - 1} y={0} width={vw + 2} height={vy + vh + 1} fill="url(#b2-floor)" />
        <line x1={vx - 1} y1={0} x2={vx + vw + 1} y2={0} stroke="#ffffff" strokeWidth={0.1} strokeOpacity={0.9} />
        <rect x={-1.5} y={-2} width={3} height={2} fill="url(#b2-net)" />
        <rect x={-1.5} y={-2} width={3} height={2} fill="#000000" fillOpacity={0.18} />
        <g stroke="#f4f6fa" strokeWidth={0.1} strokeLinecap="round" fill="none">
          <line x1={-1.5} y1={0} x2={-1.5} y2={-2} />
          <line x1={1.5} y1={0} x2={1.5} y2={-2} />
          <line x1={-1.55} y1={-2} x2={1.55} y2={-2} />
        </g>
        <GoalOverlay grid={goalGrid} rulers={rulers} />
      </g>
    )
  }
  if (bg === 'lateral') return <SideView view={view} rulers={rulers} />
  const blanca = bg === 'blanca'
  return (
    <g>
      <defs>
        <linearGradient id="b2-azul" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2352a0" /><stop offset="1" stopColor="#1a417f" /></linearGradient>
      </defs>
      <rect x={vx - 2} y={vy - 2} width={vw + 4} height={vh + 4} fill={blanca ? '#e9edf2' : '#0f2a58'} />
      <rect x={-20} y={-10} width={40} height={20} fill={blanca ? '#ffffff' : 'url(#b2-azul)'} />
      {!blanca && Array.from({ length: 10 }).map((_, i) => <rect key={i} x={-20 + i * 4} y={-10} width={2} height={20} fill="#ffffff" fillOpacity={0.025} />)}
      <CourtLines stroke={blanca ? '#2b3340' : '#f4f6fa'} />
      {(bg === 'area' || bg === 'areaIzq') && (() => {
        const s = bg === 'area' ? 1 : -1 // 1 = porteria a la derecha, -1 = a la izquierda
        return (
          <g pointerEvents="none" fill="none" stroke="#ffffff" strokeOpacity={0.45} strokeWidth={0.05} strokeDasharray="0.25 0.2">
            {[2, 4, 8, 10].map((r) => {
              const x = s * (20 - r * Math.cos(1.15))
              return (
                <g key={r}>
                  <path d={`M ${x} ${-r * Math.sin(1.15)} A ${r} ${r} 0 0 ${s > 0 ? 0 : 1} ${x} ${r * Math.sin(1.15)}`} />
                  <text x={x - s * 0.15} y={-r * Math.sin(1.15) - 0.25} fontSize={0.42} textAnchor={s > 0 ? 'end' : 'start'} stroke="none" fill="#ffffff" fillOpacity={0.7} fontFamily="Inter, Arial, sans-serif" fontWeight={700}>{r} m</text>
                </g>
              )
            })}
          </g>
        )
      })()}
    </g>
  )
}

// ============================================================ elementos

// Dos brazos que salen de los hombros hacia delante y afuera, con la mano al final: orientan la ficha sin ambigüedad
function Arms({ r, left, right }) {
  const arm = (side, color) => {
    const sh = { x: r * 0.12, y: side * r * 0.9 }
    const hand = { x: r * 1.1, y: side * r * 1.34 }
    return (
      <g key={side} strokeLinecap="round">
        <line x1={sh.x} y1={sh.y} x2={hand.x} y2={hand.y} stroke="#0b1220" strokeOpacity={0.7} strokeWidth={r * 0.36} />
        <line x1={sh.x} y1={sh.y} x2={hand.x} y2={hand.y} stroke={color} strokeWidth={r * 0.26} />
        <circle cx={hand.x} cy={hand.y} r={r * 0.2} fill="#f6f7fa" stroke="#0b1220" strokeOpacity={0.75} strokeWidth={r * 0.06} />
      </g>
    )
  }
  return <>{arm(-1, left)}{arm(1, right)}</>
}

// Marca de frente: un pequeño triangulo en el borde por donde mira
function FrontNotch({ r }) {
  return <polygon points={`${r * 0.86},${-r * 0.24} ${r * 1.26},0 ${r * 0.86},${r * 0.24}`} fill="#ffffff" stroke="#0b1220" strokeOpacity={0.75} strokeWidth={r * 0.07} strokeLinejoin="round" />
}

// Ficha: jugador visto desde arriba. Se dibuja mirando a +x y se gira con item.rot; el dorsal se mantiene derecho.
export function TokenShape({ item, teams }) {
  const team = teams[item.team] || teams.a
  const r = 0.85 * (item.size || 1)
  const color = item.gk ? team.gk : team.color
  const color2 = team.color2
  const label = item.number ?? ''
  const rot = item.rot || 0
  const deg = (rot * 180) / Math.PI
  const fs = r * (String(label).length > 1 ? 0.95 : 1.15)
  const id = `tk-${item.id}`
  let arms = { left: color, right: color }
  let body
  switch (item.style) {
    case 'solida':
      body = <circle r={r} fill={color} stroke="#ffffff" strokeWidth={0.14} />
      break
    case 'brillo':
      body = (
        <g>
          <defs>
            <radialGradient id={id} cx="0.35" cy="0.3" r="0.85"><stop offset="0" stopColor={mix(color, 0.55)} /><stop offset="0.55" stopColor={color} /><stop offset="1" stopColor={mix(color, -0.4)} /></radialGradient>
          </defs>
          <circle r={r} fill={`url(#${id})`} />
          <ellipse cx={-r * 0.1} cy={-r * 0.45} rx={r * 0.5} ry={r * 0.22} fill="#ffffff" fillOpacity={0.45} />
        </g>
      )
      break
    case 'dorsal':
      body = <circle r={r} fill="#ffffff" stroke={color} strokeWidth={r * 0.3} />
      break
    case 'partida':
    default:
      // la mitad izquierda del cuerpo (y su brazo) con el color principal, la derecha con el segundo color
      arms = { left: color, right: color2 }
      body = (
        <g>
          <circle r={r} fill={color} stroke="#ffffff" strokeWidth={0.14} />
          <path d={`M ${-r} 0 A ${r} ${r} 0 0 0 ${r} 0 Z`} fill={color2} />
          <circle r={r} fill="none" stroke="#ffffff" strokeWidth={0.14} />
        </g>
      )
  }
  const darkText = item.style === 'dorsal' && luma(color) <= 190
  return (
    <g>
      <g transform={`rotate(${deg})`}>
        <Arms r={r} left={arms.left} right={arms.right} />
        {body}
        <FrontNotch r={r} />
      </g>
      {label !== '' && (
        <text x={0} y={0} textAnchor="middle" dominantBaseline="central" fontSize={fs * 0.9} fontWeight={800} fontFamily="Inter, Arial, sans-serif"
          fill={item.style === 'dorsal' ? (darkText ? color : '#1b2330') : '#ffffff'} stroke={item.style === 'dorsal' ? 'transparent' : 'rgba(0,0,0,0.7)'} strokeWidth={r * 0.16} paintOrder="stroke" strokeLinejoin="round">{label}</text>
      )}
    </g>
  )
}

export function BallShape({ item }) {
  const r = 0.4 * (item.size || 1)
  const pent = Array.from({ length: 5 }).map((_, k) => { const a = (k / 5) * Math.PI * 2 - Math.PI / 2; return `${(Math.cos(a) * r * 0.42).toFixed(3)},${(Math.sin(a) * r * 0.42).toFixed(3)}` }).join(' ')
  return (
    <g>
      <ellipse cx={0.06} cy={r * 0.95} rx={r * 0.9} ry={r * 0.28} fill="#000" fillOpacity={0.3} />
      <circle r={r} fill="#ffffff" stroke="#10151f" strokeWidth={0.07} />
      <polygon points={pent} fill="#10151f" />
      {Array.from({ length: 5 }).map((_, k) => { const a = (k / 5) * Math.PI * 2 - Math.PI / 2; return <circle key={k} cx={Math.cos(a) * r * 0.82} cy={Math.sin(a) * r * 0.82} r={r * 0.17} fill="#10151f" /> })}
    </g>
  )
}

export function MarkShape({ item }) {
  if (item.style === 'gol' || item.style === 'parada') {
    const gol = item.style === 'gol'
    return (
      <g>
        <circle r={0.15} fill={gol ? '#e3241a' : '#45e9ad'} stroke="#ffffff" strokeWidth={0.035} />
        {gol && <path d="M -0.065 -0.065 L 0.065 0.065 M 0.065 -0.065 L -0.065 0.065" stroke="#ffffff" strokeWidth={0.04} strokeLinecap="round" />}
        {item.label !== '' && <text x={0.19} y={-0.17} fontSize={0.2} fontWeight={800} fontFamily="Inter, Arial, sans-serif" fill="#ffffff" stroke="rgba(0,0,0,0.75)" strokeWidth={0.05} paintOrder="stroke">{item.label}</text>}
      </g>
    )
  }
  return item.style === 'cone'
    ? <polygon points="0,-0.55 0.45,0.4 -0.45,0.4" fill="#ff8a3d" stroke="#10151f" strokeWidth={0.07} strokeLinejoin="round" />
    : <circle r={0.27} fill="#ffffff" stroke="#10151f" strokeWidth={0.05} />
}

function arrowPoints(a, n = 64) {
  const c = arrowControl(a)
  const bent = Math.abs(a.bend || 0) > 1e-6
  const pts = []
  for (let i = 0; i <= n; i++) {
    const u = i / n
    if (bent) pts.push({ x: (1 - u) * (1 - u) * a.from.x + 2 * (1 - u) * u * c.x + u * u * a.to.x, y: (1 - u) * (1 - u) * a.from.y + 2 * (1 - u) * u * c.y + u * u * a.to.y })
    else pts.push({ x: a.from.x + (a.to.x - a.from.x) * u, y: a.from.y + (a.to.y - a.from.y) * u })
  }
  return pts
}

// Angulo de tiro: desde el punto del disparo a los dos postes; el triangulo es lo que el portero debe cubrir
export function ShotAngleShape({ item }) {
  const gx = goalSideX(item)
  const { angle, distance, postA, postB } = shotAngle({ x: item.x, y: item.y }, gx)
  const a = { x: postA.x - item.x, y: postA.y - item.y }
  const b = { x: postB.x - item.x, y: postB.y - item.y }
  const mid = { x: (a.x + b.x) / 2 * 0.55, y: (a.y + b.y) / 2 * 0.55 }
  return (
    <g>
      <polygon points={`0,0 ${a.x},${a.y} ${b.x},${b.y}`} fill="#ffd400" fillOpacity={0.16} stroke="#ffd400" strokeWidth={0.1} strokeLinejoin="round" strokeDasharray="0.45 0.3" />
      <circle r={0.34} fill="#ffffff" stroke="#10151f" strokeWidth={0.06} />
      <text x={mid.x} y={mid.y - 0.2} textAnchor="middle" fontSize={0.62} fontWeight={800} fontFamily="Inter, Arial, sans-serif" fill="#ffd400" stroke="rgba(0,0,0,0.8)" strokeWidth={0.16} paintOrder="stroke">{angle.toFixed(0)}°</text>
      <text x={mid.x} y={mid.y + 0.55} textAnchor="middle" fontSize={0.42} fontWeight={700} fontFamily="Inter, Arial, sans-serif" fill="#ffffff" stroke="rgba(0,0,0,0.8)" strokeWidth={0.12} paintOrder="stroke">{distance.toFixed(1)} m</text>
    </g>
  )
}

export function ArrowShape({ item }) {
  const k = ARROW_KINDS[item.kind] || ARROW_KINDS.pase
  const color = item.color || k.color
  let pts = arrowPoints(item)
  const len = pts.reduce((s, p, i) => (i ? s + Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) : 0), 0)
  if (len < 0.1) return null
  const last = pts[pts.length - 1]
  const prev = pts[pts.length - 4] || pts[0]
  const ang = Math.atan2(last.y - prev.y, last.x - prev.x)
  if (k.wavy) {
    const wave = 0.9
    pts = pts.map((p, i) => {
      const nx = i < pts.length - 1 ? pts[i + 1].x - p.x : p.x - pts[i - 1].x
      const ny = i < pts.length - 1 ? pts[i + 1].y - p.y : p.y - pts[i - 1].y
      const l = Math.hypot(nx, ny) || 1
      const d = (i / (pts.length - 1)) * len
      const env = Math.min(1, d / wave, (len - d) / wave)
      const off = Math.sin((d / wave) * Math.PI * 2) * 0.3 * env
      return { x: p.x - (ny / l) * off, y: p.y + (nx / l) * off }
    })
  }
  const body = pts.slice(0, Math.max(2, pts.length - 2))
  const d = body.map((p, i) => `${i ? 'L' : 'M'} ${p.x.toFixed(3)} ${p.y.toFixed(3)}`).join(' ')
  const hs = Math.max(0.7, k.width * 4.2)
  const tip = last
  const head = [
    [tip.x, tip.y],
    [tip.x - Math.cos(ang - 0.45) * hs, tip.y - Math.sin(ang - 0.45) * hs],
    [tip.x - Math.cos(ang + 0.45) * hs, tip.y - Math.sin(ang + 0.45) * hs],
  ].map((p) => p.join(',')).join(' ')
  const dash = k.dashed ? '0.55 0.4' : undefined
  return (
    <g strokeLinecap="round" strokeLinejoin="round">
      <path d={d} fill="none" stroke="#000" strokeOpacity={0.35} strokeWidth={k.width + 0.1} strokeDasharray={dash} />
      <polygon points={head} fill="#000" fillOpacity={0.35} stroke="#000" strokeOpacity={0.35} strokeWidth={0.1} />
      <path d={d} fill="none" stroke={color} strokeWidth={k.width} strokeDasharray={dash} />
      <polygon points={head} fill={color} stroke={color} strokeWidth={0.04} />
    </g>
  )
}

export function ZoneShape({ item }) {
  const common = { fill: item.fill ? item.color : 'none', fillOpacity: item.fill ? 0.14 : undefined, stroke: item.color, strokeWidth: 0.14, strokeDasharray: '0.5 0.35', strokeLinecap: 'round' }
  return item.shape === 'ellipse'
    ? <ellipse cx={item.w / 2} cy={item.h / 2} rx={Math.abs(item.w) / 2} ry={Math.abs(item.h) / 2} {...common} />
    : <rect x={Math.min(0, item.w)} y={Math.min(0, item.h)} width={Math.abs(item.w)} height={Math.abs(item.h)} rx={0.15} {...common} />
}

export function TextShape({ item }) {
  return (
    <text x={0} y={0} fontSize={1.1 * (item.size || 1)} fontWeight={800} fontFamily="Inter, Arial, sans-serif" fill={item.color} stroke="rgba(0,0,0,0.75)" strokeWidth={0.22 * (item.size || 1)} paintOrder="stroke" strokeLinejoin="round" dominantBaseline="hanging">{item.text}</text>
  )
}

// ============================================================ muñeco

const SKINS = ['#f1c7a3', '#e0ac82', '#c68c63']
function hashOf(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h }

function Seg({ a, b, w, color, outline = true }) {
  return (
    <g strokeLinecap="round">
      {outline && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#0b1220" strokeOpacity={0.6} strokeWidth={w + 0.045} />}
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth={w} />
    </g>
  )
}
const lerpPt = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })

// Muñeco en coordenadas locales (metros, origen en la cadera). Con `handles` muestra las articulaciones arrastrables.
export function PuppetBody({ item, teams, handles = false, onHandleDown }) {
  const team = teams[item.team] || teams.a
  const gk = item.role === 'gk'
  const shirt = gk ? team.gk : team.color
  const shorts = gk ? '#20232b' : '#f4f4f4'
  const sock = gk ? '#20232b' : team.color
  const skin = SKINS[hashOf(item.id) % SKINS.length]
  const glove = gk ? '#f5f7fa' : skin
  const j = computeJoints(item.pose)
  const hp = handlePositions(item.pose)
  const torsoAng = (item.pose.torso || 0) * (180 / Math.PI)
  const torsoMid = lerpPt(j.hip, j.neckBase, 0.5)
  return (
    <g>
      {/* piernas */}
      {['L', 'R'].map((s) => {
        const q = j[s]
        return (
          <g key={s}>
            <Seg a={q.hipJ} b={q.knee} w={0.15} color={skin} />
            <Seg a={q.knee} b={q.ankle} w={0.115} color={sock} />
            <Seg a={q.hipJ} b={lerpPt(q.hipJ, q.knee, 0.5)} w={0.2} color={shorts} />
            <Seg a={q.ankle} b={q.toe} w={0.13} color="#15161a" />
          </g>
        )
      })}
      <Seg a={j.L.hipJ} b={j.R.hipJ} w={0.2} color={shorts} />
      {/* torso */}
      <polygon points={[j.L.shoulder, j.R.shoulder, j.R.hipJ, j.L.hipJ].map((p) => `${p.x},${p.y}`).join(' ')} fill={shirt} stroke={shirt} strokeWidth={0.12} strokeLinejoin="round" />
      <polygon points={[j.L.shoulder, j.R.shoulder, j.R.hipJ, j.L.hipJ].map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="#0b1220" strokeOpacity={0.6} strokeWidth={0.035} strokeLinejoin="round" transform="scale(1.0)" />
      {item.number != null && item.number !== '' && (
        <text x={torsoMid.x} y={torsoMid.y} textAnchor="middle" dominantBaseline="central" fontSize={0.26} fontWeight={800} fontFamily="Inter, Arial, sans-serif" fill={luma(shirt) > 170 ? '#10151f' : '#ffffff'} transform={`rotate(${torsoAng} ${torsoMid.x} ${torsoMid.y})`}>{item.number}</text>
      )}
      {/* cuello y cabeza */}
      <Seg a={j.neckBase} b={lerpPt(j.neckBase, j.headCenter, 0.7)} w={0.095} color={skin} />
      <circle cx={j.headCenter.x} cy={j.headCenter.y} r={RIG.headR + 0.012} fill="#0b1220" fillOpacity={0.6} />
      <circle cx={j.headCenter.x} cy={j.headCenter.y} r={RIG.headR} fill={skin} />
      <path d={`M ${j.headCenter.x - RIG.headR} ${j.headCenter.y} A ${RIG.headR} ${RIG.headR} 0 0 1 ${j.headCenter.x + RIG.headR} ${j.headCenter.y} Z`} fill="#2a1d14" transform={`rotate(${(j.headDir.x >= 0 ? 1 : -1) * Math.acos(-j.headDir.y) * (180 / Math.PI)} ${j.headCenter.x} ${j.headCenter.y})`} />
      {/* brazos */}
      {['L', 'R'].map((s) => {
        const q = j[s]
        return (
          <g key={s}>
            <Seg a={q.shoulder} b={q.elbow} w={0.105} color={gk ? shirt : skin} />
            {!gk && <Seg a={q.shoulder} b={lerpPt(q.shoulder, q.elbow, 0.62)} w={0.135} color={shirt} />}
            <Seg a={q.elbow} b={q.wrist} w={0.092} color={gk ? shirt : skin} />
            <circle cx={q.hand.x} cy={q.hand.y} r={gk ? 0.095 : 0.062} fill="#0b1220" fillOpacity={0.6} />
            <circle cx={q.hand.x} cy={q.hand.y} r={gk ? 0.085 : 0.055} fill={glove} />
          </g>
        )
      })}
      {handles && HANDLES.map((h) => (
        <circle key={h.id} data-ui="1" cx={hp[h.id].x} cy={hp[h.id].y} r={0.1} fill="#45e9ad" fillOpacity={0.92} stroke="#0b1220" strokeWidth={0.03} style={{ cursor: 'grab' }}
          onPointerDown={(e) => onHandleDown?.(e, h.id)}><title>{h.label}</title></circle>
      ))}
    </g>
  )
}

// Un elemento del tablero ya posicionado (misma transformacion que en el editor)
export const itemTransform = (it) => {
  if (it.type === 'arrow') return undefined
  if (it.type === 'puppet') return `translate(${it.x} ${it.y}) scale(${(it.flip ? -1 : 1) * it.scale} ${it.scale})`
  if (it.type === 'token') return `translate(${it.x} ${it.y})`
  return `translate(${it.x} ${it.y})`
}

export function ItemShape({ it, teams, handles = false, onHandleDown }) {
  switch (it.type) {
    case 'token': return <TokenShape item={it} teams={teams} />
    case 'ball': return <BallShape item={it} />
    case 'mark': return <MarkShape item={it} />
    case 'shotangle': return <ShotAngleShape item={it} />
    case 'arrow': return <ArrowShape item={it} />
    case 'zone': return <ZoneShape item={it} />
    case 'text': return <TextShape item={it} />
    case 'puppet': return <PuppetBody item={it} teams={teams} handles={handles} onHandleDown={onHandleDown} />
    default: return null
  }
}

// Tablero sin interaccion: sirve para generar imagenes y los fotogramas del video (renderToStaticMarkup)
export function StaticBoard({ board, items, view, width, height }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={view.join(' ')} width={width} height={height}>
      <CourtBackground bg={board.bg} view={view} goalGrid={board.goalGrid} rulers={board.rulers} />
      <FinishZones board={board} items={items} />
      {(items || board.items).map((it) => <g key={it.id} transform={itemTransform(it)}><ItemShape it={it} teams={board.teams} /></g>)}
    </svg>
  )
}
