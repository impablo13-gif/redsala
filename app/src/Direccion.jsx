// Coordinación de selecciones y dirección metodológica. Todo son HECHOS registrados (sí/no, cuántos); no hay semáforos con umbrales inventados,
// ni rankings entre selecciones o entre técnicos. Los permisos los decide la base de datos; si tu rol no puede ver algo, la pantalla lo dice.
import { useCallback, useEffect, useState } from 'react'
import {
  SELECCIONES, ETAPAS, rolesDireccion, cumplimientoSelecciones, conflictosCalendario, propuestasPromocion, pasarJugador, registroAccesos, implantacionModelo,
  tareasRecomendadas, proponerTareaRecomendada, decidirTareaRecomendada, listarExpectativas, crearExpectativa, actualizarExpectativa, borrarExpectativa, decidirExpectativa, avanceExpectativas,
  listarFormacion, crearRecursoFormacion, borrarRecursoFormacion, marcarVisto, desmarcarVisto,
} from './db.js'
import { Bloque, Barras, SinDatos } from './Graficos.jsx'

const SEL = Object.fromEntries(SELECCIONES), ETA = Object.fromEntries(ETAPAS)
const fd = (s) => (s ? String(s).slice(0, 10) : '—')
const fh = (s) => (s ? String(s).slice(0, 16).replace('T', ' ') : '—')

function mensaje(e) {
  const m = String(e?.message || e)
  if (/solo coordinación|solo administración|grupo de trabajo|solo el autor/.test(m)) return 'Tu rol no permite esta acción o consulta: ' + m.replace(/^error: /, '') + '.'
  if (/compromiso/.test(m)) return 'Antes de consultar el registro debes aceptar el compromiso del personal (Perfil y permisos).'
  if (/datos de salud/.test(m)) return 'El texto parece contener datos de salud: RedSala no los almacena. Reformúlalo sin ellos.'
  if (/acta/.test(m)) return 'Indica la referencia al acta del grupo de trabajo.'
  if (/comparte la tarea/.test(m)) return 'Comparte la tarea con tu selección antes de proponerla.'
  if (/ya está propuesta/.test(m)) return 'Esa tarea ya está propuesta o recomendada.'
  if (/row-level security|permission denied/.test(m)) return 'Tu rol no permite esta acción. Lo decide la base de datos, no la pantalla.'
  if (/check/i.test(m)) return 'Algún valor no es válido (revisa longitudes, enlace https:// y etapa).'
  return m
}
function usar(uid, cargarFn, vacio) {
  const [d, setD] = useState(null), [aviso, setAviso] = useState('')
  const cargar = useCallback(async () => { try { setD(await cargarFn(uid)); setAviso('') } catch (e) { setD(vacio); setAviso(mensaje(e)) } }, [uid]) // eslint-disable-line
  useEffect(() => { setD(null); cargar() }, [cargar])
  const ejecuta = async (fn) => { try { await fn(); setAviso(''); await cargar() } catch (e) { setAviso(mensaje(e)) } }
  return [d, aviso, ejecuta, setAviso]
}
const Cargando = () => <p className="muted">Cargando…</p>
const Alerta = ({ t }) => (t ? <div className="aviso" role="alert">{t}</div> : null)

