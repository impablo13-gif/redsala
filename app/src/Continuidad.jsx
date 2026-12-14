import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  SELECCIONES, TEMPORADA, repartoVentanas, planificarElemento, arranqueConcentracion, seguimientoDesde, ultimaVentanaFinalizada, miembrosSeleccion, listarAgenda, crearAgenda, resolverAgenda,
  listarAcuerdos, crearAcuerdo, estadoAcuerdo, resumenSemana, torneoDatos, calidadRed, cargarBase, listarCampeonatos, porEncima,
} from './db.js'
import { msg } from './Staff.jsx'
import { PuntosCiegos } from './Defensa.jsx'

const SEL = Object.fromEntries(SELECCIONES)
const hoyISO = () => new Date().toISOString().slice(0, 10)
const dias = (a, b = hoyISO()) => Math.round((new Date(b) - new Date(a)) / 86400000)
const fd = (s) => (s ? String(s).slice(0, 10) : '—')
const guardado = (k, def) => { try { const v = localStorage.getItem(k); return v == null ? def : JSON.parse(v) } catch { return def } }
const guarda = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* sin almacenamiento */ } }
const Aviso = ({ t }) => (t ? <div className="aviso" role="alert">{t}</div> : null)
function useAviso() {
  const [aviso, setAviso] = useState('')
  const ejecuta = async (fn, despues) => { try { await fn(); setAviso(''); if (despues) await despues() } catch (e) { setAviso(msg(e)) } }
  return [aviso, ejecuta]
}

// ------------------------------------------------------------ Arranque de una concentración (pestaña del expediente)
export function Arranque({ uid, cid }) {
  const [d, setD] = useState(undefined)
  const [aviso, ejecuta] = useAviso()
  useEffect(() => { setD(undefined); arranqueConcentracion(uid, cid).then(setD).catch((e) => { setD(null); ejecuta(() => { throw e }) }) }, [uid, cid]) // eslint-disable-line
  if (d === undefined) return <p className="muted">Cargando…</p>
  if (!d) return <Aviso t={aviso || 'No se pudo cargar el resumen de arranque.'} />
  const p = d.prev
  return (
    <div className="form">
      <Aviso t={aviso} />
      <p className="muted" style={{ margin: 0 }}>Todo lo que hace falta para retomar el trabajo en esta ventana, reunido de lo que ya está registrado. No hay valoraciones: son hechos.</p>
      <div className="tarjeta"><h3 style={{ marginTop: 0 }}>Ventana anterior</h3>
        {p ? <><p style={{ margin: 0 }}><b>{p.titulo}</b> · {p.inicio} → {p.fin}</p>
          {p.conclusiones && <p style={{ margin: '6px 0 0' }}><b>Conclusiones:</b> {p.conclusiones}</p>}
          {p.aspectos_mejora && <p style={{ margin: '6px 0 0' }}><b>Aspectos de mejora:</b> {p.aspectos_mejora}</p>}
          {p.objetivos_cumplidos && <p style={{ margin: '6px 0 0' }}><b>Objetivos cumplidos:</b> {p.objetivos_cumplidos}</p>}</>
          : <p className="muted" style={{ margin: 0 }}>No hay una concentración anterior finalizada de esta selección. El seguimiento de abajo cuenta todo el histórico.</p>}</div>
      {p && <div className="tarjeta"><h3 style={{ marginTop: 0 }}>Qué había que retomar</h3>
        {d.retomar.length ? <ul className="lista">{d.retomar.map((r, i) => <li key={i}><b>{r.objetivo_principal}</b>: {r.retomar}</li>)}</ul> : <p className="muted" style={{ margin: 0 }}>Ninguna sesión de esa ventana tiene anotado «qué retomar».</p>}
        <h4 style={{ marginBottom: 4 }}>Planificado y no trabajado</h4>
        {d.pendientesPrev.length ? <ul className="lista">{d.pendientesPrev.map((r, i) => <li key={i}>{r.elemento}</li>)}</ul> : <p className="muted" style={{ margin: 0 }}>Nada planificado quedó sin trabajar (o no había planificación ni registro de sesiones).</p>}
        <h4 style={{ marginBottom: 4 }}>Quiénes estuvieron convocados</h4>
        <p style={{ margin: 0 }}>{d.estuvieron.length ? d.estuvieron.map((x) => x.nombre).join(', ') : <span className="muted">Sin convocatoria vinculada a esa concentración.</span>}</p></div>}
      <div className="tarjeta"><h3 style={{ marginTop: 0 }}>Contenidos planificados para esta ventana</h3>
        {d.planificadosAqui.length ? <ul className="lista">{d.planificadosAqui.map((x, i) => <li key={i}>{x.titulo}</li>)}</ul> : <p className="muted" style={{ margin: 0 }}>Ninguno. Se planifican en «Contenidos por ventana».</p>}</div>
      <div className="tarjeta"><h3 style={{ marginTop: 0 }}>Jugadores desde la última vez ({d.desde === '1900-01-01' ? 'todo el histórico' : 'desde ' + d.desde})</h3>
        <div className="marco"><table><thead><tr><th>Jugador</th><th>Observaciones</th><th>Última</th><th>Cambios de club</th></tr></thead><tbody>
          {d.seguimiento.map((s) => <tr key={s.jugador_id} style={{ cursor: 'default' }}><td><b>{s.nombre}</b></td><td>{s.observaciones}</td><td>{fd(s.ultima)}</td><td>{s.cambios_club || 0}</td></tr>)}
          {!d.seguimiento.length && <tr style={{ cursor: 'default' }}><td colSpan="4" className="muted">Sin jugadores en la selección.</td></tr>}</tbody></table></div></div>
      <div className="tarjeta"><h3 style={{ marginTop: 0 }}>Acuerdos pendientes del cuerpo técnico</h3>
        {d.acuerdos.length ? <ul className="lista">{d.acuerdos.map((a) => <li key={a.id}><b>{a.titulo}</b> · {a.responsable}{a.vence ? ` · vence ${a.vence}` : ''}</li>)}</ul> : <p className="muted" style={{ margin: 0 }}>Ninguno pendiente.</p>}</div>
    </div>)
}

