// Microciclos y carga (sql/44): semana de trabajo de un vistazo, cada día con su tipo y 0–2 sesiones, RPE por jugador y planificado frente a realizado.
// Los permisos los decide la base de datos: quien no pueda ver cargas ve la estructura del microciclo, no el RPE.
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  cargarBase, listarMicrociclos, crearMicrociclo, duplicarMicrociclo, diasMicrociclo, fijarDiaMicrociclo, sesionesMicrociclo, crearSesionMicrociclo,
  resumenMicrociclo, rpeSesion, registrarRpe, umbralesRpe, guardarUmbralesRpe,
} from './db.js'
import { Bloque, Linea } from './Graficos.jsx'
import { msg } from './Staff.jsx'

export const TIPOS = [['entrenamiento', 'Entrenamiento', '◐'], ['partido', 'Partido', '⚑'], ['recuperacion', 'Recuperación', '↻'], ['viaje', 'Viaje', '✈'], ['libre', 'Libre', '○'], ['concentracion', 'Concentración', '▣']]
const FRANJAS = { manana: 'Mañana', tarde: 'Tarde', unica: 'Sesión única' }
// El color nunca va solo: símbolo + texto + valor.
const SEM = { alto: ['Alto', '▲', '#C7352B'], medio: ['Medio', '●', '#D99A00'], bajo: ['Bajo', '▼', '#2F6FDE'], pendiente: ['Pendiente', '…', '#7b8494'], sin_umbrales: ['Sin umbrales', '–', '#7b8494'] }
const sumaDia = (f, n) => { const d = new Date(f + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const dias = (a, b) => { const r = []; for (let f = a; f <= b && r.length < 21; f = sumaDia(f, 1)) r.push(f); return r }
const corto = (f) => new Date(f + 'T00:00:00Z').toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

export function Microciclos({ uid, sel }) {
  const [lista, setLista] = useState([]), [id, setId] = useState(''), [tipos, setTipos] = useState({}), [res, setRes] = useState(null), [ses, setSes] = useState([])
  const [nombres, setNombres] = useState({}), [um, setUm] = useState(null), [aviso, setAviso] = useState(''), [rpeDe, setRpeDe] = useState(null), [filas, setFilas] = useState([]), [edit, setEdit] = useState({})
  const [nuevo, setNuevo] = useState({ nombre: '', desde: '', hasta: '', objetivo: '' }), [sf, setSf] = useState({}), [umb, setUmb] = useState({ rpe_alto: '', rpe_bajo: '', carga_alta: '', carga_baja: '' }), [dup, setDup] = useState({ desde: '', nombre: '', plantilla: false })
  const m = lista.find((x) => x.id === id)
  const ejecuta = async (fn, despues) => { setAviso(''); try { await fn(); if (despues) await despues() } catch (e) { setAviso(msg(e)) } }

  const cargarLista = useCallback(async () => setLista(await listarMicrociclos(uid, sel)), [uid, sel])
  useEffect(() => { cargarLista().catch(() => {}); cargarBase(uid).then((b) => setNombres(Object.fromEntries(b.jugadores.map((j) => [j.id, `${j.nombre} ${j.apellidos}`])))).catch(() => {}) }, [uid, sel, cargarLista])
  const cargar = useCallback(async () => {
    setRes(null); setRpeDe(null)
    if (!id) return
    setTipos(Object.fromEntries((await diasMicrociclo(uid, id)).map((d) => [d.fecha, d.tipo]))); setSes(await sesionesMicrociclo(uid, id))
    try { setRes(await resumenMicrociclo(uid, id)) } catch { setRes(false) }       // false: este rol no ve cargas
    setUm(await umbralesRpe(uid, sel).catch(() => null))
  }, [uid, id, sel])
  useEffect(() => { cargar() }, [cargar])

  const abrirRpe = async (sid) => { setRpeDe(sid); setEdit({}); try { setFilas(await rpeSesion(uid, sid)) } catch (e) { setAviso(msg(e)); setRpeDe(null) } }
  const guardarRpe = (sid, jid, minutosSesion) => ejecuta(() => registrarRpe(uid, sid, jid, edit[jid]?.rpe, edit[jid]?.minutos || minutosSesion), async () => { setFilas(await rpeSesion(uid, sid)); setRes(await resumenMicrociclo(uid, id)) })
  const porDia = useMemo(() => Object.fromEntries((res || []).map((r) => [r.fecha, r])), [res])
  const maxCarga = Math.max(1, ...(res || []).flatMap((r) => [r.carga_prevista, r.carga_media || 0]))
  const sesionRpe = ses.find((s) => s.id === rpeDe)

  return (
    <div>
      <div className="tarjeta">
        <h2 style={{ marginTop: 0 }}>Microciclos y carga</h2>
        <p className="muted">Cada día se configura por separado (entrenamiento, partido, recuperación, viaje, libre o concentración) y admite 0, 1 o 2 sesiones. RPE = esfuerzo percibido (1–10); carga = RPE × minutos. No es una valoración clínica.</p>
        {aviso && <div className="aviso" role="alert">{aviso}</div>}
        <label>Microciclo <select value={id} onChange={(e) => setId(e.target.value)}><option value="">Elige uno</option>{lista.map((x) => <option key={x.id} value={x.id}>{x.plantilla ? '[plantilla] ' : ''}{x.nombre} ({x.desde} → {x.hasta})</option>)}</select></label>
        <details><summary>Crear microciclo</summary>
          <label>Nombre <input value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} /></label>
          <label>Desde <input type="date" value={nuevo.desde} onChange={(e) => setNuevo({ ...nuevo, desde: e.target.value })} /></label>
          <label>Hasta (máx. 21 días) <input type="date" value={nuevo.hasta} onChange={(e) => setNuevo({ ...nuevo, hasta: e.target.value })} /></label>
          <label>Objetivo (máx. 300) <input maxLength={300} value={nuevo.objetivo} onChange={(e) => setNuevo({ ...nuevo, objetivo: e.target.value })} /></label>
          <button disabled={!nuevo.nombre || !nuevo.desde || !nuevo.hasta} onClick={() => ejecuta(async () => setId(await crearMicrociclo(uid, sel, nuevo)), cargarLista)}>Crear</button>
        </details>
      </div>

      {m && (
        <>
          <div className="tarjeta" style={{ marginTop: 10 }}>
            <h3 style={{ marginTop: 0 }}>{m.nombre}{m.objetivo ? ` · ${m.objetivo}` : ''}</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 8 }}>
              {dias(m.desde, m.hasta).map((f) => {
                const t = TIPOS.find((x) => x[0] === tipos[f]), r = porDia[f], delDia = ses.filter((s) => s.fecha === f)
                return (
                  <div key={f} className="tarjeta" aria-label={`Día ${corto(f)}`}>
                    <strong>{corto(f)}</strong> <span>{t ? `${t[2]} ${t[1]}` : 'Sin definir'}</span>
                    <select aria-label={`Tipo de día ${corto(f)}`} value={tipos[f] || ''} onChange={(e) => ejecuta(() => fijarDiaMicrociclo(uid, id, f, e.target.value), cargar)}>
                      <option value="" disabled>Tipo de día</option>{TIPOS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
                    {delDia.map((s) => (
                      <div key={s.id}>{FRANJAS[s.franja]} · {s.duracion_min} min{s.rpe_previsto ? ` · RPE previsto ${s.rpe_previsto}` : ''}
                        {res !== false && <> <button onClick={() => abrirRpe(s.id)}>RPE</button></>}</div>))}
                    {delDia.length < 2 && !delDia.some((s) => s.franja === 'unica') && (
                      <div>
                        <select aria-label={`Franja ${corto(f)}`} value={sf[f]?.franja || ''} onChange={(e) => setSf({ ...sf, [f]: { minutos: 60, ...sf[f], franja: e.target.value } })}>
                          <option value="" disabled>+ Sesión</option>{Object.entries(FRANJAS).filter(([k]) => !delDia.some((s) => s.franja === k) && (k !== 'unica' || !delDia.length)).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
                        {sf[f]?.franja && <>
                          <input aria-label="Minutos" type="number" min="1" max="300" style={{ width: 64 }} value={sf[f].minutos} onChange={(e) => setSf({ ...sf, [f]: { ...sf[f], minutos: e.target.value } })} />
                          <input aria-label="RPE previsto" type="number" min="1" max="10" placeholder="RPE prev." style={{ width: 72 }} value={sf[f].rpe_previsto || ''} onChange={(e) => setSf({ ...sf, [f]: { ...sf[f], rpe_previsto: e.target.value } })} />
                          <button onClick={() => ejecuta(() => crearSesionMicrociclo(uid, sel, id, { ...sf[f], fecha: f }).then(() => setSf({ ...sf, [f]: {} })), cargar)}>Añadir</button></>}
                      </div>)}
                    {r && r.sesiones > 0 && (
                      <div style={{ fontSize: 12, marginTop: 4 }}>
                        <div>Previsto: {r.carga_prevista || '—'}</div><div style={{ background: '#9aa3b2', height: 6, width: `${(r.carga_prevista / maxCarga) * 100}%` }} />
                        <div>Real (media): {r.carga_media ?? '—'} · RPE {r.rpe_medio ?? '—'}</div><div style={{ background: '#C8102E', height: 6, width: `${((r.carga_media || 0) / maxCarga) * 100}%` }} />
                        <div>{r.pendientes} registro(s) pendiente(s)</div>
                      </div>)}
                  </div>)
              })}
            </div>
            <p className="muted">{res === false ? 'Tu rol ve la estructura del microciclo, no las cargas.' : ''}</p>
          </div>

          {res && res.some((r) => r.carga_total > 0) && (
            <Bloque titulo="Carga interna total por día" fuente="RPE × minutos de los jugadores de la selección" periodo={`${m.desde} → ${m.hasta}`} n={res.reduce((a, r) => a + r.registros, 0)}>
              <Linea puntos={res.map((r) => ({ x: corto(r.fecha), y: r.carga_total }))} descripcion="Carga interna total por día del microciclo" />
            </Bloque>)}

          {res !== false && (
            <details className="tarjeta" style={{ marginTop: 10 }}><summary>Umbrales del semáforo ({um ? 'configurados' : 'sin configurar: solo se muestran valores'})</summary>
              <p className="muted">Los fija el cuerpo técnico; RedSala no propone valores. Alto: RPE ≥ o carga ≥. Bajo: RPE ≤ o carga ≤.</p>
              {[['rpe_alto', 'RPE alto desde'], ['rpe_bajo', 'RPE bajo hasta'], ['carga_alta', 'Carga alta desde'], ['carga_baja', 'Carga baja hasta']].map(([k, n]) => (
                <label key={k}>{n} <input type="number" value={umb[k]} placeholder={um?.[k] ?? ''} onChange={(e) => setUmb({ ...umb, [k]: e.target.value })} /></label>))}
              <button onClick={() => ejecuta(() => guardarUmbralesRpe(uid, sel, umb), cargar)}>Guardar umbrales</button>
            </details>)}

          <details className="tarjeta" style={{ marginTop: 10 }}><summary>Duplicar o guardar como plantilla</summary>
            <p className="muted">Copia los días y las sesiones con sus tareas. No copia asistencia, RPE ni lo que se hizo.</p>
            <label>Nuevo inicio <input type="date" value={dup.desde} onChange={(e) => setDup({ ...dup, desde: e.target.value })} /></label>
            <label>Nombre <input value={dup.nombre} onChange={(e) => setDup({ ...dup, nombre: e.target.value })} /></label>
            <label><input type="checkbox" checked={dup.plantilla} onChange={(e) => setDup({ ...dup, plantilla: e.target.checked })} /> Guardar como plantilla</label>
            <button disabled={!dup.desde || !dup.nombre} onClick={() => ejecuta(async () => setId(await duplicarMicrociclo(uid, id, dup.desde, dup.nombre, dup.plantilla)), cargarLista)}>Duplicar</button>
          </details>
        </>)}

      {sesionRpe && (
        <div className="tarjeta" style={{ marginTop: 10 }} role="region" aria-label="Registro de RPE de la sesión">
          <h3 style={{ marginTop: 0 }}>RPE · {corto(sesionRpe.fecha)} · {FRANJAS[sesionRpe.franja]} <button onClick={() => setRpeDe(null)} aria-label="Cerrar RPE">✕</button></h3>
          <table><thead><tr><th>Jugador</th><th>RPE (1–10)</th><th>Minutos</th><th>Carga</th><th>Semáforo</th><th /></tr></thead>
            <tbody>{filas.map((f) => {
              const [n, s, c] = SEM[f.semaforo] || SEM.pendiente
              return (<tr key={f.jugador_id} style={{ cursor: 'default' }}>
                <td>{nombres[f.jugador_id] || 'Jugador'}</td>
                <td><input type="number" min="1" max="10" aria-label={`RPE de ${nombres[f.jugador_id] || 'jugador'}`} style={{ width: 56 }} defaultValue={f.rpe ?? ''} onChange={(e) => setEdit({ ...edit, [f.jugador_id]: { ...edit[f.jugador_id], rpe: e.target.value } })} /></td>
                <td><input type="number" min="1" max="300" aria-label={`Minutos de ${nombres[f.jugador_id] || 'jugador'}`} style={{ width: 64 }} defaultValue={f.minutos ?? sesionRpe.duracion_min} onChange={(e) => setEdit({ ...edit, [f.jugador_id]: { ...edit[f.jugador_id], minutos: e.target.value } })} /></td>
                <td>{f.carga ?? '—'}</td>
                <td><span style={{ color: c, fontWeight: 600 }}>{s} {n}{f.rpe ? ` (RPE ${f.rpe})` : ''}</span></td>
                <td><button disabled={!edit[f.jugador_id]?.rpe} onClick={() => guardarRpe(sesionRpe.id, f.jugador_id, sesionRpe.duracion_min)}>Guardar</button></td>
              </tr>)
            })}</tbody></table>
        </div>)}
    </div>
  )
}
