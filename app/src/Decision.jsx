// Ayuda a la decisión de convocatoria: para cada jugador de la selección, lo que hay registrado (observaciones, seguimiento, convocatorias previas, partidos con la selección).
// No ordena ni puntúa: la decisión deportiva es del cuerpo técnico. Un «—» es «no registrado»; las cifras de otros clubes solo existen si se han importado.
import { useEffect, useMemo, useState } from 'react'
import { ESTADOS, hojaDecision, anadirConvocado } from './db.js'

const ETIQ = Object.fromEntries(ESTADOS)
const fd = (s) => (s ? String(s).slice(0, 10) : '—')
const dias = (s) => Math.floor((Date.now() - new Date(s)) / 86400000)

export default function Decision({ uid, sel, convocados, editable, cid, accion }) {
  const [filas, setFilas] = useState(null)
  const [pos, setPos] = useState('')
  const [solo, setSolo] = useState('sin')       // sin = solo los que no están en la lista
  useEffect(() => { setFilas(null); hojaDecision(uid, sel).then(setFilas).catch(() => setFilas([])) }, [uid, sel])
  const enLista = useMemo(() => new Map(convocados.map((x) => [x.jugador_id, x.estado])), [convocados])
  const posiciones = useMemo(() => [...new Set((filas || []).map((j) => j.demarcacion_principal).filter(Boolean))].sort(), [filas])
  const bajas = convocados.filter((x) => ['baja', 'no_disponible', 'ausente'].includes(x.estado))
  const lista = (filas || []).filter((j) => (!pos || j.demarcacion_principal === pos) && (solo === 'todos' || !enLista.has(j.id) || ['baja', 'no_disponible', 'ausente'].includes(enLista.get(j.id))))
  const fila = (j) => (
    <tr key={j.id} style={{ cursor: 'default' }}>
      <td><b>{j.apellidos}, {j.nombre}</b>{enLista.has(j.id) && <span className="chip" style={{ marginLeft: 6 }}>{enLista.get(j.id)}</span>}</td>
      <td>{j.demarcacion_principal || '—'}{j.porta ? ' (portero)' : ''}</td><td>{j.club_actual || '—'}</td>
      <td>{j.estado ? <span className={'chip e-' + j.estado}>{ETIQ[j.estado]}</span> : '—'}</td>
      <td>{j.nObs || '—'}{j.ultimaObs ? <small className="muted"> · última {fd(j.ultimaObs)}{dias(j.ultimaObs) > 90 ? ' (hace más de 3 meses)' : ''}</small> : ''}</td>
      <td>{j.convocatorias || '—'}</td><td>{j.partidos ? `${j.partidos} p. · ${j.minutos ?? 0} min` : '—'}</td>
      <td>{editable && !enLista.has(j.id) && <button onClick={() => accion(() => anadirConvocado(uid, cid, j.id))}>Añadir</button>}</td>
    </tr>)
  return (
    <details className="tarjeta" style={{ marginTop: 10 }} open>
      <summary><b>Ayuda a la decisión</b> <span className="muted">· lo registrado de cada jugador de la selección, sin puntuar ni ordenar</span></summary>
      {bajas.length > 0 && <div className="aviso" role="note"><b>{bajas.length} baja(s) en la lista:</b> {bajas.map((b) => `${b.nombre} ${b.apellidos} (${b.demarcacion_principal || 'sin posición'})`).join('; ')}. Filtra por su posición para ver quién hay disponible.</div>}
      <div className="herr">
        <select aria-label="Filtrar por posición" value={pos} onChange={(e) => setPos(e.target.value)}><option value="">Todas las posiciones</option>{posiciones.map((p) => <option key={p}>{p}</option>)}</select>
        <select aria-label="Qué jugadores mostrar" value={solo} onChange={(e) => setSolo(e.target.value)}><option value="sin">Los que no están en la lista (y bajas)</option><option value="todos">Todos</option></select>
        <span className="muted">{lista.length} jugador(es)</span>
      </div>
      {!filas ? <p className="muted">Cargando…</p> : (
        <div className="marco"><table><thead><tr><th>Jugador</th><th>Posición</th><th>Club</th><th>Seguimiento</th><th>Observaciones</th><th>Conv. previas</th><th>Con la selección</th><th></th></tr></thead>
          <tbody>{lista.map(fila)}{!lista.length && <tr style={{ cursor: 'default' }}><td colSpan="8" className="muted">Ningún jugador con ese filtro.</td></tr>}</tbody></table></div>)}
      <p className="muted" style={{ marginBottom: 0 }}>Orden alfabético. «Con la selección» cuenta partidos con esta selección; las estadísticas de los clubes solo aparecen si se importaron. La lectura de estadísticas queda registrada.</p>
    </details>)
}
