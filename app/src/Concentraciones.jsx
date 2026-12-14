import { useCallback, useEffect, useState } from 'react'
import {
  SELECCIONES, TIPOS_ACTIVIDAD, TIPOS_INCIDENCIA, listarConcentraciones, detalleConcentracion, crearConcentracion, actualizarConcentracion, estadoConcentracion, crearActividad,
  registrarActividad, borrarActividad, crearIncidencia, resolverIncidencia, vincularDocumento, desvincularDocumento, enlazarSesionActividad,
} from './db.js'
import { RegistroSesion, MinutosTorneo } from './Staff.jsx'
import { Arranque } from './Continuidad.jsx'

const TAC = Object.fromEntries(TIPOS_ACTIVIDAD), TIN = Object.fromEntries(TIPOS_INCIDENCIA)
const EST = { planificada: 'Planificada', en_curso: 'En curso', finalizada: 'Finalizada', cancelada: 'Cancelada' }
const clase = { planificada: 'e-prioritario', en_curso: 'e-convocado', finalizada: 'p-baja', cancelada: 'p-alta' }
const hora = (s) => (s ? String(s).slice(0, 5) : '')
const SECCIONES = [['resumen', 'Resumen y logística'], ['arranque', 'Arranque'], ['programa', 'Programa'], ['conv', 'Convocados'], ['minutos', 'Minutos'], ['inc', 'Incidencias'], ['docs', 'Documentos'], ['balance', 'Balance']]

function mensaje(e) {
  const m = String(e?.message || e)
  if (/row-level security|permission denied|sin permiso/.test(m)) return 'Tu rol no permite esta acción en esta selección. Lo decide la base de datos, no la pantalla.'
  if (/datos de salud/.test(m)) return 'El texto parece contener datos de salud: RedSala no los almacena (tampoco restricciones alimentarias con motivo médico). Reformúlalo sin ellos.'
  if (/dentro de las fechas/.test(m)) return 'La actividad debe caer dentro de las fechas de la concentración.'
  if (/finalizada o cancelada/.test(m)) return 'La concentración está cerrada: no se añaden ni se quitan actividades.'
  if (/no cambia de fechas/.test(m)) return 'Una concentración cerrada no cambia de fechas.'
  if (/conclusiones/.test(m)) return 'Para finalizar escribe las conclusiones del balance (mínimo 10 caracteres) y guárdalas.'
  if (/ya está cerrada/.test(m)) return 'La concentración ya está cerrada.'
  if (/sesión debe ser/.test(m)) return 'La sesión enlazada debe ser de la misma selección.'
  if (/tipo sesión/.test(m)) return 'Solo una actividad de tipo «Sesión» puede enlazar una sesión.'
  if (/misma selección/.test(m)) return 'La convocatoria debe ser de la misma selección.'
  if (/documentos aprobados/.test(m)) return 'Solo se vinculan documentos aprobados.'
  if (/duplicate|primary/.test(m)) return 'Ese documento ya está vinculado.'
  if (/check/i.test(m)) return 'Algún valor no es válido (título de 3 a 120 caracteres; la hora de fin debe ser posterior; fin ≥ inicio).'
  return m
}