// ---------------------------------------------------------------- Coordinación 1: cumplimiento por selección
export function Cumplimiento({ uid, setSel, ir }) {
  const [d, aviso] = usar(uid, cumplimientoSelecciones, [])
  if (!d) return <Cargando />
  const pend = (f) => [!f.etapa && 'sin etapa asignada', !f.modelo_version && 'sin modelo publicado', f.sin_ficha_scouting > 0 && `${f.sin_ficha_scouting} sin ficha de scouting`, f.revisiones_vencidas > 0 && `${f.revisiones_vencidas} revisión(es) vencida(s)`, f.incidencias_abiertas > 0 && `${f.incidencias_abiertas} incidencia(s) abierta(s)`].filter(Boolean)
  return (
    <>
      <h1>Cumplimiento por selección</h1>
      <p className="sub">Qué tiene cada selección y qué le falta, con hechos (sí/no, cuántos). <b>No es una puntuación ni un ranking</b>: el orden es el de las categorías.</p>
      <Alerta t={aviso} />
      <div className="marco"><table><thead><tr><th>Selección</th><th>Etapa</th><th>Plantilla</th><th>Modelo de juego</th><th>Fichas pendientes</th><th>Revisiones vencidas</th><th>Incidencias</th><th>Conv. publicadas</th><th>Próxima actividad</th><th>Pendiente</th></tr></thead><tbody>
        {d.map((f) => { const p = pend(f); return (
          <tr key={f.seleccion_id} style={{ cursor: 'pointer' }} onClick={() => { setSel(f.seleccion_id); ir('hoy') }} title="Abrir esta selección">
            <td><b>{f.nombre}</b></td><td>{f.etapa ? ETA[f.etapa] : <span className="chip p-media">sin asignar</span>}</td><td>{f.jugadores}</td>
            <td>{f.modelo_version ? <>v{f.modelo_version}{f.derivado_del_marco ? ' · del marco' : ''}</> : <span className="muted">sin publicar</span>}{f.hay_borrador && <span className="chip" style={{ marginLeft: 4 }}>borrador</span>}</td>
            <td>{f.sin_ficha_scouting}</td><td>{f.revisiones_vencidas}</td><td>{f.incidencias_abiertas}</td><td>{f.convocatorias_publicadas}</td>
            <td>{f.proximo_evento ? <>{f.proximo_evento} <span className="muted">· {fd(f.proximo_inicio)}</span></> : <span className="muted">—</span>}</td>
            <td>{p.length ? <span className="chip p-media">{p.length} punto(s)</span> : <span className="chip e-convocado">al día</span>}<div className="muted" style={{ fontSize: 12 }}>{p.join(' · ')}</div></td></tr>) })}
        {!d.length && <tr style={{ cursor: 'default' }}><td colSpan="10" className="muted">Tu rol no ve ninguna selección.</td></tr>}</tbody></table></div>
      <p className="muted" style={{ marginTop: 10 }}>«Al día» significa solo que ninguno de estos cinco puntos está pendiente; no valora la calidad del trabajo. Una plantilla de 0 puede ser normal al inicio de la temporada.</p>
    </>)
}

// ---------------------------------------------------------------- Coordinación 2: conflictos del calendario
const TIPO_CONF = { jugador: 'Jugador convocado a dos selecciones', lugar: 'Mismo lugar a la vez', tecnico: 'Mismo profesional en dos selecciones' }
export function Conflictos({ uid }) {
  const [dias, setDias] = useState(90)
  const [d, aviso] = usar(uid, (u) => conflictosCalendario(u, dias), [])
  useEffect(() => {}, [dias])
  if (!d) return <Cargando />
  return (
    <>
      <h1>Conflictos del calendario</h1>
      <p className="sub">Eventos de selecciones distintas que se pisan: el mismo jugador convocado a ambas, el mismo lugar o el mismo profesional. Si un evento no tiene hora de fin, se entiende que dura todo ese día.</p>
      <Alerta t={aviso} />
      <div className="herr"><span className="muted">Próximos</span><select aria-label="Horizonte en días" value={dias} onChange={(e) => setDias(Number(e.target.value))}><option value={30}>30 días</option><option value={90}>90 días</option><option value={180}>180 días</option></select></div>
      {d.length === 0 ? <div className="tarjeta"><SinDatos texto="No hay conflictos en ese periodo con los eventos y convocatorias publicadas que hay registrados." /></div> : (
        <div className="marco"><table><thead><tr><th>Tipo</th><th>Quién</th><th>Evento A</th><th>Evento B</th><th>Desde</th></tr></thead><tbody>
          {d.map((c, i) => <tr key={i} style={{ cursor: 'default' }}><td><span className="chip p-alta">{TIPO_CONF[c.tipo]}</span></td><td>{c.quien || '—'}</td>
            <td><b>{SEL[c.seleccion_a]}</b> · {c.titulo_a}</td><td><b>{SEL[c.seleccion_b]}</b> · {c.titulo_b}</td><td>{fh(c.inicio)}</td></tr>)}</tbody></table></div>)}
      <p className="muted" style={{ marginTop: 10 }}>Solo cuenta convocatorias <b>publicadas</b> (no borradores ni bajas) y eventos con selección. Un conflicto no impide nada: es un aviso para que lo resuelva la coordinación.</p>
    </>)
}