// ------------------------------------------------------------ Contenidos por ventana (ruta)
export function Ventanas({ uid, sel }) {
  const [filas, setFilas] = useState(null)
  const [aviso, ejecuta] = useAviso()
  const cargar = useCallback(async () => { try { setFilas(await repartoVentanas(uid, sel)) } catch (e) { setFilas([]); ejecuta(() => { throw e }) } }, [uid, sel]) // eslint-disable-line
  useEffect(() => { setFilas(null); cargar() }, [cargar])
  const { elementos, ventanas, celda } = useMemo(() => {
    const el = [], ve = [], m = {}
    for (const f of filas || []) {
      if (!el.some((x) => x.id === f.elemento_id)) el.push({ id: f.elemento_id, t: f.elemento, tipo: f.tipo, momento: f.momento })
      if (!ve.some((x) => x.id === f.concentracion_id)) ve.push({ id: f.concentracion_id, t: f.ventana, inicio: f.inicio, estado: f.estado })
      m[f.elemento_id + '|' + f.concentracion_id] = f
    }
    ve.sort((a, b) => a.inicio.localeCompare(b.inicio))
    return { elementos: el, ventanas: ve, celda: (e, v) => m[e + '|' + v] }
  }, [filas])
  const sinVentana = elementos.filter((e) => ventanas.every((v) => { const c = celda(e.id, v.id); return !c.planificado && !c.trabajado }))
  return (
    <>
      <h1>Contenidos por ventana</h1>
      <p className="sub">Qué elementos del modelo de {SEL[sel] || sel} se planifican en cada concentración o torneo de la temporada {TEMPORADA}, y qué se trabajó de verdad. Con pocas ventanas al año, cada una tiene que repartirse con intención.</p>
      <Aviso t={aviso} />
      {filas && !filas.length && <div className="aviso">No hay modelo de juego de esta selección en la temporada, o no hay concentraciones. Crea el modelo en «Modelo de juego» y las ventanas en «Concentraciones».</div>}
      {elementos.length > 0 && (
        <>
          <div className="marco"><table><thead><tr><th>Elemento del modelo</th>{ventanas.map((v) => <th key={v.id} title={v.estado}>{v.t}<div className="muted" style={{ fontWeight: 400 }}>{fd(v.inicio)}</div></th>)}</tr></thead><tbody>
            {elementos.map((e) => <tr key={e.id} style={{ cursor: 'default' }}><td style={{ whiteSpace: 'normal' }}><b>{e.t}</b> <span className="muted">· {e.tipo}</span></td>
              {ventanas.map((v) => { const c = celda(e.id, v.id); const cerrada = v.estado === 'finalizada'
                return <td key={v.id}>
                  <button aria-pressed={c.planificado} disabled={cerrada} className={c.planificado ? 'on' : ''} title={cerrada ? 'Ventana finalizada' : c.planificado ? 'Quitar de la planificación' : 'Planificar en esta ventana'}
                    onClick={() => ejecuta(() => planificarElemento(uid, v.id, e.id, !c.planificado), cargar)}>{c.planificado ? '● planificado' : '○'}</button>
                  {c.trabajado && <span className="chip e-convocado" title="Una sesión de esa ventana lo trabajó, según su registro"> trabajado</span>}
                </td> })}</tr>)}</tbody></table></div>
          <div className="tarjeta" style={{ marginTop: 12 }}><h3 style={{ marginTop: 0 }}>Sin ninguna ventana asignada ({sinVentana.length})</h3>
            {sinVentana.length ? <p style={{ margin: 0 }}>{sinVentana.map((e) => e.t).join(' · ')}</p> : <p className="muted" style={{ margin: 0 }}>Todos los elementos tienen al menos una ventana planificada o trabajada.</p>}
            <p className="muted" style={{ marginBottom: 0 }}>«Trabajado» sale de las sesiones enlazadas a la concentración y de su registro por tarea (hecha o modificada, no omitida), no de lo planificado.</p></div>
        </>)}
    </>)
}

