import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  SELECCIONES, registroSesionDetalle, guardarRegistroTarea, guardarConceptosReales, minutosConcentracion, guardarMinutosPrevistos,
  leerQuintetos, crearQuinteto, borrarQuinteto, resumenQuintetos, leerEquipoPortero, guardarEquipoPortero,
  contenidosPortero, leerTrabajoPortero, crearTrabajoPortero, borrarTrabajoPortero, listarClips, crearClip, borrarClip,
  listarFeedback, crearFeedback, cerrarFeedback, borrarFeedback,
} from './db.js'

const hoy = () => new Date().toISOString().slice(0, 10)
const SEL = Object.fromEntries(SELECCIONES.map(([k, v]) => [k, v]))
export const mmss = (s) => (s == null ? '—' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`)
// «1:05» o «65» → segundos; null si no es válido
export const aSegundos = (t) => {
  const x = String(t ?? '').trim()
  if (!x) return null
  const m = x.match(/^(\d{1,3}):([0-5]\d)$/)
  if (m) return Number(m[1]) * 60 + Number(m[2])
  return /^\d{1,5}$/.test(x) ? Number(x) : null
}

export function msg(e) {
  const m = String(e?.message || e)
  if (/datos de salud/.test(m)) return 'El texto parece contener datos de salud: RedSala no los almacena. Reformúlalo sin ellos.'
  if (/límite de lecturas/.test(m)) return 'Has alcanzado el límite de lecturas por hora de datos de menores.'
  if (/row-level security|permission denied|sin permiso/.test(m)) return 'Tu rol no permite esta acción en esta selección. Lo decide la base de datos, no la pantalla.'
  if (/cinco jugadores distintos/.test(m)) return 'Un quinteto son cinco jugadores distintos.'
  if (/figurar en el partido/.test(m)) return 'Cada jugador del quinteto debe tener su fila de estadísticas en este partido (añádelo arriba, aunque sea sin minutos).'
  if (/marcados como porteros/.test(m)) return 'El trabajo de portero solo se registra para jugadores marcados como porteros.'
  if (/currículo de porteros/.test(m)) return 'El contenido debe ser del currículo de porteros (POR.*).'
  if (/no pertenece ahora/.test(m)) return 'El jugador no pertenece ahora a esa selección.'
  if (/ya está cerrado/.test(m)) return 'Ese feedback ya está cerrado.'
  if (/responsable debe ser/.test(m)) return 'El responsable debe ser del cuerpo técnico de la selección.'
  if (/no se modifica|no se reabre/.test(m)) return 'Lo hecho, cancelado o cerrado ya no se modifica ni se reabre.'
  if (/principios, subprincipios/.test(m)) return 'Solo se planifican principios, subprincipios y sistemas.'
  if (/versión archivada|concentración está cerrada|misma selección/.test(m)) return 'Ese elemento o esa ventana no admite el cambio (modelo de otra selección, versión archivada o concentración cerrada).'
  if (/check|violates/i.test(m)) return 'Algún valor no es válido (rangos, enlace https o la declaración de autorización).'
  return m
}

function useAviso() {
  const [aviso, setAviso] = useState('')
  const ejecuta = async (fn, despues) => { try { await fn(); setAviso(''); if (despues) await despues() } catch (e) { setAviso(msg(e)) } }
  return [aviso, ejecuta, setAviso]
}
const Aviso = ({ t }) => (t ? <div className="aviso" role="alert">{t}</div> : null)

// ------------------------------------------------------------ Registro de la sesión (qué se hizo de verdad)
const ESTADOS_TAREA = [['', 'Sin registrar'], ['hecha', 'Hecha'], ['modificada', 'Modificada'], ['omitida', 'Omitida']]
export function RegistroSesion({ uid, sid, cerrar }) {
  const [d, setD] = useState(null)
  const [filas, setFilas] = useState({})
  const [reales, setReales] = useState([])
  const [extra, setExtra] = useState('')
  const [aviso, ejecuta] = useAviso()
  const [ok, setOk] = useState('')
  const cargar = useCallback(async () => {
    const x = await registroSesionDetalle(uid, sid)
    setD(x); setReales(x.reales)
    setFilas(Object.fromEntries(x.tareas.map((t) => [t.orden, { estado: t.estado || '', minutos_reales: t.minutos_reales ?? '', nota: t.nota || '' }])))
  }, [uid, sid])
  useEffect(() => { cargar().catch((e) => ejecuta(() => { throw e })) }, [cargar]) // eslint-disable-line
  if (!d) return <div className="tarjeta"><Aviso t={aviso} /><p className="muted">Cargando…</p></div>
  const porId = Object.fromEntries(d.conceptos.map((c) => [c.id, c]))
  const lista = [...new Set([...d.planificados, ...reales])].filter((id) => porId[id])
  const pone = (o, k) => (e) => setFilas({ ...filas, [o]: { ...filas[o], [k]: e.target.value } })
  const guardar = () => ejecuta(async () => {
    for (const t of d.tareas) await guardarRegistroTarea(uid, sid, t.tarea_id, t.orden, filas[t.orden])
    await guardarConceptosReales(uid, sid, reales)
    setOk('Registro guardado.')
  }, cargar)
  return (
    <div className="tarjeta" style={{ marginTop: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><h3 style={{ margin: 0 }}>Registro de la sesión</h3>{cerrar && <button onClick={cerrar} aria-label="Cerrar registro">✕</button>}</div>
      <Aviso t={aviso} />{ok && !aviso && <div className="aviso" style={{ background: 'var(--ok-fondo, #e7f4ea)' }} role="status">{ok}</div>}
      {d.tareas.length ? (
        <div className="marco"><table><thead><tr><th>Tarea planificada</th><th>Prev. (min)</th><th>Qué pasó</th><th>Min. reales</th><th>Nota</th></tr></thead><tbody>
          {d.tareas.map((t) => <tr key={t.orden} style={{ cursor: 'default' }}><td><b>{t.orden}. {t.nombre}</b></td><td>{t.duracion_min ?? '—'}</td>
            <td><select aria-label={`Estado de ${t.nombre}`} value={filas[t.orden]?.estado} onChange={pone(t.orden, 'estado')}>{ESTADOS_TAREA.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
            <td><input type="number" min="0" max="300" aria-label={`Minutos reales de ${t.nombre}`} style={{ width: 76 }} value={filas[t.orden]?.minutos_reales} onChange={pone(t.orden, 'minutos_reales')} /></td>
            <td><input maxLength={300} aria-label={`Nota de ${t.nombre}`} value={filas[t.orden]?.nota} onChange={pone(t.orden, 'nota')} /></td></tr>)}</tbody></table></div>
      ) : <p className="muted">La sesión no tiene tareas planificadas. Añádelas en Sesiones para poder registrar qué se hizo con cada una.</p>}
      <h4 style={{ marginBottom: 4 }}>Conceptos trabajados de verdad</h4>
      <p className="muted" style={{ marginTop: 0 }}>Marca solo lo que se trabajó en la sesión real, aunque no estuviera planificado. Esto alimenta el «trabajo real» por concepto; no hay valoración.</p>
      <div className="chips" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
        {lista.map((id) => <label className="chk" key={id} style={{ display: 'flex' }}><input type="checkbox" checked={reales.includes(id)} onChange={(e) => setReales(e.target.checked ? [...reales, id] : reales.filter((x) => x !== id))} /> {porId[id].codigo} · {porId[id].nombre}{d.planificados.includes(id) ? <span className="muted"> (planificado)</span> : <span className="muted"> (añadido)</span>}</label>)}
        {!lista.length && <span className="muted">Sin conceptos planificados ni marcados.</span>}
      </div>
      <div className="herr"><select aria-label="Añadir otro concepto trabajado" value={extra} onChange={(e) => { if (e.target.value) setReales([...reales, e.target.value]); setExtra('') }}>
        <option value="">Añadir otro concepto trabajado…</option>{d.conceptos.filter((c) => !lista.includes(c.id)).map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}</select>
        <button className="p" onClick={guardar}>Guardar registro</button></div>
    </div>)
}

// ------------------------------------------------------------ Minutos previstos y jugados en la concentración
export function MinutosTorneo({ uid, cid }) {
  const [filas, setFilas] = useState(null)
  const [prev, setPrev] = useState({})
  const [aviso, ejecuta] = useAviso()
  const cargar = useCallback(async () => { const f = await minutosConcentracion(uid, cid); setFilas(f); setPrev(Object.fromEntries(f.map((x) => [x.jugador_id, x.previstos ?? '']))) }, [uid, cid])
  useEffect(() => { cargar().catch((e) => ejecuta(() => { throw e })) }, [cargar]) // eslint-disable-line
  const total = (k) => (filas || []).reduce((s, x) => s + (x[k] ?? 0), 0)
  return (
    <div className="form">
      <Aviso t={aviso} />
      <p className="muted" style={{ margin: 0 }}>Minutos <b>previstos</b> (los fijas tú) frente a los <b>jugados</b> (suma de los minutos registrados en los partidos jugados de esta selección con fecha dentro de la concentración — supuesto declarado). Son minutos y participación, no carga fisiológica. «—» = sin dato, no cero.</p>
      {filas && !filas.length && <p className="muted">Sin jugadores: vincula una convocatoria en «Resumen y logística» para ver aquí a los convocados.</p>}
      {filas?.length > 0 && (
        <div className="marco"><table><thead><tr><th>Jugador</th><th>Previstos</th><th>Jugados</th><th>Diferencia</th><th>Partidos con minutos</th></tr></thead><tbody>
          {filas.map((x) => { const dif = x.jugados != null && x.previstos != null ? x.jugados - x.previstos : null
            return <tr key={x.jugador_id} style={{ cursor: 'default' }}><td><b>{x.nombre}</b></td>
              <td><input type="number" min="0" max="600" style={{ width: 80 }} aria-label={`Minutos previstos de ${x.nombre}`} value={prev[x.jugador_id] ?? ''} onChange={(e) => setPrev({ ...prev, [x.jugador_id]: e.target.value })}
                onBlur={() => String(prev[x.jugador_id] ?? '') !== String(x.previstos ?? '') && ejecuta(() => guardarMinutosPrevistos(uid, cid, x.jugador_id, prev[x.jugador_id]), cargar)} /></td>
              <td>{x.jugados ?? '—'}</td><td>{dif == null ? '—' : (dif > 0 ? '+' : '') + dif}</td><td>{x.partidos_con_minutos} de {x.partidos_jugados}</td></tr> })}
          <tr style={{ cursor: 'default' }}><td><b>Total</b></td><td>{total('previstos')}</td><td>{total('jugados')}</td><td></td><td></td></tr></tbody></table></div>)}
    </div>)
}

// ------------------------------------------------------------ Quintetos de un partido
export function Quintetos({ uid, pid, est }) {
  const [lista, setLista] = useState(null)
  const [aviso, ejecuta] = useAviso()
  const vacio = { parte: '1', j: ['', '', '', '', ''], min: '', seg: '', gf: 0, gc: 0 }
  const [q, setQ] = useState(vacio)
  const cargar = useCallback(async () => setLista(await leerQuintetos(uid, pid)), [uid, pid])
  useEffect(() => { setLista(null); cargar().catch((e) => ejecuta(() => { throw e })) }, [cargar]) // eslint-disable-line
  const segundos = (Number(q.min || 0) * 60) + Number(q.seg || 0)
  const completo = q.j.every(Boolean) && new Set(q.j).size === 5 && segundos > 0
  const porParte = (p) => (lista || []).filter((x) => x.parte === p).reduce((s, x) => s + x.segundos, 0)
  return (
    <div className="tarjeta" style={{ marginTop: 12 }}><h2>Quintetos</h2>
      <p className="muted" style={{ marginTop: 0 }}>Cinco jugadores en pista, el tiempo que estuvieron juntos y el parcial en ese tramo. Los introduce el cuerpo técnico (no hay medición automática). Cada jugador debe tener su fila de estadísticas en este partido.</p>
      <Aviso t={aviso} />
      {lista?.length > 0 && <div className="marco"><table><thead><tr><th>Parte</th><th>Jugadores</th><th>Tiempo</th><th>GF</th><th>GC</th><th></th></tr></thead><tbody>
        {lista.map((x) => <tr key={x.id} style={{ cursor: 'default' }}><td>{x.parte}ª</td><td>{x.nombres.map((n) => n || 'jugador no visible').join(' · ')}</td><td>{mmss(x.segundos)}</td><td>{x.goles_favor}</td><td>{x.goles_contra}</td>
          <td><button onClick={() => ejecuta(() => borrarQuinteto(uid, x.id), cargar)}>Quitar</button></td></tr>)}
        <tr style={{ cursor: 'default' }}><td colSpan="2"><b>Tiempo registrado</b></td><td colSpan="4">1ª parte {mmss(porParte(1))} · 2ª parte {mmss(porParte(2))}</td></tr></tbody></table></div>}
      {lista && !lista.length && <p className="muted">Sin quintetos registrados en este partido.</p>}
      <h3>Añadir quinteto</h3>
      <div className="herr" style={{ flexWrap: 'wrap' }}>
        <select aria-label="Parte" value={q.parte} onChange={(e) => setQ({ ...q, parte: e.target.value })}><option value="1">1ª parte</option><option value="2">2ª parte</option></select>
        {q.j.map((v, i) => <select key={i} aria-label={`Jugador ${i + 1}`} value={v} onChange={(e) => setQ({ ...q, j: q.j.map((y, k) => (k === i ? e.target.value : y)) })}>
          <option value="">Jugador {i + 1}…</option>{est.map((x) => <option key={x.id} value={x.id} disabled={q.j.includes(x.id) && v !== x.id}>{x.nombre} {x.apellidos}</option>)}</select>)}
      </div>
      <div className="herr" style={{ flexWrap: 'wrap' }}>
        <label>Min<input type="number" min="0" max="60" style={{ width: 70 }} value={q.min} onChange={(e) => setQ({ ...q, min: e.target.value })} /></label>
        <label>Seg<input type="number" min="0" max="59" style={{ width: 70 }} value={q.seg} onChange={(e) => setQ({ ...q, seg: e.target.value })} /></label>
        <label>GF<input type="number" min="0" style={{ width: 70 }} value={q.gf} onChange={(e) => setQ({ ...q, gf: e.target.value })} /></label>
        <label>GC<input type="number" min="0" style={{ width: 70 }} value={q.gc} onChange={(e) => setQ({ ...q, gc: e.target.value })} /></label>
        <button className="p" disabled={!completo} onClick={() => ejecuta(async () => { await crearQuinteto(uid, pid, { parte: q.parte, jugadores: q.j, segundos, goles_favor: q.gf, goles_contra: q.gc }); setQ({ ...vacio, parte: q.parte }) }, cargar)}>Añadir quinteto</button></div>
      {est.length < 5 && <p className="muted">Hacen falta al menos 5 jugadores con estadísticas en el partido.</p>}
    </div>)
}

// Resumen por quinteto en un periodo (ruta propia)
export function ResumenQuintetos({ uid, sel }) {
  const [filas, setFilas] = useState(null)
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [aviso, ejecuta] = useAviso()
  const [umbral, setUmbral] = useState(() => { try { return Number(localStorage.getItem('redsala.umbralQuinteto')) || 5 } catch { return 5 } })
  const cargar = useCallback(async () => { setFilas(null); try { setFilas(await resumenQuintetos(uid, sel, desde, hasta)) } catch (e) { setFilas([]); ejecuta(() => { throw e }) } }, [uid, sel, desde, hasta]) // eslint-disable-line
  useEffect(() => { cargar() }, [cargar])
  const cambiaUmbral = (v) => { setUmbral(v); try { localStorage.setItem('redsala.umbralQuinteto', String(v)) } catch { /* sin almacenamiento */ } }
  return (
    <>
      <h1>Quintetos</h1>
      <p className="sub">Combinaciones de cinco jugadores de {SEL[sel] || sel}: tiempo en pista, partidos y parcial. Hechos registrados por el cuerpo técnico, sin clasificación de «mejor» o «peor»: se ordenan por tiempo juntos.</p>
      <Aviso t={aviso} />
      <div className="herr"><label>Desde<input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label><label>Hasta<input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
        <label title="Supuesto mío, ajustable: por debajo de este tiempo juntos el parcial es anecdótico">Aviso por debajo de (min juntos)<input type="number" min="0" max="60" style={{ width: 70 }} value={umbral} onChange={(e) => cambiaUmbral(e.target.value)} /></label></div>
      <div className="marco"><table><thead><tr><th>Quinteto</th><th>Partidos</th><th>Tiempo juntos</th><th>GF</th><th>GC</th><th>Parcial</th></tr></thead><tbody>
        {(filas || []).map((x) => { const poco = x.segundos < Number(umbral) * 60
          return <tr key={x.jugadores.join()} style={{ cursor: 'default' }}><td style={{ whiteSpace: 'normal' }}>{x.nombres.map((n) => n || 'jugador no visible').join(' · ')}</td><td>{x.partidos}</td><td>{mmss(x.segundos)}{poco && <span className="chip p-media" title="Poco tiempo juntos: el parcial no es concluyente"> muestra pequeña</span>}</td>
            <td>{x.goles_favor}</td><td>{x.goles_contra}</td><td>{poco ? '—' : (x.goles_favor - x.goles_contra > 0 ? '+' : '') + (x.goles_favor - x.goles_contra)}</td></tr> })}
        {filas && !filas.length && <tr style={{ cursor: 'default' }}><td colSpan="6" className="muted">Sin quintetos registrados en este periodo. Se añaden en el detalle de cada partido (Competición → Partidos).</td></tr>}</tbody></table></div>
      <p className="muted">El umbral de aviso es una suposición mía, editable. El parcial solo se muestra por encima de él; el GF y el GC se muestran siempre.</p>
    </>)
}

// ------------------------------------------------------------ Portero-jugador del equipo en un partido
export function EquipoPortero({ uid, pid }) {
  const [v, setV] = useState(null)
  const [aviso, ejecuta] = useAviso()
  const [ok, setOk] = useState('')
  useEffect(() => { setV(null); leerEquipoPortero(uid, pid).then(setV).catch(() => setV({})) }, [uid, pid])
  if (!v) return null
  const campo = (k, t) => <label>{t}<input type="number" min="0" style={{ width: 90 }} value={v[k] ?? ''} onChange={(e) => { setOk(''); setV({ ...v, [k]: e.target.value }) }} /></label>
  return (
    <div className="tarjeta" style={{ marginTop: 12 }}><h2>Con portero-jugador (equipo)</h2>
      <p className="muted" style={{ marginTop: 0 }}>Recuentos del equipo mientras se jugó con portero-jugador. Vacío = no registrado; 0 = registrado y ninguno. Los goles en contra incluyen los de puerta vacía.</p>
      <Aviso t={aviso} />
      <div className="herr" style={{ flexWrap: 'wrap' }}>{campo('pjug_goles_favor', 'Goles a favor')}{campo('pjug_goles_contra', 'Goles en contra')}{campo('pjug_perdidas', 'Pérdidas de balón')}
        <button onClick={() => ejecuta(async () => { await guardarEquipoPortero(uid, pid, v); setOk('Guardado.') })}>Guardar</button>{ok && <span role="status" className="muted">{ok}</span>}</div>
    </div>)
}

// ------------------------------------------------------------ Trabajo del portero (pestaña del expediente)
export function TrabajoPortero({ uid, j }) {
  const [filas, setFilas] = useState(null)
  const [conts, setConts] = useState([])
  const [t, setT] = useState({ fecha: hoy(), contenido_id: '', minutos: '', nota: '' })
  const [aviso, ejecuta] = useAviso()
  const cargar = useCallback(async () => setFilas(await leerTrabajoPortero(uid, j.id)), [uid, j.id])
  useEffect(() => { cargar().catch((e) => { setFilas([]); ejecuta(() => { throw e }) }); contenidosPortero(uid).then(setConts).catch(() => setConts([])) }, [cargar, uid]) // eslint-disable-line
  const resumen = useMemo(() => {
    const m = {}
    for (const f of filas || []) { const x = (m[f.codigo] ||= { codigo: f.codigo, contenido: f.contenido, veces: 0, minutos: 0 }); x.veces++; x.minutos += f.minutos || 0 }
    return Object.values(m).sort((a, b) => a.codigo.localeCompare(b.codigo))
  }, [filas])
  return (
    <div className="form">
      <Aviso t={aviso} />
      <p className="muted" style={{ margin: 0 }}>Qué contenidos del currículo de porteros se han trabajado con este portero y cuándo. Es un registro de trabajo, no una evaluación. Las estadísticas de partido están en Deportiva y en Evolución.</p>
      {!conts.length ? <div className="aviso">No hay contenidos de portero (POR.*) cargados en el catálogo. Los carga el grupo de trabajo; la semilla opcional <code>18_semilla_porteros.sql</code> es una propuesta sin validar.</div> : (
        <form className="form tarjeta" onSubmit={(e) => { e.preventDefault(); ejecuta(async () => { await crearTrabajoPortero(uid, { ...t, jugador_id: j.id, seleccion_id: j.seleccion }); setT({ ...t, nota: '', minutos: '' }) }, cargar) }}>
          <div className="dos"><label>Fecha<input type="date" required value={t.fecha} onChange={(e) => setT({ ...t, fecha: e.target.value })} /></label>
            <label>Contenido<select required value={t.contenido_id} onChange={(e) => setT({ ...t, contenido_id: e.target.value })}><option value="">Elegir…</option>{conts.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.titulo}</option>)}</select></label></div>
          <div className="dos"><label>Minutos<input type="number" min="1" max="300" value={t.minutos} onChange={(e) => setT({ ...t, minutos: e.target.value })} /></label>
            <label>Nota<input maxLength={300} value={t.nota} onChange={(e) => setT({ ...t, nota: e.target.value })} /></label></div>
          <button className="p" type="submit">Registrar trabajo</button>
        </form>)}
      {resumen.length > 0 && <div className="marco"><table><thead><tr><th>Contenido</th><th>Veces</th><th>Minutos registrados</th></tr></thead><tbody>
        {resumen.map((r) => <tr key={r.codigo} style={{ cursor: 'default' }}><td>{r.codigo} · {r.contenido}</td><td>{r.veces}</td><td>{r.minutos || '—'}</td></tr>)}</tbody></table></div>}
      {filas?.length ? <ol className="lista">{filas.map((f) => <li key={f.id}><b>{f.fecha}</b> · {f.codigo} {f.contenido}{f.minutos ? ` · ${f.minutos} min` : ''}{f.nota && <div className="muted">{f.nota}</div>} <button onClick={() => ejecuta(() => borrarTrabajoPortero(uid, f.id), cargar)}>Quitar</button></li>)}</ol> : filas && <p className="muted">Sin trabajo registrado.</p>}
    </div>)
}

// ------------------------------------------------------------ Clips de vídeo (ruta propia)
export function Clips({ uid, sel }) {
  const [d, setD] = useState(null)
  const [c, setC] = useState({ titulo: '', url: '', ini: '', fin: '', jugador_id: '', partido_id: '', concepto_id: '', autorizado: false, nota: '' })
  const [aviso, ejecuta] = useAviso()
  const cargar = useCallback(async () => { try { setD(await listarClips(uid, sel)) } catch (e) { setD({ clips: [], conceptos: [], partidos: [], jugadores: [] }); ejecuta(() => { throw e }) } }, [uid, sel]) // eslint-disable-line
  useEffect(() => { setD(null); cargar() }, [cargar])
  const ini = aSegundos(c.ini), fin = c.fin === '' ? null : aSegundos(c.fin)
  const valido = c.titulo.trim().length >= 3 && /^https:\/\//i.test(c.url) && ini != null && (c.fin === '' || (fin != null && fin > ini)) && c.autorizado
  return (
    <>
      <h1>Clips de vídeo</h1>
      <p className="sub">Referencias a un minuto de un vídeo alojado fuera de RedSala. <b>No se guarda el vídeo</b>, solo el enlace https, el tramo y a qué jugador o concepto se refiere. Selección activa: {SEL[sel] || sel}.</p>
      <div className="aviso rojo"><b>Imagen de menores.</b> Para guardar un clip tienes que declarar que tienes autorización para usar ese vídeo. La revisión de protección de datos sobre la imagen de menores está pendiente: hasta entonces, usa vídeos de uso interno ya autorizado.</div>
      <Aviso t={aviso} />
      <form className="form tarjeta" onSubmit={(e) => { e.preventDefault(); ejecuta(async () => { await crearClip(uid, { ...c, seleccion: sel, inicio_seg: ini, fin_seg: fin ?? '' }); setC({ ...c, titulo: '', url: '', ini: '', fin: '', nota: '', autorizado: false }) }, cargar) }}>
        <h2>Nuevo clip</h2>
        <div className="dos"><label>Título<input required minLength={3} maxLength={120} value={c.titulo} onChange={(e) => setC({ ...c, titulo: e.target.value })} /></label>
          <label>Enlace (https)<input required type="url" placeholder="https://…" value={c.url} onChange={(e) => setC({ ...c, url: e.target.value })} /></label></div>
        <div className="dos"><label>Desde (m:ss o segundos)<input required value={c.ini} placeholder="12:30" onChange={(e) => setC({ ...c, ini: e.target.value })} /></label>
          <label>Hasta (opcional)<input value={c.fin} placeholder="12:48" onChange={(e) => setC({ ...c, fin: e.target.value })} /></label></div>
        <div className="dos"><label>Jugador (opcional)<select value={c.jugador_id} onChange={(e) => setC({ ...c, jugador_id: e.target.value })}><option value="">Ninguno</option>{(d?.jugadores || []).map((x) => <option key={x.id} value={x.id}>{x.nombre} {x.apellidos}</option>)}</select></label>
          <label>Concepto (opcional)<select value={c.concepto_id} onChange={(e) => setC({ ...c, concepto_id: e.target.value })}><option value="">Ninguno</option>{(d?.conceptos || []).map((x) => <option key={x.id} value={x.id}>{x.codigo} · {x.nombre}</option>)}</select></label></div>
        <label>Partido (opcional)<select value={c.partido_id} onChange={(e) => setC({ ...c, partido_id: e.target.value })}><option value="">Ninguno</option>{(d?.partidos || []).map((x) => <option key={x.id} value={x.id}>{x.fecha} · {x.rival || 'sin rival'}</option>)}</select></label>
        <label>Nota<input maxLength={300} value={c.nota} onChange={(e) => setC({ ...c, nota: e.target.value })} /></label>
        <label className="chk" style={{ display: 'flex' }}><input type="checkbox" checked={c.autorizado} onChange={(e) => setC({ ...c, autorizado: e.target.checked })} /> Declaro que tengo autorización para usar este vídeo, incluida la imagen de los menores que aparezcan.</label>
        <button className="p" type="submit" disabled={!valido}>Guardar clip</button>
      </form>
      <div className="marco"><table><thead><tr><th>Clip</th><th>Tramo</th><th>Jugador</th><th>Concepto</th><th>Partido</th><th></th></tr></thead><tbody>
        {(d?.clips || []).map((x) => <tr key={x.id} style={{ cursor: 'default' }}><td style={{ whiteSpace: 'normal' }}><a href={x.url} target="_blank" rel="noopener noreferrer"><b>{x.titulo}</b></a>{x.nota && <div className="muted">{x.nota}</div>}</td>
          <td>{mmss(x.inicio_seg)}{x.fin_seg != null ? `–${mmss(x.fin_seg)}` : ''}</td><td>{x.jugador || '—'}</td><td>{x.concepto || '—'}</td><td>{x.partido || '—'}</td>
          <td><button onClick={() => ejecuta(() => borrarClip(uid, x.id), cargar)}>Quitar</button></td></tr>)}
        {d && !d.clips.length && <tr style={{ cursor: 'default' }}><td colSpan="6" className="muted">Sin clips.</td></tr>}</tbody></table></div>
    </>)
}

// ------------------------------------------------------------ Feedback individual (pestaña del expediente)
const CONTEXTOS = [['sesion', 'Sesión'], ['partido', 'Partido'], ['concentracion', 'Concentración'], ['otro', 'Otro']]
export function Feedback({ uid, j }) {
  const [lista, setLista] = useState(null)
  const vacio = { fecha: hoy(), contexto: 'sesion', fortaleza: '', mejora_1: '', mejora_2: '', mejora_3: '' }
  const [f, setF] = useState(vacio)
  const [solo, setSolo] = useState(null)
  const [aviso, ejecuta] = useAviso()
  const cargar = useCallback(async () => setLista(await listarFeedback(uid, j.id)), [uid, j.id])
  useEffect(() => { cargar().catch((e) => { setLista([]); ejecuta(() => { throw e }) }) }, [cargar]) // eslint-disable-line
  const imprimir = (id) => { setSolo(id); setTimeout(() => { window.print(); setSolo(null) }, 60) }
  const visibles = (lista || []).filter((x) => !solo || x.id === solo)
  return (
    <div className="form">
      <div className="no-imprimir">
        <Aviso t={aviso} />
        <p className="muted" style={{ margin: 0 }}>Hoja breve para el jugador: una fortaleza y de 1 a 3 puntos a mejorar, en lenguaje claro. Un borrador solo lo ve su autor; al cerrarlo lo ve el cuerpo técnico del jugador. <b>RedSala no entrega nada al jugador ni a su familia</b>: si imprimes la hoja para dársela a un menor, esa decisión es vuestra y está pendiente de revisión de protección de datos.</p>
        <form className="form tarjeta" onSubmit={(e) => { e.preventDefault(); ejecuta(async () => { await crearFeedback(uid, { ...f, jugador_id: j.id, seleccion_id: j.seleccion }); setF(vacio) }, cargar) }}>
          <div className="dos"><label>Fecha<input type="date" required value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} /></label>
            <label>Contexto<select value={f.contexto} onChange={(e) => setF({ ...f, contexto: e.target.value })}>{CONTEXTOS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label></div>
          <label>Lo que hace bien (opcional)<input maxLength={300} value={f.fortaleza} onChange={(e) => setF({ ...f, fortaleza: e.target.value })} /></label>
          <label>Punto a mejorar 1<input required minLength={3} maxLength={300} value={f.mejora_1} onChange={(e) => setF({ ...f, mejora_1: e.target.value })} /></label>
          <label>Punto a mejorar 2 (opcional)<input maxLength={300} value={f.mejora_2} onChange={(e) => setF({ ...f, mejora_2: e.target.value })} /></label>
          <label>Punto a mejorar 3 (opcional)<input maxLength={300} value={f.mejora_3} onChange={(e) => setF({ ...f, mejora_3: e.target.value })} /></label>
          <button className="p" type="submit">Guardar borrador</button>
        </form>
      </div>
      {visibles.map((x) => (
        <div key={x.id} className="tarjeta" style={{ marginTop: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <b>{x.fecha} · {CONTEXTOS.find(([k]) => k === x.contexto)?.[1]}</b>
            <span><span className={'chip ' + (x.estado === 'cerrado' ? 'e-convocado' : 'e-prioritario')}>{x.estado}</span> <span className="muted">{x.autor}</span></span></div>
          {x.fortaleza && <p style={{ margin: '6px 0 0' }}><b>Lo que haces bien:</b> {x.fortaleza}</p>}
          <p style={{ margin: '6px 0 0' }}><b>Para mejorar:</b></p>
          <ol style={{ margin: '2px 0 0' }}>{[x.mejora_1, x.mejora_2, x.mejora_3].filter(Boolean).map((m, i) => <li key={i}>{m}</li>)}</ol>
          <div className="herr no-imprimir" style={{ margin: '8px 0 0' }}>
            {x.estado === 'borrador' && x.autor_id === x.yo && <><button onClick={() => ejecuta(() => cerrarFeedback(uid, x.id), cargar)}>Cerrar (queda visible para el cuerpo técnico)</button><button onClick={() => window.confirm('¿Borrar este borrador?') && ejecuta(() => borrarFeedback(uid, x.id), cargar)}>Borrar borrador</button></>}
            {x.estado === 'cerrado' && <button onClick={() => imprimir(x.id)}>Imprimir hoja</button>}</div>
        </div>))}
      {lista && !lista.length && <p className="muted no-imprimir">Sin feedback visible para este jugador.</p>}
    </div>)
}