// ---------------------------------------------------------------- Coordinación 3: promociones entre categorías
export function Promociones({ uid }) {
  const [d, aviso, ejecuta] = usar(uid, propuestasPromocion, [])
  if (!d) return <Cargando />
  return (
    <>
      <h1>Promociones entre categorías</h1>
      <p className="sub">Jugadores cuya fecha de nacimiento queda fuera del límite de su selección actual, y las selecciones de su rama que sí los admiten. El límite de cada categoría viene del registro de límites de edad (con su fuente).</p>
      <Alerta t={aviso} />
      {d.length === 0 ? <div className="tarjeta"><SinDatos texto="Ningún jugador está fuera del límite de edad de su selección." /></div> : (
        <div className="marco"><table><thead><tr><th>Jugador</th><th>Selección actual</th><th>Nacimiento</th><th>Límite actual</th><th>Pasar a…</th></tr></thead><tbody>
          {d.map((p) => <tr key={p.jugador_id} style={{ cursor: 'default' }}><td><b>{p.jugador}</b></td><td>{SEL[p.seleccion_actual]}</td><td>{p.anio_nacimiento}</td><td>nacidos en {p.anio_limite} o después</td>
            <td>{p.candidatas.length ? p.candidatas.map((s) => <button key={s} onClick={() => window.confirm(`¿Pasar a ${p.jugador} de ${SEL[p.seleccion_actual]} a ${SEL[s]}? Se cierra su pertenencia actual y se abre la nueva; el historial se conserva.`) && ejecuta(() => pasarJugador(uid, p.jugador_id, s))}>{SEL[s]}</button>) : <span className="muted">ninguna selección de su rama lo admite</span>}</td></tr>)}</tbody></table></div>)}
      <p className="muted" style={{ marginTop: 10 }}>Pasar a un jugador es una decisión de la coordinación: queda en la auditoría. Si el límite de una categoría es un supuesto por defecto, confírmalo en las bases del campeonato antes de mover a nadie.</p>
    </>)
}

// ---------------------------------------------------------------- Coordinación 5: registro de accesos (auditoría legible)
export function Registro({ uid }) {
  const [dias, setDias] = useState(30)
  const [d, aviso] = usar(uid, (u) => registroAccesos(u, { dias }), { accesos: [], anomalias: [] })
  if (!d) return <Cargando />
  const porUsuario = Object.entries(d.accesos.reduce((m, a) => { m[a.usuario || '—'] = (m[a.usuario || '—'] || 0) + 1; return m }, {})).sort((a, b) => b[1] - a[1]).slice(0, 8)
  return (
    <>
      <h1>Registro de accesos a datos de menores</h1>
      <p className="sub">Quién ha leído datos de jugadores y cuándo. Solo lo consulta administración o auditoría, y <b>cada consulta queda registrada</b>.</p>
      <Alerta t={aviso} />
      <div className="herr"><span className="muted">Periodo</span><select aria-label="Periodo" value={dias} onChange={(e) => setDias(Number(e.target.value))}><option value={7}>7 días</option><option value={30}>30 días</option><option value={90}>90 días</option></select><span className="muted">{d.accesos.length} registro(s) (máximo 1000)</span></div>
      {d.anomalias.length > 0 && <div className="aviso rojo" role="note"><b>Volumen de lectura inusual en las últimas 24 h</b> (criterio técnico ajustable, no legal: 50 jugadores distintos o más): {d.anomalias.map((a) => `${a.usuario} (${a.jugadores_distintos})`).join('; ')}.</div>}
      {porUsuario.length > 0 && <Bloque titulo="Accesos por profesional" fuente="registro de accesos" periodo={`últimos ${dias} días`} n={d.accesos.length} ayuda="Solo informa del volumen; leer mucho no es una infracción"><Barras datos={porUsuario.map(([u, n]) => ({ etiqueta: u, valor: n }))} total={d.accesos.length} /></Bloque>}
      <div className="marco" style={{ marginTop: 12 }}><table><thead><tr><th>Fecha</th><th>Profesional</th><th>Jugador</th><th>Ámbito</th><th>Nº</th></tr></thead><tbody>
        {d.accesos.slice(0, 200).map((a) => <tr key={a.id} style={{ cursor: 'default' }}><td>{fh(a.en)}</td><td>{a.usuario || '—'}</td><td>{a.jugador || '—'}</td><td>{a.ambito}</td><td>{a.n ?? '—'}</td></tr>)}
        {!d.accesos.length && <tr style={{ cursor: 'default' }}><td colSpan="5" className="muted">Sin accesos en ese periodo (o tu rol no puede consultar el registro).</td></tr>}</tbody></table></div>
    </>)
}