// ------------------------------------------------------------ Seguimiento desde la última vez (ruta)
export function DesdeUltimaVez({ uid, sel }) {
  const [desde, setDesde] = useState('')
  const [ultima, setUltima] = useState(undefined)
  const [filas, setFilas] = useState(null)
  const [umbral, setUmbral] = useState(() => guardado('redsala.diasSinVer', 60))
  const [soloAvisos, setSoloAvisos] = useState(false)
  const [aviso, ejecuta] = useAviso()
  useEffect(() => { setUltima(undefined); ultimaVentanaFinalizada(uid, sel).then((u) => { setUltima(u); setDesde(u?.fin || '') }).catch(() => { setUltima(null) }) }, [uid, sel])
  const [encima, setEncima] = useState({})
  useEffect(() => { porEncima(uid, sel).then(setEncima).catch(() => setEncima({})) }, [uid, sel])
  useEffect(() => { if (ultima === undefined) return; setFilas(null); seguimientoDesde(uid, sel, desde).then(setFilas).catch((e) => { setFilas([]); ejecuta(() => { throw e }) }) }, [uid, sel, desde, ultima]) // eslint-disable-line
  const cambia = (v) => { setUmbral(v); guarda('redsala.diasSinVer', Number(v) || 0) }
  const conDias = (filas || []).map((f) => ({ ...f, sinVer: f.ultima ? dias(f.ultima) : null }))
  const visibles = soloAvisos ? conDias.filter((f) => f.sinVer == null || f.sinVer > Number(umbral)) : conDias
  const territorios = useMemo(() => { const m = {}; for (const f of conDias) { const k = f.territorio || 'Sin territorio'; const x = (m[k] ||= { n: 0, vistos: 0 }); x.n++; if (f.observaciones > 0) x.vistos++ } return Object.entries(m).sort((a, b) => a[0].localeCompare(b[0])) }, [filas]) // eslint-disable-line
  return (
    <>
      <h1>Seguimiento desde la última vez</h1>
      <p className="sub">Por cada jugador de {SEL[sel] || sel}: observaciones desde una fecha, la última vez que se le vio, cambios de club y cuándo toca verlo. Hechos registrados; sin clasificación.</p>
      <Aviso t={aviso} />
      <div className="herr" style={{ flexWrap: 'wrap' }}>
        <label>Contar desde<input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
        <span className="muted">{ultima ? `Por defecto, el fin de la última ventana finalizada: «${ultima.titulo}» (${ultima.fin}).` : 'No hay ventana finalizada: se cuenta todo el histórico salvo que elijas fecha.'}</span>
        <label title="Supuesto mío, ajustable: a partir de cuántos días sin verlo se avisa">Avisar si hace más de (días)<input type="number" min="1" max="730" style={{ width: 80 }} value={umbral} onChange={(e) => cambia(e.target.value)} /></label>
        <label className="chk" style={{ display: 'flex' }}><input type="checkbox" checked={soloAvisos} onChange={(e) => setSoloAvisos(e.target.checked)} /> Solo los que superan el umbral o nunca se han visto</label></div>
      <div className="marco"><table><thead><tr><th>Jugador</th><th>Club</th><th>Observ. desde</th><th>Última vez</th><th>Días sin verlo</th><th>Cambios de club</th><th>Próxima prevista</th></tr></thead><tbody>
        {visibles.map((f) => <tr key={f.jugador_id} style={{ cursor: 'default' }}><td><b>{f.nombre}</b>{encima[f.jugador_id] && <span className="chip p-media" title="Por edad es de una categoría inferior"> ↑ {SEL[encima[f.jugador_id]]}</span>}</td><td>{f.club || '—'}</td><td>{f.observaciones}</td><td>{fd(f.ultima)}</td>
          <td>{f.sinVer == null ? <span className="chip p-media">nunca visto</span> : <>{f.sinVer}{f.sinVer > Number(umbral) && <span className="chip p-media"> supera el umbral</span>}</>}</td><td>{f.cambios_club || 0}</td><td>{fd(f.proxima)}{f.proxima && f.proxima < hoyISO() && <span className="chip p-alta"> vencida</span>}</td></tr>)}
        {filas && !visibles.length && <tr style={{ cursor: 'default' }}><td colSpan="7" className="muted">Nada que mostrar.</td></tr>}</tbody></table></div>
      {territorios.length > 0 && <div className="tarjeta" style={{ marginTop: 12 }}><h3 style={{ marginTop: 0 }}>Por territorio</h3>
        <div className="marco"><table><thead><tr><th>Comunidad</th><th>Jugadores</th><th>Con alguna observación desde la fecha</th></tr></thead><tbody>{territorios.map(([k, v]) => <tr key={k} style={{ cursor: 'default' }}><td>{k}</td><td>{v.n}</td><td>{v.vistos}</td></tr>)}</tbody></table></div></div>}
      <p className="muted">El umbral de días es una suposición mía; RedSala no sabe cuánto es «mucho» en tu trabajo. Cámbialo y se recuerda en este navegador.</p>
    </>)
}