export default function Concentraciones({ uid, sel }) {
  const [lista, setLista] = useState(null)
  const [abierta, setAbierta] = useState(null)
  const [nueva, setNueva] = useState(false)
  const [aviso, setAviso] = useState('')
  const cargar = useCallback(async () => { try { setLista(await listarConcentraciones(uid, sel)); setAviso('') } catch (e) { setLista([]); setAviso(mensaje(e)) } }, [uid, sel])
  useEffect(() => { setLista(null); setAbierta(null); cargar() }, [cargar])
  const ejecuta = async (fn) => { try { await fn(); setAviso(''); await cargar() } catch (e) { setAviso(mensaje(e)) } }
  return (
    <>
      <h1>Concentraciones</h1>
      <p className="sub">Cada concentración tiene su expediente: logística, convocados, programa diario, incidencias, documentos y balance. Sin datos de contacto de menores.</p>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      <div className="herr"><span style={{ flex: 1 }} /><button className="p" onClick={() => setNueva(!nueva)}>{nueva ? 'Cancelar' : '+ Nueva concentración'}</button></div>
      {nueva && <Formulario uid={uid} sel={sel} ejecuta={ejecuta} fin={() => setNueva(false)} abrir={setAbierta} />}
      <div className="marco"><table><thead><tr><th>Concentración</th><th>Fechas</th><th>Estado</th><th>Lugar</th><th>Convocados</th><th>Programa</th><th>Incidencias abiertas</th></tr></thead><tbody>
        {(lista || []).map((c) => <tr key={c.id} className={c.id === abierta ? 'activa' : ''} onClick={() => setAbierta(c.id === abierta ? null : c.id)}>
          <td><b>{c.titulo}</b></td><td>{c.inicio} → {c.fin}</td><td><span className={'chip ' + clase[c.estado]}>{EST[c.estado]}</span></td><td>{c.ubicacion || '—'}</td><td>{c.convocatoria_id ? c.convocados : '—'}</td><td>{c.actividades}</td><td>{c.abiertas ? <span className="chip p-alta">{c.abiertas}</span> : 0}</td></tr>)}
        {lista && !lista.length && <tr style={{ cursor: 'default' }}><td colSpan="7" className="muted">Sin concentraciones visibles para este usuario en esta selección.</td></tr>}</tbody></table></div>
      {abierta && <Expediente key={abierta} uid={uid} id={abierta} cerrar={() => setAbierta(null)} refrescarLista={cargar} />}
    </>)
}

function Formulario({ uid, sel, ejecuta, fin, abrir }) {
  const [c, setC] = useState({ titulo: '', inicio: '', fin: '', ubicacion: '', alojamiento: '', transporte: '' })
  return (
    <form className="tarjeta form" style={{ marginBottom: 12 }} onSubmit={(e) => { e.preventDefault(); ejecuta(async () => { const id = await crearConcentracion(uid, { ...c, seleccion: sel }); fin(); abrir(id) }) }}>
      <h2>Nueva concentración</h2>
      <label>Título<input required minLength={3} maxLength={120} value={c.titulo} onChange={(e) => setC({ ...c, titulo: e.target.value })} /></label>
      <div className="dos"><label>Inicio<input type="date" required value={c.inicio} onChange={(e) => setC({ ...c, inicio: e.target.value })} /></label><label>Fin<input type="date" required value={c.fin} onChange={(e) => setC({ ...c, fin: e.target.value })} /></label></div>
      <label>Ubicación<input maxLength={200} value={c.ubicacion} onChange={(e) => setC({ ...c, ubicacion: e.target.value })} /></label>
      <div className="dos"><label>Alojamiento<input maxLength={600} value={c.alojamiento} onChange={(e) => setC({ ...c, alojamiento: e.target.value })} /></label><label>Transporte<input maxLength={600} value={c.transporte} onChange={(e) => setC({ ...c, transporte: e.target.value })} /></label></div>
      <button className="p" type="submit">Crear (planificada)</button>
    </form>)
}