// ---------------------------------------------------------------- Metodología 1: implantación nacional del modelo
export function Implantacion({ uid, setSel, ir }) {
  const [d, aviso] = usar(uid, implantacionModelo, [])
  if (!d) return <Cargando />
  return (
    <>
      <h1>Implantación del modelo de juego</h1>
      <p className="sub">Cómo está el modelo en cada selección y cuánto de él se está entrenando. Son hechos: <b>sin ranking ni valoración</b> de selecciones ni de técnicos.</p>
      <Alerta t={aviso} />
      <div className="marco"><table><thead><tr><th>Selección</th><th>Modelo</th><th>Deriva del marco</th><th>Elementos entrenables</th><th>Con alguna tarea enlazada</th></tr></thead><tbody>
        {d.map((f) => <tr key={f.seleccion_id} style={{ cursor: 'pointer' }} onClick={() => { setSel(f.seleccion_id); ir('mdj') }} title="Abrir el modelo de esta selección">
          <td><b>{f.nombre}</b></td>
          <td>{f.estado ? <><span className={'chip ' + (f.estado === 'publicado' ? 'e-convocado' : 'e-prioritario')}>{f.estado}</span> v{f.version}</> : <span className="muted">sin modelo</span>}</td>
          <td>{f.estado ? (f.derivado_del_marco ? 'sí (marco v' + f.marco_version + ')' : 'no') : '—'}</td>
          <td>{f.estado ? f.elementos : '—'}</td><td>{f.estado ? (f.elementos ? `${f.con_tarea} de ${f.elementos}` : '—') : '—'}</td></tr>)}</tbody></table></div>
      <p className="muted" style={{ marginTop: 10 }}>«Con alguna tarea enlazada» cuenta principios, subprincipios y sistemas con al menos una tarea; no mide la calidad ni la frecuencia con que se entrenan.</p>
    </>)
}

