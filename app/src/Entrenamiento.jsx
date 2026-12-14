import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  SELECCIONES, TIPOS_TAREA, OPOSICION, VISIBILIDAD_TAREA, listarTareas, crearTarea, actualizarTarea, borrarTarea, conceptosLista, listarSesiones, detalleSesion, crearSesion,
  anadirTareaSesion, quitarTareaSesion, registroSesion, conceptosSesion,
} from './db.js'
import { RegistroSesion } from './Staff.jsx'
import { AccionesSesion } from './Campo.jsx'

const TT = Object.fromEntries(TIPOS_TAREA), OP = Object.fromEntries(OPOSICION)
const fh = (s) => (s ? String(s).slice(0, 16).replace('T', ' ') : '—')
function mensaje(e) {
  const m = String(e?.message || e)
  if (/row-level security|permission denied|sin permiso/.test(m)) return 'Tu rol no permite esta acción. Lo decide la base de datos, no la pantalla.'
  if (/datos de salud/.test(m)) return 'El texto parece contener datos de salud: RedSala no los almacena. Reformúlalo sin ellos.'
  if (/compartida|registro/.test(m)) return 'Una sesión compartida con otras selecciones no puede llevar registro posterior con datos de jugadores.'
  if (/duplicate|primary/.test(m)) return 'Ya existe ese vínculo o registro.'
  if (/check/i.test(m)) return 'Algún valor no es válido (revisa duración, longitudes y tipos).'
  return m
}
const VACIA = { nombre: '', tipo: 'integrada', objetivo: '', contenidos_txt: '', n_jugadores: '', espacio: '', material: '', duracion_min: '', desarrollo: '', consignas: '', normas_provocacion: '', variantes: '', progresiones: '', errores_previstos: '', correcciones: '', oposicion: 'activa', compromiso_motor: '', recuperacion: '', video_url: '', visibilidad: 'seleccion' }