// ------------------------------------------------------------ Agenda de observación (ruta)
export function Agenda({ uid, sel }) {
  const [filas, setFilas] = useState(null)
  const [base, setBase] = useState([])
  const [miembros, setMiembros] = useState([])
  const [a, setA] = useState({ jugador_id: '', fecha: hoyISO(), lugar: '', competicion: '', responsable_id: '', nota: '' })
  const [aviso, ejecuta] = useAviso()
  const cargar = useCallback(async () => { try { setFilas(await listarAgenda(uid, sel)) } catch (e) { setFilas([]); ejecuta(() => { throw e }) } }, [uid, sel]) // eslint-disable-line
  useEffect(() => { setFilas(null); cargar(); miembrosSeleccion(uid, sel).then(setMiembros).catch(() => setMiembros([])); cargarBase(uid).then((b) => setBase(b.jugadores.filter((j) => j.seleccion === sel))).catch(() => setBase([])) }, [cargar, uid, sel])
  const carga = useMemo(() => { const m = {}; for (const f of filas || []) if (f.estado === 'pendiente') m[f.responsable] = (m[f.responsable] || 0) + 1; return Object.entries(m) }, [filas])
  return (
    <>
      <h1>Agenda de observación</h1>
      <p className="sub">Quién ve a quién, cuándo y dónde, para no duplicar visitas ni dejar jugadores sin ver. Una observación hecha o cancelada ya no se modifica. Al hacerla, registra lo visto en el expediente del jugador.</p>
      <Aviso t={aviso} />
      <form className="form tarjeta" onSubmit={(e) => { e.preventDefault(); ejecuta(async () => { await crearAgenda(uid, { ...a, seleccion: sel }); setA({ ...a, jugador_id: '', lugar: '', competicion: '', nota: '' }) }, cargar) }}>
        <h2>Nueva observación prevista</h2>
        <div className="dos"><label>Jugador<select required value={a.jugador_id} onChange={(e) => setA({ ...a, jugador_id: e.target.value })}><option value="">Elegir…</option>{base.map((j) => <option key={j.id} value={j.id}>{j.nombre} {j.apellidos}</option>)}</select></label>
          <label>Responsable<select required value={a.responsable_id} onChange={(e) => setA({ ...a, responsable_id: e.target.value })}><option value="">Elegir…</option>{miembros.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}</select></label></div>
        <div className="dos"><label>Fecha<input type="date" required value={a.fecha} onChange={(e) => setA({ ...a, fecha: e.target.value })} /></label><label>Lugar<input maxLength={160} value={a.lugar} onChange={(e) => setA({ ...a, lugar: e.target.value })} /></label></div>
        <div className="dos"><label>Competición<input maxLength={100} value={a.competicion} onChange={(e) => setA({ ...a, competicion: e.target.value })} /></label><label>Nota<input maxLength={300} value={a.nota} onChange={(e) => setA({ ...a, nota: e.target.value })} /></label></div>
        <button className="p" type="submit">Añadir a la agenda</button>
      </form>
      {carga.length > 0 && <p className="muted">Pendientes por responsable: {carga.map(([n, c]) => `${n}: ${c}`).join(' · ')}</p>}
      <div className="marco"><table><thead><tr><th>Fecha</th><th>Jugador</th><th>Dónde</th><th>Responsable</th><th>Estado</th><th></th></tr></thead><tbody>
        {(filas || []).map((f) => <tr key={f.id} style={{ cursor: 'default' }}><td>{f.fecha}{f.estado === 'pendiente' && f.fecha < hoyISO() && <span className="chip p-alta"> vencida</span>}</td><td><b>{f.jugador}</b></td><td style={{ whiteSpace: 'normal' }}>{[f.lugar, f.competicion].filter(Boolean).join(' · ') || '—'}{f.nota && <div className="muted">{f.nota}</div>}</td><td>{f.responsable}</td>
          <td><span className={'chip ' + (f.estado === 'pendiente' ? 'e-prioritario' : f.estado === 'hecha' ? 'e-convocado' : 'p-baja')}>{f.estado}</span></td>
          <td>{f.estado === 'pendiente' && <><button onClick={() => ejecuta(() => resolverAgenda(uid, f.id, 'hecha'), cargar)}>Hecha</button> <button onClick={() => ejecuta(() => resolverAgenda(uid, f.id, 'cancelada'), cargar)}>Cancelar</button></>}</td></tr>)}
        {filas && !filas.length && <tr style={{ cursor: 'default' }}><td colSpan="6" className="muted">Sin observaciones previstas.</td></tr>}</tbody></table></div>
    </>)
}