// ---------------------------------------------------------------- Metodología 2: tareas recomendadas
export function Recomendadas({ uid }) {
  const [roles, setRoles] = useState(null)
  useEffect(() => { rolesDireccion(uid).then(setRoles).catch(() => setRoles({})) }, [uid])
  const [d, aviso, ejecuta] = usar(uid, tareasRecomendadas, { filas: [], mias: [] })
  const [prop, setProp] = useState({ tarea: '', etapa: '' })
  const [dec, setDec] = useState({})
  if (!d || !roles) return <Cargando />
  const grupo = roles.metodologia || roles.admin
  const rec = d.filas.filter((f) => f.estado === 'recomendada'), pend = d.filas.filter((f) => f.estado === 'propuesta')
  const porEtapa = [...ETAPAS.map(([k, n]) => [k, n]), [null, 'Todas las etapas']].map(([k, n]) => [n, rec.filter((f) => (f.etapa || null) === k)]).filter(([, a]) => a.length)
  return (
    <>
      <h1>Tareas recomendadas</h1>
      <p className="sub">Biblioteca común con revisión: cualquier técnico propone una tarea que ha compartido; el grupo de trabajo de metodología la recomienda (o no) <b>con la referencia al acta</b>. Al recomendarla, pasa a ser visible para todas las selecciones.</p>
      <Alerta t={aviso} />
      {d.mias.length > 0 && (
        <div className="tarjeta form"><h2>Proponer una de mis tareas</h2>
          <div className="dos"><label>Tarea (solo las que has compartido)<select value={prop.tarea} onChange={(e) => setProp({ ...prop, tarea: e.target.value })}><option value="">Elegir…</option>{d.mias.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}</select></label>
            <label>Etapa para la que la propones<select value={prop.etapa} onChange={(e) => setProp({ ...prop, etapa: e.target.value })}><option value="">Todas</option>{ETAPAS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label></div>
          <div className="herr"><button className="p" disabled={!prop.tarea} onClick={() => ejecuta(async () => { await proponerTareaRecomendada(uid, prop.tarea, prop.etapa); setProp({ tarea: '', etapa: '' }) })}>Proponer</button></div></div>)}
      {pend.length > 0 && (
        <div className="tarjeta"><h2>Propuestas pendientes de decisión</h2>
          {pend.map((f) => (
            <div key={f.tarea_id} className="tarjeta" style={{ padding: '10px 12px', margin: '8px 0' }}>
              <b>{f.nombre}</b> <span className="muted">· {SEL[f.seleccion_id] || '—'} · propuesta de {f.proponente || '—'} · {f.etapa ? ETA[f.etapa] : 'todas las etapas'}</span>
              <div className="muted" style={{ fontSize: 13 }}>{f.objetivo}</div>
              {grupo ? (
                <div className="herr" style={{ marginBottom: 0 }}>
                  <input aria-label="Referencia al acta" placeholder="Referencia al acta (obligatoria)" value={dec[f.tarea_id]?.acta || ''} onChange={(e) => setDec({ ...dec, [f.tarea_id]: { ...dec[f.tarea_id], acta: e.target.value } })} />
                  <input aria-label="Nota (opcional)" placeholder="Nota (opcional)" value={dec[f.tarea_id]?.nota || ''} onChange={(e) => setDec({ ...dec, [f.tarea_id]: { ...dec[f.tarea_id], nota: e.target.value } })} />
                  <button className="p" disabled={!(dec[f.tarea_id]?.acta || '').trim()} onClick={() => ejecuta(() => decidirTareaRecomendada(uid, f.tarea_id, 'recomendada', f.etapa, dec[f.tarea_id].acta, dec[f.tarea_id].nota))}>Recomendar</button>
                  <button disabled={!(dec[f.tarea_id]?.acta || '').trim()} onClick={() => ejecuta(() => decidirTareaRecomendada(uid, f.tarea_id, 'retirada', f.etapa, dec[f.tarea_id].acta, dec[f.tarea_id].nota))}>No recomendar</button>
                </div>) : <span className="chip">pendiente del grupo de metodología</span>}
            </div>))}
        </div>)}
      <h2 style={{ marginTop: 14 }}>Recomendadas</h2>
      {porEtapa.length === 0 ? <div className="tarjeta"><SinDatos texto="Todavía no hay tareas recomendadas por el grupo de trabajo." /></div> : porEtapa.map(([n, arr]) => (
        <div key={n}><div className="grupo">{n} <span className="chip">{arr.length}</span></div>
          <div className="rejilla">{arr.map((f) => <div key={f.tarea_id} className="tarjeta" style={{ display: 'grid', gap: 4 }}><b>{f.nombre}</b><span className="muted" style={{ fontSize: 12 }}>{f.tipo || 'tarea'}{f.duracion_min ? ' · ' + f.duracion_min + ' min' : ''} · {SEL[f.seleccion_id] || '—'}</span><span style={{ fontSize: 13.5 }}>{f.objetivo}</span><span className="muted" style={{ fontSize: 12 }}>{f.acta_ref}{f.nota ? ' · ' + f.nota : ''}</span></div>)}</div></div>))}
    </>)
}

// ---------------------------------------------------------------- Metodología 3: expectativas por etapa
export function Expectativas({ uid }) {
  const [roles, setRoles] = useState(null)
  useEffect(() => { rolesDireccion(uid).then(setRoles).catch(() => setRoles({})) }, [uid])
  const [d, aviso, ejecuta] = usar(uid, listarExpectativas, { filas: [], conceptos: [] })
  const [av, setAv] = useState([])
  useEffect(() => { avanceExpectativas(uid).then(setAv).catch(() => setAv([])) }, [uid, d])
  const [ed, setEd] = useState(null)
  const [acta, setActa] = useState({})
  if (!d || !roles) return <Cargando />
  const grupo = roles.metodologia || roles.admin
  const guardar = (ev) => { ev.preventDefault(); ejecuta(async () => { ed.id ? await actualizarExpectativa(uid, ed.id, ed) : await crearExpectativa(uid, ed); setEd(null) }) }
  return (
    <>
      <h1>Expectativas por etapa</h1>
      <p className="sub">Lo que se espera al final de cada etapa. <b>Lo define el grupo de trabajo de metodología</b> (RedSala no trae ninguna): se redacta como borrador y pasa a vigente con la referencia al acta. Si se enlaza con un concepto de la biblioteca, se mide cuántas tareas y sesiones de cada selección de esa etapa lo trabajan.</p>
      <Alerta t={aviso} />
      {grupo && !ed && <button className="p" onClick={() => setEd({ etapa: 'desarrollo', concepto_id: '', titulo: '', descripcion: '' })}>+ Nueva expectativa</button>}
      {ed && (
        <form className="tarjeta form" onSubmit={guardar}>
          <h2>{ed.id ? 'Editar borrador' : 'Nueva expectativa'}</h2>
          <div className="dos"><label>Etapa<select value={ed.etapa} onChange={(e) => setEd({ ...ed, etapa: e.target.value })}>{ETAPAS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
            <label>Concepto de la biblioteca (opcional)<select value={ed.concepto_id || ''} onChange={(e) => setEd({ ...ed, concepto_id: e.target.value })}><option value="">Sin concepto</option>{d.conceptos.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}</select></label></div>
          <label>Qué se espera<input required minLength={3} maxLength={160} value={ed.titulo} onChange={(e) => setEd({ ...ed, titulo: e.target.value })} /></label>
          <label>Descripción<textarea maxLength={800} rows={3} value={ed.descripcion || ''} onChange={(e) => setEd({ ...ed, descripcion: e.target.value })} /></label>
          <div className="herr"><button className="p" type="submit">Guardar borrador</button><button type="button" onClick={() => setEd(null)}>Cancelar</button></div>
        </form>)}
      {ETAPAS.map(([k, n]) => {
        const arr = d.filas.filter((f) => f.etapa === k); if (!arr.length) return null
        return (
          <section key={k}><div className="grupo">{n} <span className="chip">{arr.length}</span></div>
            <div className="rejilla">{arr.map((f) => {
              const filas = av.filter((a) => a.expectativa_id === f.id)
              return (
                <div key={f.id} className="tarjeta" style={{ display: 'grid', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}><b>{f.titulo}</b><span className={'chip ' + (f.estado === 'vigente' ? 'e-convocado' : f.estado === 'borrador' ? 'e-prioritario' : 'p-baja')}>{f.estado}</span></div>
                  {f.descripcion && <span style={{ fontSize: 13.5 }}>{f.descripcion}</span>}
                  <span className="muted" style={{ fontSize: 12 }}>{f.concepto ? 'Concepto: ' + f.concepto : 'Sin concepto enlazado (no se puede medir)'}{f.acta_ref ? ' · ' + f.acta_ref : ''}</span>
                  {f.estado === 'vigente' && f.concepto_id && (filas.length ? <table><thead><tr><th>Selección</th><th>Tareas</th><th>Sesiones</th></tr></thead><tbody>{filas.map((a) => <tr key={a.seleccion_id} style={{ cursor: 'default' }}><td>{SEL[a.seleccion_id]}</td><td>{a.tareas}</td><td>{a.sesiones}</td></tr>)}</tbody></table> : <span className="muted" style={{ fontSize: 12 }}>Ninguna selección tiene asignada esta etapa (o tu rol no ve el avance).</span>)}
                  {grupo && f.estado === 'borrador' && (
                    <div className="herr" style={{ margin: 0 }}>
                      <input aria-label="Referencia al acta" placeholder="Acta (para hacerla vigente)" value={acta[f.id] || ''} onChange={(e) => setActa({ ...acta, [f.id]: e.target.value })} />
                      <button className="p" disabled={!(acta[f.id] || '').trim()} onClick={() => ejecuta(() => decidirExpectativa(uid, f.id, 'vigente', acta[f.id]))}>Hacer vigente</button>
                      <button onClick={() => setEd({ ...f, concepto_id: f.concepto_id || '' })}>Editar</button>
                      <button onClick={() => window.confirm('¿Borrar este borrador?') && ejecuta(() => borrarExpectativa(uid, f.id))}>Borrar</button>
                    </div>)}
                  {grupo && f.estado === 'vigente' && <div className="herr" style={{ margin: 0 }}><input aria-label="Acta de retirada" placeholder="Acta (para retirarla)" value={acta[f.id] || ''} onChange={(e) => setActa({ ...acta, [f.id]: e.target.value })} /><button disabled={!(acta[f.id] || '').trim()} onClick={() => ejecuta(() => decidirExpectativa(uid, f.id, 'retirada', acta[f.id]))}>Retirar</button></div>}
                </div>)
            })}</div></section>)
      })}
      {!d.filas.length && !ed && <div className="tarjeta" style={{ marginTop: 10 }}><SinDatos texto={grupo ? 'Todavía no hay expectativas. Créalas con «+ Nueva expectativa».' : 'El grupo de trabajo todavía no ha definido expectativas por etapa.'} /></div>}
      <p className="muted" style={{ marginTop: 12 }}>El avance cuenta <b>tareas y sesiones</b> (lo que existe registrado). No hay evaluación de jugadores por concepto en RedSala, así que no se muestra «nivel alcanzado»: eso requiere que el grupo defina cómo se evalúa.</p>
    </>)
}

// ---------------------------------------------------------------- Metodología 4: formación del cuerpo técnico
const TIPOS_FORM = [['documento', 'Documento'], ['video', 'Vídeo'], ['sesion_modelo', 'Sesión modelo'], ['curso', 'Curso'], ['otro', 'Otro']]
export function Formacion({ uid }) {
  const [roles, setRoles] = useState(null)
  useEffect(() => { rolesDireccion(uid).then(setRoles).catch(() => setRoles({})) }, [uid])
  const [d, aviso, ejecuta] = usar(uid, listarFormacion, { recursos: [], vistos: [] })
  const [n, setN] = useState(null)
  const [f, setF] = useState({ etapa: '', q: '' })
  const [quien, setQuien] = useState(null)
  if (!d || !roles) return <Cargando />
  const grupo = roles.metodologia || roles.admin, verTodo = grupo || roles.global
  const lista = d.recursos.filter((r) => (!f.etapa || r.etapa === f.etapa) && (!f.q || (r.titulo + ' ' + (r.tema || '') + ' ' + (r.descripcion || '')).toLowerCase().includes(f.q.toLowerCase())))
  const visto = (rid) => d.vistos.filter((v) => v.recurso_id === rid)
  const mio = (rid) => d.vistos.some((v) => v.recurso_id === rid && v.usuario_id === d.yo)
  return (
    <>
      <h1>Formación del cuerpo técnico</h1>
      <p className="sub">Material, sesiones modelo y cursos que propone el grupo de metodología. Cada profesional marca lo que ha visto; <b>solo lo ven él, el grupo de metodología y la coordinación</b> (son datos del personal, no de jugadores).</p>
      <Alerta t={aviso} />
      <div className="herr">
        <input type="search" aria-label="Buscar recursos" placeholder="Buscar por título, tema o descripción" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <select aria-label="Filtrar por etapa" value={f.etapa} onChange={(e) => setF({ ...f, etapa: e.target.value })}><option value="">Todas las etapas</option>{ETAPAS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        <span style={{ flex: 1 }} />{grupo && !n && <button className="p" onClick={() => setN({ titulo: '', tipo: 'documento', descripcion: '', enlace: '', etapa: '', tema: '' })}>+ Añadir recurso</button>}
      </div>
      {n && (
        <form className="tarjeta form" onSubmit={(ev) => { ev.preventDefault(); ejecuta(async () => { await crearRecursoFormacion(uid, n); setN(null) }) }}>
          <h2>Nuevo recurso</h2>
          <div className="dos"><label>Título<input required minLength={3} maxLength={160} value={n.titulo} onChange={(e) => setN({ ...n, titulo: e.target.value })} /></label>
            <label>Tipo<select value={n.tipo} onChange={(e) => setN({ ...n, tipo: e.target.value })}>{TIPOS_FORM.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label></div>
          <label>Enlace (https://…)<input maxLength={500} pattern="https?://.+" title="Empieza por http:// o https://" value={n.enlace} onChange={(e) => setN({ ...n, enlace: e.target.value })} /></label>
          <div className="dos"><label>Etapa (opcional)<select value={n.etapa} onChange={(e) => setN({ ...n, etapa: e.target.value })}><option value="">Todas</option>{ETAPAS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
            <label>Tema (opcional)<input maxLength={80} value={n.tema} onChange={(e) => setN({ ...n, tema: e.target.value })} /></label></div>
          <label>Descripción<textarea maxLength={600} rows={2} value={n.descripcion} onChange={(e) => setN({ ...n, descripcion: e.target.value })} /></label>
          <div className="herr"><button className="p" type="submit">Añadir</button><button type="button" onClick={() => setN(null)}>Cancelar</button></div>
        </form>)}
      <div className="rejilla">
        {lista.map((r) => {
          const vs = visto(r.id)
          return (
            <div key={r.id} className="tarjeta" style={{ display: 'grid', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}><b>{r.titulo}</b><span className="chip">{TIPOS_FORM.find(([k]) => k === r.tipo)?.[1]}</span></div>
              {r.descripcion && <span style={{ fontSize: 13.5 }}>{r.descripcion}</span>}
              <span className="muted" style={{ fontSize: 12 }}>{r.etapa ? ETA[r.etapa] : 'Todas las etapas'}{r.tema ? ' · ' + r.tema : ''}</span>
              {r.enlace && <a href={r.enlace} target="_blank" rel="noopener noreferrer">Abrir recurso ↗</a>}
              <div className="herr" style={{ margin: 0 }}>
                <button className={mio(r.id) ? 'on' : ''} onClick={() => ejecuta(() => (mio(r.id) ? desmarcarVisto(uid, r.id) : marcarVisto(uid, r.id)))}>{mio(r.id) ? '✓ Visto (quitar)' : 'Marcar como visto'}</button>
                {verTodo && <button onClick={() => setQuien(quien === r.id ? null : r.id)}>{vs.length} profesional(es) lo han visto</button>}
                {grupo && <button onClick={() => window.confirm('¿Borrar este recurso?') && ejecuta(() => borrarRecursoFormacion(uid, r.id))}>Borrar</button>}
              </div>
              {verTodo && quien === r.id && <ul className="lista">{vs.map((v) => <li key={v.usuario_id}>{v.usuario || '—'} <span className="muted">· {fd(v.visto_en)}{v.nota ? ' · ' + v.nota : ''}</span></li>)}{!vs.length && <li className="muted">Nadie todavía.</li>}</ul>}
            </div>)
        })}
        {!lista.length && <div className="tarjeta"><SinDatos texto={d.recursos.length ? 'Ningún recurso con ese filtro.' : 'El grupo de metodología todavía no ha añadido recursos.'} /></div>}
      </div>
    </>)
}