// ------------------------------------------------------------ Biblioteca de tareas
export function Tareas({ uid, sel }) {
  const [lista, setLista] = useState(null)
  const [conceptos, setConceptos] = useState([])
  const [f, setF] = useState({ q: '', tipo: '', oposicion: '', concepto: '', mia: false })
  const [ed, setEd] = useState(null)
  const [abierta, setAbierta] = useState(null)
  const [aviso, setAviso] = useState('')
  const cargar = useCallback(async () => { try { setLista(await listarTareas(uid)); setConceptos(await conceptosLista(uid)); setAviso('') } catch (e) { setLista([]); setAviso(mensaje(e)) } }, [uid])
  useEffect(() => { cargar() }, [cargar])
  const ejecuta = async (fn) => { try { await fn(); setAviso(''); await cargar() } catch (e) { setAviso(mensaje(e)) } }
  const vis = useMemo(() => (lista || []).filter((t) => (!f.q || (t.nombre + ' ' + t.objetivo + ' ' + (t.desarrollo || '')).toLowerCase().includes(f.q.toLowerCase())) && (!f.tipo || t.tipo === f.tipo) && (!f.oposicion || t.oposicion === f.oposicion) && (!f.concepto || t.conceptos.some((c) => c.id === f.concepto)) && (!f.mia || t.autor_id === uid)), [lista, f, uid])
  const set = (k) => (e) => setEd({ ...ed, [k]: e.target.value })
  const guardar = (ev) => { ev.preventDefault(); ejecuta(async () => { const { conceptosSel = [], id, ...t } = ed; if (id) await actualizarTarea(uid, id, t, conceptosSel); else await crearTarea(uid, { ...t, seleccion_id: t.visibilidad === 'seleccion' ? sel : null }, conceptosSel); setEd(null) }) }
  const campo = (k, t, area, ph) => (area ? <label>{t}<textarea value={ed[k] ?? ''} maxLength={1200} placeholder={ph} onChange={set(k)} /></label> : <label>{t}<input value={ed[k] ?? ''} maxLength={300} placeholder={ph} onChange={set(k)} /></label>)
  return (
    <>
      <h1>Biblioteca de tareas</h1>
      <p className="sub">Tareas de entrenamiento con su objetivo, desarrollo, reglas, errores previstos y correcciones, <b>conectadas con los conceptos de la biblioteca de conocimiento</b>. Cada autor decide quién la ve.</p>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      <div className="herr">
        <input type="search" placeholder="Buscar por nombre, objetivo o desarrollo" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Buscar tarea" />
        <select aria-label="Todos los tipos" value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value })}><option value="">Todos los tipos</option>{TIPOS_TAREA.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select aria-label="Toda oposición" value={f.oposicion} onChange={(e) => setF({ ...f, oposicion: e.target.value })}><option value="">Toda oposición</option>{OPOSICION.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select aria-label="Todos los conceptos" value={f.concepto} onChange={(e) => setF({ ...f, concepto: e.target.value })}><option value="">Todos los conceptos</option>{conceptos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>
        <label className="chk" style={{ display: 'flex' }}><input type="checkbox" checked={f.mia} onChange={(e) => setF({ ...f, mia: e.target.checked })} /> Solo las mías</label>
        <span style={{ flex: 1 }} /><button className="p" onClick={() => setEd({ ...VACIA, conceptosSel: [] })}>+ Nueva tarea</button>
      </div>
      <p className="muted">{vis.length} de {(lista || []).length} tareas</p>
      <div className="rejilla">{vis.map((t) => (
        <div key={t.id} className={'tarjeta jug' + (t.id === abierta ? ' activa' : '')} onClick={() => setAbierta(t.id === abierta ? null : t.id)}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}><b>{t.nombre}</b><span className="chip">{TT[t.tipo] || '—'}</span></div>
          <span className="muted" style={{ fontSize: 13 }}>{t.duracion_min ? t.duracion_min + ' min · ' : ''}{t.n_jugadores || 'n.º de jugadores sin indicar'} · {t.espacio || 'espacio sin indicar'}</span>
          <span style={{ fontSize: 13.5 }}>{t.objetivo}</span>
          <div className="chips">{t.conceptos.map((c) => <span key={c.id} className="chip e-evaluado">{c.nombre}</span>)}{t.oposicion && <span className="chip">{OP[t.oposicion]}</span>}</div>
        </div>))}
        {lista && !vis.length && <p className="muted">Sin tareas con esos filtros.</p>}</div>
      {abierta && (() => { const t = lista.find((x) => x.id === abierta); if (!t) return null; return (
        <aside className="ficha" aria-label="Ficha de tarea">
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><div><h2 style={{ margin: 0, fontSize: 21 }}>{t.nombre}</h2><span className="muted">{TT[t.tipo]} · {OP[t.oposicion] || 'oposición sin indicar'} · autor {t.autor}</span></div><button onClick={() => setAbierta(null)} aria-label="Cerrar">✕</button></div>
          {[['Objetivo', t.objetivo], ['Contenidos', t.contenidos_txt], ['Organización', [t.n_jugadores, t.espacio, t.material, t.duracion_min && t.duracion_min + ' min'].filter(Boolean).join(' · ')], ['Desarrollo', t.desarrollo], ['Consignas', t.consignas], ['Normas de provocación', t.normas_provocacion], ['Variantes', t.variantes], ['Progresiones', t.progresiones], ['Errores previstos', t.errores_previstos], ['Correcciones', t.correcciones], ['Compromiso motor', t.compromiso_motor], ['Recuperación', t.recuperacion], ['Vídeo', t.video_url]].filter(([, v]) => v).map(([k, v]) => <p key={k} style={{ margin: '8px 0' }}><b>{k}:</b> {v}</p>)}
          <h3>Conceptos que trabaja</h3><div className="chips">{t.conceptos.length ? t.conceptos.map((c) => <span key={c.id} className="chip e-evaluado">{c.codigo} · {c.nombre}</span>) : <span className="muted">Ninguno vinculado</span>}</div>
          {t.autor_id === uid && <div className="herr" style={{ marginTop: 12 }}><button onClick={() => { setAbierta(null); setEd({ ...VACIA, ...Object.fromEntries(Object.entries(t).filter(([, v]) => v !== null)), conceptosSel: t.conceptos.map((c) => c.id) }) }}>Editar</button><button className="peligro" onClick={() => window.confirm('¿Eliminar la tarea?') && ejecuta(async () => { await borrarTarea(uid, t.id); setAbierta(null) })}>Eliminar</button></div>}
          <p className="muted">Visibilidad: {VISIBILIDAD_TAREA.find((v) => v[0] === t.visibilidad)?.[1] || t.visibilidad}. Sin nombres de jugadores en las tareas.</p>
        </aside>) })()}
      {ed && (
        <aside className="ficha" aria-label="Editor de tarea" style={{ width: 'min(640px,100%)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>{ed.id ? 'Editar tarea' : 'Nueva tarea'}</h2><button onClick={() => setEd(null)} aria-label="Cerrar">✕</button></div>
          <form className="form" onSubmit={guardar} style={{ marginTop: 10 }}>
            <div className="dos">{campo('nombre', 'Nombre')}<label>Tipo<select value={ed.tipo ?? ''} onChange={set('tipo')}>{TIPOS_TAREA.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label></div>
            {campo('objetivo', 'Objetivo (observable)', true)}{campo('contenidos_txt', 'Contenidos (texto libre)')}
            <div className="dos">{campo('n_jugadores', 'Número de jugadores', false, 'p. ej. 4c2 + portero')}{campo('espacio', 'Espacio y dimensiones', false, 'p. ej. 20 × 20 m')}</div>
            <div className="dos">{campo('material', 'Material')}<label>Duración (min)<input type="number" min="1" max="180" value={ed.duracion_min ?? ''} onChange={set('duracion_min')} /></label></div>
            {campo('desarrollo', 'Desarrollo / organización', true)}{campo('consignas', 'Consignas')}{campo('normas_provocacion', 'Normas de provocación y puntuación')}
            {campo('variantes', 'Variantes')}{campo('progresiones', 'Progresiones y regresiones')}{campo('errores_previstos', 'Errores previstos')}{campo('correcciones', 'Correcciones y preguntas de descubrimiento guiado')}
            <div className="dos"><label>Oposición<select value={ed.oposicion ?? ''} onChange={set('oposicion')}>{OPOSICION.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>{campo('compromiso_motor', 'Compromiso motor')}</div>
            <div className="dos">{campo('recuperacion', 'Recuperación entre series')}{campo('video_url', 'Vídeo (https, opcional)')}</div>
            <label>Conceptos que trabaja<div className="chips" style={{ maxHeight: 130, overflow: 'auto' }}>{conceptos.map((c) => <label key={c.id} className="chk" style={{ display: 'flex' }}><input type="checkbox" checked={ed.conceptosSel.includes(c.id)} onChange={() => setEd({ ...ed, conceptosSel: ed.conceptosSel.includes(c.id) ? ed.conceptosSel.filter((x) => x !== c.id) : [...ed.conceptosSel, c.id] })} /> {c.nombre}</label>)}</div></label>
            <label>Quién la ve<select value={ed.visibilidad ?? 'seleccion'} onChange={set('visibilidad')}>{VISIBILIDAD_TAREA.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <button className="p" type="submit" disabled={!ed.nombre || !ed.objetivo}>Guardar</button>
            <p className="muted">Sin nombres de jugadores. Describe la tarea para que otro profesional pueda reproducirla.</p>
          </form>
        </aside>)}
    </>)
}

// ------------------------------------------------------------ Sesiones de entrenamiento
export function Sesiones({ uid, sel }) {
  const [lista, setLista] = useState(null)
  const [tareas, setTareas] = useState([])
  const [conceptos, setConceptos] = useState([])
  const [abierta, setAbierta] = useState(null)
  const [det, setDet] = useState(null)
  const [aviso, setAviso] = useState('')
  const [n, setN] = useState({ objetivo: '', duracion: '', visibilidad: 'seleccion' })
  const [add, setAdd] = useState({ tarea: '', min: '' })
  const [reg, setReg] = useState({ hecho: '', logrado: '', retomar: '' })
  const cargar = useCallback(async () => { try { setLista(await listarSesiones(uid, sel)); setTareas(await listarTareas(uid)); setConceptos(await conceptosLista(uid)); setAviso('') } catch (e) { setLista([]); setAviso(mensaje(e)) } }, [uid, sel])
  useEffect(() => { setAbierta(null); cargar() }, [cargar])
  const recarga = useCallback(async () => { if (abierta) { try { setDet(await detalleSesion(uid, abierta)) } catch (e) { setAviso(mensaje(e)) } } else setDet(null) }, [uid, abierta])
  useEffect(() => { recarga(); const s = lista?.find((x) => x.id === abierta); setReg({ hecho: s?.registro_posterior?.hecho || '', logrado: s?.registro_posterior?.logrado || '', retomar: s?.registro_posterior?.retomar || '' }) }, [recarga, abierta]) // eslint-disable-line
  const ejecuta = async (fn) => { try { await fn(); setAviso(''); await cargar(); await recarga() } catch (e) { setAviso(mensaje(e)) } }
  const s = lista?.find((x) => x.id === abierta)
  const total = det?.tareas.reduce((a, t) => a + (t.duracion_min || 0), 0) || 0
  return (
    <>
      <h1>Sesiones de entrenamiento</h1>
      <p className="sub">Cada sesión se construye con tareas de la biblioteca, se enlaza con los conceptos que trabaja y se evalúa después (qué se hizo, qué se logró, qué retomar).</p>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      <form className="tarjeta form" onSubmit={(ev) => { ev.preventDefault(); ejecuta(async () => { const id = await crearSesion(uid, { ...n, seleccion: sel }); setAbierta(id); setN({ ...n, objetivo: '' }) }) }}>
        <h2>Nueva sesión</h2>
        <div className="dos"><label>Objetivo principal<input required minLength={3} maxLength={300} value={n.objetivo} onChange={(e) => setN({ ...n, objetivo: e.target.value })} /></label><label>Duración prevista (min)<input type="number" min="5" max="240" value={n.duracion} onChange={(e) => setN({ ...n, duracion: e.target.value })} /></label></div>
        <button className="p" type="submit">Crear sesión</button>
      </form>
      <div className="marco" style={{ marginTop: 12 }}><table><thead><tr><th>Sesión</th><th>Evento</th><th>Duración</th><th>Tareas</th><th>Evaluada</th></tr></thead><tbody>
        {(lista || []).map((x) => <tr key={x.id} className={x.id === abierta ? 'activa' : ''} onClick={() => setAbierta(x.id === abierta ? null : x.id)}><td><b>{x.objetivo_principal}</b><div className="muted" style={{ fontSize: 12 }}>{x.autor}</div></td><td>{x.evento ? `${x.evento} · ${fh(x.inicio)}` : 'sin evento'}</td><td>{x.duracion_min ? x.duracion_min + ' min' : '—'}</td><td>{x.tareas}</td><td>{x.registro_posterior ? <span className="chip e-convocado">sí</span> : <span className="muted">pendiente</span>}</td></tr>)}
        {lista && !lista.length && <tr style={{ cursor: 'default' }}><td colSpan="5" className="muted">Sin sesiones visibles en esta selección.</td></tr>}</tbody></table></div>
      {s && det && (
        <aside className="ficha" aria-label="Sesión" style={{ width: 'min(640px,100%)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><div><h2 style={{ margin: 0, fontSize: 21 }}>{s.objetivo_principal}</h2><span className="muted">{s.duracion_min ? s.duracion_min + ' min previstos · ' : ''}{total} min en tareas</span></div><button onClick={() => setAbierta(null)} aria-label="Cerrar">✕</button></div>
          <AccionesSesion key={'a' + s.id} uid={uid} sel={sel} selNombre={SELECCIONES.find((x) => x[0] === sel)?.[1]} sesion={s} alDuplicar={async (id) => { await cargar(); setAbierta(id) }} />
          <h3>Tareas de la sesión</h3>
          {det.tareas.length ? <ol className="lista">{det.tareas.map((t) => <li key={t.orden}><b>{t.nombre}</b> <span className="muted">· {t.duracion_min || '?'} min · {TT[t.tipo]}</span><div className="muted" style={{ fontSize: 13 }}>{t.objetivo}</div><button onClick={() => ejecuta(() => quitarTareaSesion(uid, s.id, t.id, t.orden))}>Quitar</button></li>)}</ol> : <p className="muted">Sin tareas todavía.</p>}
          <div className="herr"><select value={add.tarea} onChange={(e) => setAdd({ ...add, tarea: e.target.value })} aria-label="Tarea a añadir"><option value="">Añadir tarea de la biblioteca…</option>{tareas.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}</select><input type="number" min="1" max="120" placeholder="min" style={{ width: 70 }} value={add.min} onChange={(e) => setAdd({ ...add, min: e.target.value })} /><button disabled={!add.tarea} onClick={() => ejecuta(async () => { await anadirTareaSesion(uid, s.id, add.tarea, add.min); setAdd({ tarea: '', min: '' }) })}>Añadir</button></div>
          <h3>Conceptos que se trabajan</h3>
          <div className="chips" style={{ maxHeight: 120, overflow: 'auto' }}>{conceptos.map((c) => { const on = det.conceptos.some((x) => x.id === c.id); return <button key={c.id} className={'chip' + (on ? ' sel e-evaluado' : '')} onClick={() => ejecuta(() => conceptosSesion(uid, s.id, on ? det.conceptos.filter((x) => x.id !== c.id).map((x) => x.id) : [...det.conceptos.map((x) => x.id), c.id]))}>{c.nombre}</button> })}</div>
          <h3>Evaluación de la sesión</h3>
          <form className="form" onSubmit={(ev) => { ev.preventDefault(); ejecuta(() => registroSesion(uid, s.id, reg)) }}>
            <label>Qué se hizo<textarea maxLength={800} value={reg.hecho} onChange={(e) => setReg({ ...reg, hecho: e.target.value })} /></label>
            <label>Qué se logró (comportamientos observados)<textarea maxLength={800} value={reg.logrado} onChange={(e) => setReg({ ...reg, logrado: e.target.value })} /></label>
            <label>Qué retomar en sesiones posteriores<textarea maxLength={800} value={reg.retomar} onChange={(e) => setReg({ ...reg, retomar: e.target.value })} /></label>
            <button className="p" type="submit">Guardar evaluación</button>
          </form>
          <p className="muted">Sin nombres de jugadores en el registro.</p>
          <RegistroSesion key={s.id} uid={uid} sid={s.id} />
        </aside>)}
    </>)
}

// ------------------------------------------------------------ Creador de tareas y sesiones (genera un encargo para una IA externa)