// ------------------------------------------------------------ Cobertura por puestos (ruta)
export function Puestos({ uid, sel }) {
  const [js, setJs] = useState(null)
  const [min, setMin] = useState(() => guardado('redsala.minPuestos.' + sel, {}))
  const [estado, setEstado] = useState('')
  const [encima, setEncima] = useState({})
  const [aviso, ejecuta] = useAviso()
  useEffect(() => { porEncima(uid, sel).then(setEncima).catch(() => setEncima({})) }, [uid, sel])
  useEffect(() => { setJs(null); setMin(guardado('redsala.minPuestos.' + sel, {})); cargarBase(uid).then((b) => setJs(b.jugadores.filter((j) => j.seleccion === sel))).catch((e) => { setJs([]); ejecuta(() => { throw e }) }) }, [uid, sel]) // eslint-disable-line
  const cambia = (p, v) => { const n = { ...min, [p]: v === '' ? '' : Number(v) }; setMin(n); guarda('redsala.minPuestos.' + sel, n) }
  const lista = (js || []).filter((j) => !estado || j.estado === estado)
  const estados = [...new Set((js || []).map((j) => j.estado).filter(Boolean))]
  const puestos = [...new Set([...(js || []).map((j) => j.demarcacion_principal || 'Sin posición'), ...Object.keys(min)])].sort()
  const cuenta = (p) => lista.filter((j) => (j.demarcacion_principal || 'Sin posición') === p)
  const alt = (p) => lista.filter((j) => (j.demarcacion_principal || 'Sin posición') !== p && (j.posiciones_alternativas || []).includes(p))
  return (
    <>
      <h1>Cobertura por puestos</h1>
      <p className="sub">Cuántos jugadores de {SEL[sel] || sel} hay por posición y dónde puede haber huecos. Son recuentos de lo registrado, sin ranking ni recomendación de quién debe jugar.</p>
      <Aviso t={aviso} />
      <div className="herr"><label>Contar a los jugadores en estado<select value={estado} onChange={(e) => setEstado(e.target.value)}><option value="">Todos</option>{estados.map((x) => <option key={x} value={x}>{x}</option>)}</select></label></div>
      <div className="marco"><table><thead><tr><th>Puesto</th><th>Principal</th><th title="De los que figuran como principal, los que por edad son de una categoría inferior">De ellos, por encima de su edad</th><th>También lo pueden jugar</th><th title="Lo fijas tú; sin valor no se avisa">Mínimo deseado</th><th></th></tr></thead><tbody>
        {puestos.map((p) => { const n = cuenta(p).length, m = min[p]
          return <tr key={p} style={{ cursor: 'default' }}><td><b>{p}</b></td><td title={cuenta(p).map((j) => j.nombre + ' ' + j.apellidos).join(', ')}>{n}</td><td title={cuenta(p).filter((j) => encima[j.id]).map((j) => `${j.nombre} ${j.apellidos} (${SEL[encima[j.id]]})`).join(', ')}>{cuenta(p).filter((j) => encima[j.id]).length}</td><td title={alt(p).map((j) => j.nombre + ' ' + j.apellidos).join(', ')}>{alt(p).length}</td>
            <td><input type="number" min="0" max="20" style={{ width: 80 }} aria-label={`Mínimo deseado de ${p}`} value={m ?? ''} onChange={(e) => cambia(p, e.target.value)} /></td>
            <td>{m !== '' && m != null && n < m && <span className="chip p-alta">faltan {m - n}</span>}{m !== '' && m != null && n >= m && <span className="chip e-convocado">cubierto</span>}</td></tr> })}
        {js && !puestos.length && <tr style={{ cursor: 'default' }}><td colSpan="6" className="muted">Sin jugadores en esta selección.</td></tr>}</tbody></table></div>
      <p className="muted">La categoría la marca la edad: quien por edad es de una categoría inferior y juega aquí se cuenta (la selección en la que está) y se señala aparte. El mínimo deseado lo decides tú; RedSala no trae ninguno. «También lo pueden jugar» cuenta las posiciones alternativas registradas. Pasa el ratón sobre una cifra para ver los nombres.</p>
    </>)
}