function Expediente({ uid, id, cerrar, refrescarLista }) {
  const [d, setD] = useState(null)
  const [tab, setTab] = useState('resumen')
  const [ed, setEd] = useState(null)
  const [aviso, setAviso] = useState('')
  const [a, setA] = useState({ dia: '', hora_inicio: '09:00', hora_fin: '', tipo: 'sesion', titulo: '', lugar: '', responsable: '', sesion_id: '' })
  const [inc, setInc] = useState({ fecha: new Date().toISOString().slice(0, 10), tipo: 'logistica', descripcion: '' })
  const [doc, setDoc] = useState('')
  const cargar = useCallback(async () => { try { const x = await detalleConcentracion(uid, id); setD(x); setEd((e) => e || { ...x.c }); setAviso('') } catch (e) { setAviso(mensaje(e)) } }, [uid, id])
  useEffect(() => { cargar() }, [cargar])
  const ejecuta = async (fn, recargarEd) => { try { await fn(); setAviso(''); if (recargarEd) setEd(null); await cargar(); await refrescarLista() } catch (e) { setAviso(mensaje(e)) } }
  if (!d?.c) return <aside className="ficha"><p className="muted">{aviso || 'Cargando…'}</p><button onClick={cerrar}>Cerrar</button></aside>
  const c = d.c, cerrada = c.estado === 'finalizada' || c.estado === 'cancelada'
  const e = ed || c, set = (k) => (x) => setEd({ ...e, [k]: x.target.value })
  const dias = [...new Set(d.actividades.map((x) => x.dia))]
  const guardar = (ev) => { ev.preventDefault(); ejecuta(() => actualizarConcentracion(uid, id, e), true) }
  const campo = (k, t, area) => (area ? <label>{t}<textarea maxLength={600} value={e[k] ?? ''} onChange={set(k)} disabled={false} /></label> : <label>{t}<input maxLength={200} value={e[k] ?? ''} onChange={set(k)} /></label>)

  return (
    <aside className="ficha" aria-label="Expediente de la concentración" style={{ width: 'min(680px,100%)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><div><h2 style={{ margin: 0, fontSize: 21 }}>{c.titulo}</h2><span className="muted">{c.inicio} → {c.fin} · {c.ubicacion || 'sin lugar'}</span></div><button onClick={cerrar} aria-label="Cerrar">✕</button></div>
      <div className="herr" style={{ margin: '8px 0 0' }}><span className={'chip ' + clase[c.estado]}>{EST[c.estado]}</span>
        {c.estado === 'planificada' && <button className="s" onClick={() => ejecuta(() => estadoConcentracion(uid, id, 'en_curso'))}>Iniciar</button>}
        {!cerrada && <button onClick={() => window.confirm('¿Cancelar la concentración? No se podrá reabrir.') && ejecuta(() => estadoConcentracion(uid, id, 'cancelada'))}>Cancelar concentración</button>}</div>
      <div className="pestanas">{SECCIONES.map(([k, t]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{t}</button>)}</div>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}

      {tab === 'resumen' && (
        <form className="form" onSubmit={guardar}>
          {campo('titulo', 'Título')}
          <div className="dos"><label>Inicio<input type="date" value={e.inicio} disabled={cerrada} onChange={set('inicio')} /></label><label>Fin<input type="date" value={e.fin} disabled={cerrada} onChange={set('fin')} /></label></div>
          {campo('ubicacion', 'Ubicación')}{campo('instalaciones', 'Instalaciones', true)}{campo('alojamiento', 'Alojamiento', true)}{campo('transporte', 'Transporte', true)}{campo('material', 'Material', true)}{campo('observaciones', 'Observaciones', true)}
          <label>Convocatoria vinculada<select value={e.convocatoria_id || ''} onChange={set('convocatoria_id')}><option value="">Ninguna</option>{d.convocatorias.map((x) => <option key={x.id} value={x.id}>{x.titulo} · {x.estado}</option>)}</select></label>
          <button className="p" type="submit">Guardar</button>
          <p className="muted">No se guardan datos de contacto de menores o sus familias.</p>
        </form>)}

      {tab === 'programa' && (
        <div className="form">
          {!cerrada && (
            <form className="form tarjeta" onSubmit={(ev) => { ev.preventDefault(); ejecuta(async () => { await crearActividad(uid, { ...a, concentracion_id: id }); setA({ ...a, titulo: '', lugar: '' }) }) }}>
              <div className="dos"><label>Día<input type="date" required min={c.inicio} max={c.fin} value={a.dia} onChange={(x) => setA({ ...a, dia: x.target.value })} /></label><label>Tipo<select value={a.tipo} onChange={(x) => setA({ ...a, tipo: x.target.value })}>{TIPOS_ACTIVIDAD.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label></div>
              <div className="dos"><label>Inicio<input type="time" required value={a.hora_inicio} onChange={(x) => setA({ ...a, hora_inicio: x.target.value })} /></label><label>Fin<input type="time" value={a.hora_fin} onChange={(x) => setA({ ...a, hora_fin: x.target.value })} /></label></div>
              <div className="dos"><label>Título<input required minLength={2} maxLength={120} value={a.titulo} onChange={(x) => setA({ ...a, titulo: x.target.value })} /></label><label>Lugar<input maxLength={120} value={a.lugar} onChange={(x) => setA({ ...a, lugar: x.target.value })} /></label></div>
              {a.tipo === 'sesion' && <label>Sesión enlazada (opcional)<select value={a.sesion_id} onChange={(x) => setA({ ...a, sesion_id: x.target.value })}><option value="">Sin enlazar</option>{d.sesiones.map((s) => <option key={s.id} value={s.id}>{s.objetivo_principal}</option>)}</select></label>}
              <button className="p" type="submit">Añadir al programa</button>
            </form>)}
          {d.actividades.length > 0 && <div className="herr no-imprimir"><button onClick={() => window.print()}>Imprimir plan de la concentración</button></div>}
          {dias.map((dia) => (
            <div key={dia}><h3>{dia}</h3>
              <ol className="lista" style={{ listStyle: 'none', paddingLeft: 0 }}>{d.actividades.filter((x) => x.dia === dia).map((x) => <Actividad key={x.id} x={x} cerrada={cerrada} uid={uid} ejecuta={ejecuta} sesiones={d.sesiones} />)}</ol></div>))}
          {!d.actividades.length && <p className="muted">Programa vacío.</p>}
        </div>)}

      {tab === 'conv' && (
        <div className="form">
          {c.convocatoria_id ? <><p className="muted" style={{ margin: 0 }}>{d.convocados.length} jugadores en la convocatoria vinculada.</p>
            <div className="marco"><table><thead><tr><th>Jugador</th><th>Posición</th><th>Estado</th></tr></thead><tbody>{d.convocados.map((x, i) => <tr key={i} style={{ cursor: 'default' }}><td><b>{x.nombre} {x.apellidos}</b></td><td>{x.demarcacion_principal || '—'}</td><td>{x.estado}</td></tr>)}</tbody></table></div></>
            : <p className="muted">Vincula una convocatoria en «Resumen y logística» para ver aquí a los convocados.</p>}
        </div>)}

      {tab === 'arranque' && <Arranque key={id} uid={uid} cid={id} />}
      {tab === 'minutos' && <MinutosTorneo key={id} uid={uid} cid={id} />}

      {tab === 'inc' && (
        <div className="form">
          <form className="form tarjeta" onSubmit={(ev) => { ev.preventDefault(); ejecuta(async () => { await crearIncidencia(uid, { ...inc, concentracion_id: id }); setInc({ ...inc, descripcion: '' }) }) }}>
            <div className="dos"><label>Fecha<input type="date" required value={inc.fecha} onChange={(x) => setInc({ ...inc, fecha: x.target.value })} /></label><label>Tipo<select value={inc.tipo} onChange={(x) => setInc({ ...inc, tipo: x.target.value })}>{TIPOS_INCIDENCIA.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label></div>
            <label>Descripción<textarea required minLength={3} maxLength={800} value={inc.descripcion} onChange={(x) => setInc({ ...inc, descripcion: x.target.value })} /></label>
            <button className="p" type="submit">Registrar incidencia</button>
          </form>
          {d.incidencias.length ? <ol className="lista" style={{ listStyle: 'none', paddingLeft: 0 }}>{d.incidencias.map((i) => <Incidencia key={i.id} i={i} uid={uid} ejecuta={ejecuta} />)}</ol> : <p className="muted">Sin incidencias.</p>}
          <p className="muted">Las incidencias no se editan ni se borran: se resuelven con una nota.</p>
        </div>)}

      {tab === 'docs' && (
        <div className="form">
          <div className="herr"><select value={doc} onChange={(x) => setDoc(x.target.value)} aria-label="Documento a vincular"><option value="">Vincular un documento aprobado…</option>{d.disponibles.filter((x) => !d.documentos.some((y) => y.id === x.id)).map((x) => <option key={x.id} value={x.id}>{x.nombre} (v{x.version})</option>)}</select>
            <button disabled={!doc} onClick={() => ejecuta(async () => { await vincularDocumento(uid, id, doc); setDoc('') })}>Vincular</button></div>
          {d.documentos.length ? <ul className="lista">{d.documentos.map((x) => <li key={x.id}><b>{x.nombre}</b> <span className="muted">v{x.version} · {x.tipo_detectado || '—'}</span> <button onClick={() => ejecuta(() => desvincularDocumento(uid, id, x.id))}>Quitar</button></li>)}</ul> : <p className="muted">Sin documentos vinculados. Se suben y se aprueban en el Centro de documentos.</p>}
        </div>)}

      {tab === 'balance' && (
        <form className="form" onSubmit={guardar}>
          <label>Objetivos cumplidos<textarea maxLength={1500} value={e.objetivos_cumplidos ?? ''} onChange={set('objetivos_cumplidos')} /></label>
          <label>Aspectos de mejora<textarea maxLength={1500} value={e.aspectos_mejora ?? ''} onChange={set('aspectos_mejora')} /></label>
          <label>Conclusiones<textarea maxLength={1500} value={e.conclusiones ?? ''} onChange={set('conclusiones')} /></label>
          <div className="herr"><button className="p" type="submit">Guardar balance</button>
            {!cerrada && <button type="button" className="s" onClick={() => window.confirm('Al finalizar no se podrán añadir ni quitar actividades. ¿Finalizar?') && ejecuta(async () => { await actualizarConcentracion(uid, id, e); await estadoConcentracion(uid, id, 'finalizada') })}>Finalizar concentración</button>}</div>
          <p className="muted">Para finalizar hacen falta conclusiones (mínimo 10 caracteres). Es un balance del cuerpo técnico; no hay valoración automática.</p>
        </form>)}
    </aside>)
}

function Actividad({ x, cerrada, uid, ejecuta, sesiones = [] }) {
  const [reg, setReg] = useState(x.registro || '')
  const [abierto, setAbierto] = useState(false)
  const ses = sesiones.find((s) => s.id === x.sesion_id)
  return (
    <li className="tarjeta" style={{ padding: '8px 12px', marginBottom: 6 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}><span><b>{hora(x.hora_inicio)}{x.hora_fin ? '–' + hora(x.hora_fin) : ''}</b> · {x.titulo} <span className="chip">{TAC[x.tipo]}</span></span><span className="muted">{x.lugar || ''}</span></div>
      <div className="herr" style={{ margin: '6px 0 0' }}>
        <label className="chk" style={{ display: 'flex' }}><input type="checkbox" checked={x.realizada} onChange={(e) => ejecuta(() => registrarActividad(uid, x.id, e.target.checked, reg))} /> Realizada</label>
        <input style={{ flex: 1 }} placeholder="Qué se hizo (opcional)" maxLength={800} value={reg} onChange={(e) => setReg(e.target.value)} onBlur={() => reg !== (x.registro || '') && ejecuta(() => registrarActividad(uid, x.id, x.realizada, reg))} />
        {!cerrada && <button onClick={() => ejecuta(() => borrarActividad(uid, x.id))}>Quitar</button>}</div>
      {x.tipo === 'sesion' && (
        <div className="herr no-imprimir" style={{ margin: '6px 0 0' }}>
          <select aria-label="Sesión enlazada" value={x.sesion_id || ''} onChange={(e) => ejecuta(() => enlazarSesionActividad(uid, x.id, e.target.value))}>
            <option value="">Sin sesión enlazada</option>{sesiones.map((s) => <option key={s.id} value={s.id}>{s.objetivo_principal}</option>)}</select>
          {x.sesion_id && <button onClick={() => setAbierto(!abierto)}>{abierto ? 'Ocultar registro' : 'Registrar qué se hizo'}</button>}
        </div>)}
      {ses && <div className="muted" style={{ fontSize: 13 }}>Sesión: {ses.objetivo_principal}</div>}
      {abierto && x.sesion_id && <RegistroSesion uid={uid} sid={x.sesion_id} cerrar={() => setAbierto(false)} />}
    </li>)
}

function Incidencia({ i, uid, ejecuta }) {
  const [res, setRes] = useState('')
  return (
    <li className="tarjeta" style={{ padding: '8px 12px', marginBottom: 6 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span><b>{i.fecha}</b> <span className="chip">{TIN[i.tipo]}</span> {i.descripcion}</span><span className={'chip ' + (i.resuelta ? 'e-convocado' : 'p-alta')}>{i.resuelta ? 'resuelta' : 'abierta'}</span></div>
      <div className="muted" style={{ fontSize: 12.5 }}>{i.quien || '—'}{i.resolucion ? ` · Resolución: ${i.resolucion}` : ''}</div>
      {!i.resuelta && <div className="herr" style={{ margin: '6px 0 0' }}><input style={{ flex: 1 }} placeholder="Cómo se resolvió" maxLength={800} value={res} onChange={(e) => setRes(e.target.value)} /><button onClick={() => ejecuta(() => resolverIncidencia(uid, i.id, res))}>Marcar resuelta</button></div>}
    </li>)
}