// ------------------------------------------------------------ Acuerdos del cuerpo técnico (ruta)
const EST_AC = [['pendiente', 'Pendiente'], ['en_curso', 'En curso'], ['hecho', 'Hecho'], ['descartado', 'Descartado']]
export function Acuerdos({ uid, sel }) {
  const [filas, setFilas] = useState(null)
  const [miembros, setMiembros] = useState([])
  const [a, setA] = useState({ titulo: '', detalle: '', responsable_id: '', vence: '', origen: '' })
  const [aviso, ejecuta] = useAviso()
  const cargar = useCallback(async () => { try { setFilas(await listarAcuerdos(uid, sel)) } catch (e) { setFilas([]); ejecuta(() => { throw e }) } }, [uid, sel]) // eslint-disable-line
  useEffect(() => { setFilas(null); cargar(); miembrosSeleccion(uid, sel).then(setMiembros).catch(() => setMiembros([])) }, [cargar, uid, sel])
  return (
    <>
      <h1>Tareas y acuerdos del cuerpo técnico</h1>
      <p className="sub">Lo acordado en reuniones y videollamadas de {SEL[sel] || sel}, con responsable y fecha. A distancia, lo que no se apunta se olvida. Un acuerdo cerrado no se reabre.</p>
      <Aviso t={aviso} />
      <form className="form tarjeta" onSubmit={(e) => { e.preventDefault(); ejecuta(async () => { await crearAcuerdo(uid, { ...a, seleccion: sel }); setA({ ...a, titulo: '', detalle: '' }) }, cargar) }}>
        <h2>Nuevo acuerdo</h2>
        <label>Qué hay que hacer<input required minLength={3} maxLength={160} value={a.titulo} onChange={(e) => setA({ ...a, titulo: e.target.value })} /></label>
        <div className="dos"><label>Responsable<select required value={a.responsable_id} onChange={(e) => setA({ ...a, responsable_id: e.target.value })}><option value="">Elegir…</option>{miembros.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}</select></label>
          <label>Vence<input type="date" value={a.vence} onChange={(e) => setA({ ...a, vence: e.target.value })} /></label></div>
        <div className="dos"><label>Origen (reunión, llamada…)<input maxLength={120} value={a.origen} onChange={(e) => setA({ ...a, origen: e.target.value })} /></label><label>Detalle<input maxLength={600} value={a.detalle} onChange={(e) => setA({ ...a, detalle: e.target.value })} /></label></div>
        <button className="p" type="submit">Añadir acuerdo</button>
      </form>
      <div className="marco"><table><thead><tr><th>Acuerdo</th><th>Responsable</th><th>Vence</th><th>Estado</th></tr></thead><tbody>
        {(filas || []).map((f) => { const abierto = f.estado === 'pendiente' || f.estado === 'en_curso'
          return <tr key={f.id} style={{ cursor: 'default' }}><td style={{ whiteSpace: 'normal' }}><b>{f.titulo}</b>{f.origen && <span className="muted"> · {f.origen}</span>}{f.detalle && <div className="muted">{f.detalle}</div>}</td><td>{f.responsable}</td>
            <td>{fd(f.vence)}{abierto && f.vence && f.vence < hoyISO() && <span className="chip p-alta"> vencido</span>}</td>
            <td>{abierto ? <select aria-label={`Estado de ${f.titulo}`} value={f.estado} onChange={(e) => ejecuta(() => estadoAcuerdo(uid, f.id, e.target.value), cargar)}>{EST_AC.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select> : <span className="chip p-baja">{f.estado}</span>}</td></tr> })}
        {filas && !filas.length && <tr style={{ cursor: 'default' }}><td colSpan="4" className="muted">Sin acuerdos.</td></tr>}</tbody></table></div>
    </>)
}

// ------------------------------------------------------------ Resumen semanal (ruta)
export function Semana({ uid, sel, ir }) {
  const [d, setD] = useState(null)
  const [aviso, ejecuta] = useAviso()
  useEffect(() => { setD(null); resumenSemana(uid, sel).then(setD).catch((e) => { setD({}); ejecuta(() => { throw e }) }) }, [uid, sel]) // eslint-disable-line
  if (!d) return <p className="muted">Cargando…</p>
  const hoy = hoyISO(), en7 = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  const venc = (d.acuerdos || []).filter((a) => a.vence && a.vence < hoy), prox = (d.acuerdos || []).filter((a) => a.vence && a.vence >= hoy && a.vence <= en7), sin = (d.acuerdos || []).filter((a) => !a.vence)
  const enlace = (r, t) => <button onClick={() => ir(r)}>{t}</button>
  return (
    <>
      <h1>Resumen semanal</h1>
      <p className="sub">Qué ha cambiado y qué vence en los próximos días en {SEL[sel] || sel}. Solo hechos registrados.</p>
      <Aviso t={aviso} />
      <div className="tarjeta"><h2>Próximas ventanas y eventos (30 días)</h2>
        {d.ventanas?.length ? <ul className="lista">{d.ventanas.map((v) => <li key={v.id}><b>{v.titulo}</b> · {v.inicio} → {v.fin} <span className="chip">{v.estado}</span></li>)}</ul> : <p className="muted" style={{ margin: 0 }}>Sin concentraciones planificadas.</p>}
        {d.eventos?.length > 0 && <ul className="lista">{d.eventos.map((e) => <li key={e.id}>{String(e.inicio).slice(0, 16).replace('T', ' ')} · {e.titulo} <span className="chip">{e.tipo}</span>{e.lugar ? ` · ${e.lugar}` : ''}</li>)}</ul>}</div>
      <div className="tarjeta" style={{ marginTop: 12 }}><h2>Acuerdos del cuerpo técnico</h2>
        <p style={{ margin: 0 }}><b>{venc.length}</b> vencidos · <b>{prox.length}</b> vencen en 7 días · <b>{sin.length}</b> sin fecha</p>
        {[...venc, ...prox].length > 0 && <ul className="lista">{[...venc, ...prox].map((a) => <li key={a.id}>{a.titulo} · {a.responsable} · {a.vence}{a.vence < hoy && <span className="chip p-alta"> vencido</span>}</li>)}</ul>}
        {enlace('acuerdos', 'Ir a los acuerdos')}</div>
      <div className="tarjeta" style={{ marginTop: 12 }}><h2>Observación</h2>
        <p style={{ margin: 0 }}><b>{d.obs?.n ?? 0}</b> observaciones en los últimos 7 días ({d.obs?.jugadores ?? 0} jugadores) · <b>{d.vencidas ?? 0}</b> «próxima observación» vencidas</p>
        {d.agenda?.length > 0 ? <ul className="lista">{d.agenda.map((a) => <li key={a.id}>{a.fecha} · <b>{a.jugador}</b> · {a.responsable}{a.lugar ? ` · ${a.lugar}` : ''}{a.fecha < hoy && <span className="chip p-alta"> vencida</span>}</li>)}</ul> : <p className="muted">Nada pendiente en la agenda de los próximos 7 días.</p>}
        <div className="herr">{enlace('agenda', 'Agenda de observación')}{enlace('desde', 'Desde la última vez')}</div></div>
      <div className="tarjeta" style={{ marginTop: 12 }}><h2>Convocatorias</h2><p style={{ margin: 0 }}><b>{d.borradores ?? 0}</b> en borrador.</p>{enlace('conv', 'Ver convocatorias')}</div>
    </>)
}

// ------------------------------------------------------------ Preparar un torneo (ruta)
export function Torneo({ uid, sel }) {
  const [camps, setCamps] = useState(null)
  const [camp, setCamp] = useState('')
  const [d, setD] = useState(null)
  const [aviso, ejecuta] = useAviso()
  useEffect(() => { setCamps(null); setCamp(''); listarCampeonatos(uid, sel).then((x) => { setCamps(x); if (x[0]) setCamp(x[0].id) }).catch((e) => { setCamps([]); ejecuta(() => { throw e }) }) }, [uid, sel]) // eslint-disable-line
  useEffect(() => { if (!camp) { setD(null); return } setD(null); torneoDatos(uid, camp).then(setD).catch((e) => { setD({ partidos: [], minutos: [] }); ejecuta(() => { throw e }) }) }, [uid, camp]) // eslint-disable-line
  const c = camps?.find((x) => x.id === camp)
  const sinFicha = (d?.partidos || []).filter((p) => p.rival_id && !p.fichas).length, sinPlan = (d?.partidos || []).filter((p) => !p.plan).length
  return (
    <>
      <h1>Preparar el torneo</h1>
      <p className="sub">Un torneo corto con varios partidos seguidos, visto en conjunto: rival, ficha de scouting, plan de partido y minutos repartidos. Son comprobaciones de lo registrado.</p>
      <Aviso t={aviso} />
      <div className="herr"><label>Campeonato o torneo<select value={camp} onChange={(e) => setCamp(e.target.value)}>{(camps || []).map((x) => <option key={x.id} value={x.id}>{x.nombre} · {x.inicio || 's/f'}</option>)}</select></label></div>
      {camps && !camps.length && <div className="aviso">No hay campeonatos de esta selección. Créalos en «Campeonatos» y vincula sus partidos.</div>}
      {c && d && <>
        <p><b>{d.partidos.length}</b> partidos · <b>{sinFicha}</b> sin ficha de scouting del rival · <b>{sinPlan}</b> sin plan de partido</p>
        <div className="marco"><table><thead><tr><th>Fecha</th><th>Rival</th><th>Ficha de scouting</th><th>Plan de partido</th><th>ABP elegidas</th><th>Resultado</th></tr></thead><tbody>
          {d.partidos.map((p) => <tr key={p.id} style={{ cursor: 'default' }}><td>{p.fecha}</td><td><b>{p.rival || 'sin rival'}</b></td><td>{p.rival_id ? (p.fichas ? `${p.fichas} (última ${fd(p.ultima_ficha)})` : <span className="chip p-media">sin ficha</span>) : '—'}</td>
            <td>{p.plan ? p.plan : <span className="chip p-media">sin plan</span>}</td><td>{p.abp}</td><td>{p.estado === 'jugado' ? `${p.goles_favor} – ${p.goles_contra}` : '—'}</td></tr>)}
          {!d.partidos.length && <tr style={{ cursor: 'default' }}><td colSpan="6" className="muted">Este campeonato no tiene partidos vinculados.</td></tr>}</tbody></table></div>
        <h2>Minutos acumulados</h2>
        <div className="marco"><table><thead><tr><th>Jugador</th><th>Minutos</th><th>Partidos con minutos</th></tr></thead><tbody>
          {d.minutos.map((m) => <tr key={m.jugador_id} style={{ cursor: 'default' }}><td><b>{m.nombre}</b></td><td>{m.minutos ?? '—'}</td><td>{m.partidos_con_minutos} de {m.partidos_jugados}</td></tr>)}
          {!d.minutos.length && <tr style={{ cursor: 'default' }}><td colSpan="3" className="muted">Todavía no hay partidos jugados con estadísticas por jugador. «—» significa sin dato, no cero.</td></tr>}</tbody></table></div>
      </>}
    </>)
}

// ------------------------------------------------------------ Revisión de la red de seguimiento (ruta)
const PROBLEMAS = [
  ['sin_ficha', 'Sin ficha de scouting', 'No hay ficha de scouting del jugador.'],
  ['sin_observacion', 'Nunca observado', 'No hay ninguna observación registrada.'],
  ['sin_responsable', 'Ficha sin responsable', 'La ficha existe pero nadie figura como responsable del seguimiento.'],
  ['proxima_vencida', 'Próxima observación vencida', 'La fecha prevista de observación ya pasó.'],
  ['sin_territorio', 'Sin territorio', 'No consta comunidad autónoma ni provincia.'],
  ['posible_duplicado', 'Posible duplicado', 'Hay otro jugador visible con el mismo nombre, apellidos y fecha de nacimiento.'],
]
export function RedSeguimiento({ uid, sel }) {
  const [d, setD] = useState(null)
  const [encima, setEncima] = useState({})
  const [nombres, setNombres] = useState({})
  const [aviso, ejecuta] = useAviso()
  useEffect(() => { porEncima(uid, sel).then(async (m) => { setEncima(m); const b = await cargarBase(uid); setNombres(Object.fromEntries(b.jugadores.map((j) => [j.id, j.nombre + ' ' + j.apellidos]))) }).catch(() => setEncima({})) }, [uid, sel])
  useEffect(() => { setD(null); calidadRed(uid, sel).then(setD).catch((e) => { setD({ total: 0, por: {} }); ejecuta(() => { throw e }) }) }, [uid, sel]) // eslint-disable-line
  return (
    <>
      <h1>Revisión de la red de seguimiento</h1>
      <p className="sub">Comprobaciones de calidad de los datos de seguimiento de {SEL[sel] || sel}. Dicen qué falta o está duplicado; no dicen nada del valor de ningún jugador.</p>
      <Aviso t={aviso} />
      {d && <p><b>{d.total}</b> jugadores con pertenencia vigente.</p>}
      {d && PROBLEMAS.map(([k, t, desc]) => { const l = d.por[k] || []
        return <details key={k} className="tarjeta" style={{ marginBottom: 8 }} open={false}><summary><b>{t}</b> · <span className={'chip ' + (l.length ? 'p-media' : 'e-convocado')}>{l.length}</span></summary>
          <p className="muted">{desc}</p>{l.length ? <p style={{ margin: 0 }}>{l.map((x) => x.nombre).join(' · ')}</p> : <p style={{ margin: 0 }}>Ninguno.</p>}</details> })}
      <PuntosCiegos uid={uid} sel={sel} />
      {d && <details className="tarjeta" style={{ marginBottom: 8 }}><summary><b>Juegan por encima de su edad (informativo)</b> · <span className="chip">{Object.keys(encima).length}</span></summary>
        <p className="muted">La categoría la marca la edad. Estos jugadores están en {SEL[sel] || sel} pero por edad son de una categoría inferior (la que se indica). No es un error: es un hecho que conviene tener presente al valorar su seguimiento y su evolución.</p>
        {Object.keys(encima).length ? <ul className="lista">{Object.entries(encima).map(([id, c]) => <li key={id}>{nombres[id] || 'jugador no visible'} → categoría lógica {SEL[c] || c}</li>)}</ul> : <p style={{ margin: 0 }}>Ninguno.</p>}</details>}
    </>)
}
