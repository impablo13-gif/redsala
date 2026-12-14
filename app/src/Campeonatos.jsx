import { useCallback, useEffect, useState } from 'react'
import {
  SELECCIONES, AMBITOS, TIPOS_FASE, TIPOS_INCIDENCIA_CAMP, listarCampeonatos, detalleCampeonato, crearCampeonato, actualizarCampeonato, estadoCampeonato, crearFase, borrarFase,
  guardarClasificacion, borrarClasificacion, crearPartidoCampeonato, resultadoPartido, crearIncidenciaCamp, resolverIncidenciaCamp, vincularConvocatoriaCamp, desvincularConvocatoriaCamp,
  vincularDocumentoCamp, desvincularDocumentoCamp, fijarLimiteCampeonato,
} from './db.js'

const AMB = Object.fromEntries(AMBITOS), TFA = Object.fromEntries(TIPOS_FASE), TIN = Object.fromEntries(TIPOS_INCIDENCIA_CAMP)
const EST = { planificado: 'Planificado', en_curso: 'En curso', finalizado: 'Finalizado' }
const clase = { planificado: 'e-prioritario', en_curso: 'e-convocado', finalizado: 'p-baja' }
const SECCIONES = [['resumen', 'Resumen y normativa'], ['fases', 'Fases y clasificación'], ['partidos', 'Partidos'], ['vinc', 'Convocatorias y documentos'], ['inc', 'Incidencias'], ['balance', 'Balance']]

function mensaje(e) {
  const m = String(e?.message || e)
  if (/row-level security|permission denied|sin permiso/.test(m)) return 'Tu rol no permite esta acción en esta selección. Lo decide la base de datos, no la pantalla.'
  if (/datos de salud/.test(m)) return 'El texto parece contener datos de salud: RedSala no los almacena. Reformúlalo sin ellos.'
  if (/duplicate|unique/.test(m)) return 'Ya existe un registro con esos datos (nombre, orden de fase o equipo repetidos).'
  if (/dentro de las fechas/.test(m)) return 'La fase debe caer dentro de las fechas del campeonato.'
  if (/campeonato está finalizado|ya está finalizado|no cambia/.test(m)) return 'El campeonato está finalizado: no admite este cambio.'
  if (/balance/.test(m)) return 'Para finalizar escribe y guarda el balance del campeonato (mínimo 10 caracteres).'
  if (/misma selección/.test(m)) return 'Debe ser de la misma selección y temporada que el campeonato.'
  if (/documentos aprobados/.test(m)) return 'Solo se vinculan documentos aprobados.'
  if (/limite_edad/.test(m)) return 'Un límite de edad confirmado exige citar la fuente (por ejemplo, el artículo de las bases) y un año entre 1990 y 2040.'
  if (/check/i.test(m)) return 'Algún valor no es válido (en la clasificación, PJ debe ser G + E + P; fin ≥ inicio; nombre de 3 a 120 caracteres).'
  return m
}
const fecha = (s) => (s ? String(s).slice(0, 10) : '—')

export default function Campeonatos({ uid, usuario, sel }) {
  const [lista, setLista] = useState(null)
  const [abierto, setAbierto] = useState(null)
  const [nuevo, setNuevo] = useState(false)
  const [aviso, setAviso] = useState('')
  const cargar = useCallback(async () => { try { setLista(await listarCampeonatos(uid, sel)); setAviso('') } catch (e) { setLista([]); setAviso(mensaje(e)) } }, [uid, sel])
  useEffect(() => { setLista(null); setAbierto(null); cargar() }, [cargar])
  const ejecuta = async (fn) => { try { await fn(); setAviso(''); await cargar() } catch (e) { setAviso(mensaje(e)) } }
  return (
    <>
      <h1>Campeonatos y torneos</h1>
      <p className="sub">Cada campeonato tiene su expediente: normativa con su fuente, <b>límite de edad</b> de la competición, fases, clasificación, partidos, convocatorias, documentos, incidencias y balance. Solo se muestra lo que se haya registrado: no se inventa información oficial.</p>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      <div className="herr"><span style={{ flex: 1 }} /><button className="p" onClick={() => setNuevo(!nuevo)}>{nuevo ? 'Cancelar' : '+ Nuevo campeonato'}</button></div>
      {nuevo && <Formulario uid={uid} sel={sel} ejecuta={ejecuta} fin={() => setNuevo(false)} abrir={setAbierto} />}
      <div className="marco"><table><thead><tr><th>Campeonato</th><th>Ámbito</th><th>Fechas</th><th>Estado</th><th>Límite de edad</th><th>Partidos</th><th>Incidencias</th></tr></thead><tbody>
        {(lista || []).map((c) => <tr key={c.id} className={c.id === abierto ? 'activa' : ''} onClick={() => setAbierto(c.id === abierto ? null : c.id)}>
          <td><b>{c.nombre}</b><div className="muted" style={{ fontSize: 12 }}>{c.organizador || 'organizador sin registrar'} · {c.sede || 'sede sin registrar'}</div></td><td>{AMB[c.ambito]}</td><td>{fecha(c.inicio)} → {fecha(c.fin)}</td>
          <td><span className={'chip ' + clase[c.estado]}>{EST[c.estado]}</span></td>
          <td>{c.limite_edad ? <>nacidos en {c.limite_edad} o después <span className={'chip ' + (c.limite_origen === 'confirmado' ? 'e-convocado' : '')}>{c.limite_origen}</span></> : <span className="muted">sin registrar</span>}</td>
          <td>{c.jugados}/{c.partidos}</td><td>{c.abiertas ? <span className="chip p-alta">{c.abiertas}</span> : 0}</td></tr>)}
        {lista && !lista.length && <tr style={{ cursor: 'default' }}><td colSpan="7" className="muted">Sin campeonatos visibles para este usuario en esta selección.</td></tr>}</tbody></table></div>
      {abierto && <Expediente key={abierto} uid={uid} id={abierto} usuario={usuario} cerrar={() => setAbierto(null)} refrescarLista={cargar} />}
    </>)
}

function Formulario({ uid, sel, ejecuta, fin, abrir }) {
  const [c, setC] = useState({ nombre: '', organizador: '', ambito: 'oficial', pais: '', sede: '', inicio: '', fin: '', formato: '' })
  const set = (k) => (e) => setC({ ...c, [k]: e.target.value })
  return (
    <form className="tarjeta form" style={{ marginBottom: 12 }} onSubmit={(e) => { e.preventDefault(); ejecuta(async () => { const id = await crearCampeonato(uid, { ...c, seleccion: sel }); fin(); abrir(id) }) }}>
      <h2>Nuevo campeonato</h2>
      <div className="dos"><label>Nombre<input required minLength={3} maxLength={120} value={c.nombre} onChange={set('nombre')} /></label><label>Ámbito<select value={c.ambito} onChange={set('ambito')}>{AMBITOS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label></div>
      <div className="dos"><label>Organizador (opcional)<input maxLength={120} value={c.organizador} onChange={set('organizador')} /></label><label>País (opcional)<input maxLength={60} value={c.pais} onChange={set('pais')} /></label></div>
      <div className="dos"><label>Sede (opcional)<input maxLength={160} value={c.sede} onChange={set('sede')} /></label><label>Formato (opcional)<input maxLength={1000} value={c.formato} onChange={set('formato')} /></label></div>
      <div className="dos"><label>Inicio<input type="date" value={c.inicio} onChange={set('inicio')} /></label><label>Fin<input type="date" value={c.fin} onChange={set('fin')} /></label></div>
      <button className="p" type="submit">Crear (planificado)</button>
      <p className="muted">Rellena solo lo que conozcas por una fuente: lo demás se queda vacío. El límite de edad y la normativa se registran después con su fuente.</p>
    </form>)
}

function Expediente({ uid, id, usuario, cerrar, refrescarLista }) {
  const [d, setD] = useState(null)
  const [tab, setTab] = useState('resumen')
  const [ed, setEd] = useState(null)
  const [aviso, setAviso] = useState('')
  const cargar = useCallback(async () => { try { const x = await detalleCampeonato(uid, id); setD(x); setEd((e) => e || { ...x.c }); setAviso('') } catch (e) { setAviso(mensaje(e)) } }, [uid, id])
  useEffect(() => { cargar() }, [cargar])
  const ejecuta = async (fn, soltarEd) => { try { await fn(); setAviso(''); if (soltarEd) setEd(null); await cargar(); await refrescarLista() } catch (e) { setAviso(mensaje(e)) } }
  if (!d?.c) return <aside className="ficha"><p className="muted">{aviso || 'Cargando…'}</p><button onClick={cerrar}>Cerrar</button></aside>
  const c = d.c, cerrado = c.estado === 'finalizado'
  const e = ed || c, set = (k) => (x) => setEd({ ...e, [k]: x.target.value })
  const guardar = (ev) => { ev.preventDefault(); ejecuta(() => actualizarCampeonato(uid, id, e), true) }
  return (
    <aside className="ficha" aria-label="Expediente del campeonato" style={{ width: 'min(760px,100%)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><div><h2 style={{ margin: 0, fontSize: 21 }}>{c.nombre}</h2><span className="muted">{AMB[c.ambito]} · {fecha(c.inicio)} → {fecha(c.fin)} · temporada {c.temporada_id}</span></div><button onClick={cerrar} aria-label="Cerrar">✕</button></div>
      <div className="herr" style={{ margin: '8px 0 0' }}><span className={'chip ' + clase[c.estado]}>{EST[c.estado]}</span>{c.estado === 'planificado' && <button className="s" onClick={() => ejecuta(() => estadoCampeonato(uid, id, 'en_curso'))}>Iniciar</button>}</div>
      <div className="pestanas">{SECCIONES.map(([k, t]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{t}</button>)}</div>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      {tab === 'resumen' && <Resumen d={d} e={e} set={set} guardar={guardar} cerrado={cerrado} uid={uid} usuario={usuario} ejecuta={ejecuta} />}
      {tab === 'fases' && <Fases d={d} id={id} cerrado={cerrado} uid={uid} ejecuta={ejecuta} />}
      {tab === 'partidos' && <Partidos d={d} c={c} uid={uid} ejecuta={ejecuta} />}
      {tab === 'vinc' && <Vinculos d={d} id={id} uid={uid} ejecuta={ejecuta} />}
      {tab === 'inc' && <Incidencias d={d} id={id} uid={uid} ejecuta={ejecuta} />}
      {tab === 'balance' && (
        <form className="form" onSubmit={guardar}>
          <label>Balance del campeonato<textarea maxLength={3000} value={e.balance ?? ''} onChange={set('balance')} /></label>
          <div className="herr"><button className="p" type="submit">Guardar balance</button>
            {!cerrado && <button type="button" className="s" onClick={() => window.confirm('Al finalizar no cambian fechas ni fases. ¿Finalizar?') && ejecuta(async () => { await actualizarCampeonato(uid, id, e); await estadoCampeonato(uid, id, 'finalizado') })}>Finalizar campeonato</button>}</div>
          <p className="muted">Para finalizar hace falta el balance (mínimo 10 caracteres). Es una valoración del cuerpo técnico; no hay análisis automático.</p>
        </form>)}
    </aside>)
}

function Resumen({ d, e, set, guardar, cerrado, uid, usuario, ejecuta }) {
  const [l, setL] = useState({ anio: '', origen: 'confirmado', fuente: '' })
  const puede = usuario.rol === 'Administración' || usuario.rol === 'Coordinación'
  const campo = (k, t, max = 200, area) => (area ? <label>{t}<textarea maxLength={max} value={e[k] ?? ''} onChange={set(k)} /></label> : <label>{t}<input maxLength={max} value={e[k] ?? ''} onChange={set(k)} /></label>)
  return (
    <>
      <div className="tarjeta" style={{ marginBottom: 12 }}>
        <h3 style={{ marginTop: 0 }}>Límite de edad de esta competición</h3>
        <p className="muted" style={{ marginTop: 0 }}>Año de nacimiento mínimo (nacidos en ese año o después). Lo fija administración o coordinación tras leer las bases, citando la fuente. Mientras no haya uno confirmado se usa el supuesto «2027 − N».</p>
        {d.limites.length ? <ol className="lista">{d.limites.map((x, i) => <li key={i}><b>{x.anio}</b> <span className={'chip ' + (x.origen === 'confirmado' ? 'e-convocado' : '')}>{x.origen}</span> <span className="muted">· {fecha(x.en)} · {x.fuente || 'sin fuente'}{i === 0 ? ' · vigente' : ''}</span></li>)}</ol> : <p className="muted">Sin límite registrado para este campeonato.</p>}
        {puede ? (
          <form className="form" onSubmit={(ev) => { ev.preventDefault(); ejecuta(async () => { await fijarLimiteCampeonato(uid, d.c, Number(l.anio), l.origen, l.fuente); setL({ ...l, anio: '', fuente: '' }) }) }}>
            <div className="dos"><label>Nacidos en este año o después<input type="number" min="1990" max="2040" required value={l.anio} onChange={(x) => setL({ ...l, anio: x.target.value })} /></label><label>Origen<select value={l.origen} onChange={(x) => setL({ ...l, origen: x.target.value })}><option value="confirmado">Confirmado (según las bases)</option><option value="supuesto">Supuesto</option></select></label></div>
            <label>Fuente (obligatoria si está confirmado)<input maxLength={300} value={l.fuente} onChange={(x) => setL({ ...l, fuente: x.target.value })} placeholder="p. ej. Bases del campeonato, art. 5" /></label>
            <button className="p" type="submit">Registrar límite</button>
          </form>) : <p className="muted">Solo administración y coordinación registran el límite de edad.</p>}
      </div>
      <form className="form" onSubmit={guardar}>
        {campo('nombre', 'Nombre', 120)}
        <div className="dos"><label>Ámbito<select value={e.ambito} onChange={set('ambito')}>{AMBITOS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>{campo('organizador', 'Organizador', 120)}</div>
        <div className="dos">{campo('pais', 'País', 60)}{campo('sede', 'Sede', 160)}</div>
        <div className="dos"><label>Inicio<input type="date" value={e.inicio ?? ''} disabled={cerrado} onChange={set('inicio')} /></label><label>Fin<input type="date" value={e.fin ?? ''} disabled={cerrado} onChange={set('fin')} /></label></div>
        {campo('formato', 'Formato de competición', 1000, true)}{campo('normativa', 'Normativa (resumen propio)', 2000, true)}{campo('fuente_normativa', 'Fuente de la normativa', 300)}{campo('observaciones', 'Observaciones', 1000, true)}
        <button className="p" type="submit">Guardar</button>
        <p className="muted">Resume con tus palabras y cita la fuente; no se copian reglamentos completos.</p>
      </form>
    </>)
}

function Fases({ d, id, cerrado, uid, ejecuta }) {
  const [f, setF] = useState({ orden: (d.fases.at(-1)?.orden || 0) + 1, nombre: '', tipo: 'grupos', inicio: '', fin: '' })
  const [k, setK] = useState({ fase_id: d.fases[0]?.id || '', grupo: '', equipo: '', propio: false, pj: 0, g: 0, e: 0, p: 0, gf: 0, gc: 0, fuente: '' })
  const num = (c) => (x) => setK({ ...k, [c]: Number(x.target.value) })
  return (
    <>
      {!cerrado && (
        <form className="form tarjeta" onSubmit={(ev) => { ev.preventDefault(); ejecuta(async () => { await crearFase(uid, { ...f, campeonato_id: id }); setF({ ...f, orden: f.orden + 1, nombre: '' }) }) }}>
          <h3 style={{ margin: 0 }}>Nueva fase</h3>
          <div className="dos"><label>Orden<input type="number" min="1" max="20" required value={f.orden} onChange={(x) => setF({ ...f, orden: Number(x.target.value) })} /></label><label>Tipo<select value={f.tipo} onChange={(x) => setF({ ...f, tipo: x.target.value })}>{TIPOS_FASE.map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></label></div>
          <label>Nombre<input required minLength={2} maxLength={80} value={f.nombre} onChange={(x) => setF({ ...f, nombre: x.target.value })} /></label>
          <div className="dos"><label>Inicio<input type="date" value={f.inicio} onChange={(x) => setF({ ...f, inicio: x.target.value })} /></label><label>Fin<input type="date" value={f.fin} onChange={(x) => setF({ ...f, fin: x.target.value })} /></label></div>
          <button className="p" type="submit">Añadir fase</button>
        </form>)}
      {d.fases.map((fa) => (
        <div key={fa.id}><h3>{fa.orden}. {fa.nombre} <span className="chip">{TFA[fa.tipo]}</span> <span className="muted" style={{ fontWeight: 400 }}>{fecha(fa.inicio)} → {fecha(fa.fin)}</span> {!cerrado && <button onClick={() => window.confirm('¿Eliminar la fase y su clasificación?') && ejecuta(() => borrarFase(uid, fa.id))}>Quitar</button>}</h3>
          {d.clasificacion.some((x) => x.fase_id === fa.id) ? (
            <div className="marco"><table><thead><tr><th>Grupo</th><th>Equipo</th><th>PJ</th><th>G</th><th>E</th><th>P</th><th>GF</th><th>GC</th><th>Pts</th><th></th></tr></thead><tbody>
              {d.clasificacion.filter((x) => x.fase_id === fa.id).map((x) => <tr key={x.id} style={{ cursor: 'default', fontWeight: x.propio ? 700 : 400 }}><td>{x.grupo || '—'}</td><td>{x.equipo}{x.propio && ' ★'}</td><td>{x.pj}</td><td>{x.g}</td><td>{x.e}</td><td>{x.p}</td><td>{x.gf}</td><td>{x.gc}</td><td><b>{x.pts}</b></td><td><button onClick={() => ejecuta(() => borrarClasificacion(uid, x.id))}>✕</button></td></tr>)}</tbody></table></div>
          ) : <p className="muted">Sin clasificación registrada.</p>}
        </div>))}
      {d.fases.length > 0 && (
        <form className="form tarjeta" style={{ marginTop: 12 }} onSubmit={(ev) => { ev.preventDefault(); ejecuta(async () => { await guardarClasificacion(uid, k); setK({ ...k, equipo: '', pj: 0, g: 0, e: 0, p: 0, gf: 0, gc: 0 }) }) }}>
          <h3 style={{ margin: 0 }}>Transcribir la clasificación (de la fuente oficial)</h3>
          <div className="dos"><label>Fase<select value={k.fase_id} onChange={(x) => setK({ ...k, fase_id: x.target.value })}>{d.fases.map((fa) => <option key={fa.id} value={fa.id}>{fa.nombre}</option>)}</select></label><label>Grupo (opcional)<input maxLength={40} value={k.grupo} onChange={(x) => setK({ ...k, grupo: x.target.value })} /></label></div>
          <div className="dos"><label>Equipo<input required minLength={2} maxLength={80} value={k.equipo} onChange={(x) => setK({ ...k, equipo: x.target.value })} /></label><label className="chk" style={{ display: 'flex', alignSelf: 'end' }}><input type="checkbox" checked={k.propio} onChange={(x) => setK({ ...k, propio: x.target.checked })} /> Es nuestra selección</label></div>
          <div className="avanzados" style={{ gridTemplateColumns: 'repeat(6,1fr)' }}>{[['pj', 'PJ'], ['g', 'G'], ['e', 'E'], ['p', 'P'], ['gf', 'GF'], ['gc', 'GC']].map(([c, t]) => <label key={c}>{t}<input type="number" min="0" value={k[c]} onChange={num(c)} /></label>)}</div>
          <label>Fuente<input maxLength={300} value={k.fuente} onChange={(x) => setK({ ...k, fuente: x.target.value })} placeholder="Dónde se ha copiado (obligatorio por buena práctica)" /></label>
          <button className="p" type="submit">Guardar fila</button>
          <p className="muted">Los puntos se calculan (3 por victoria, 1 por empate). PJ debe ser G + E + P. La plataforma no consulta ninguna web oficial.</p>
        </form>)}
    </>)
}

function Partidos({ d, c, uid, ejecuta }) {
  const [p, setP] = useState({ rival: '', fecha: '', fase_id: '', jornada: '', local: '' })
  const [res, setRes] = useState({})
  return (
    <>
      <form className="form tarjeta" onSubmit={(ev) => { ev.preventDefault(); ejecuta(async () => { await crearPartidoCampeonato(uid, { ...p, seleccion: c.seleccion_id, campeonato_id: c.id }); setP({ ...p, rival: '', jornada: '' }) }) }}>
        <h3 style={{ margin: 0 }}>Nuevo partido</h3>
        <div className="dos"><label>Rival<input required minLength={2} maxLength={80} list="rivales" value={p.rival} onChange={(x) => setP({ ...p, rival: x.target.value })} /><datalist id="rivales">{d.rivales.map((r) => <option key={r.id} value={r.nombre} />)}</datalist></label><label>Fecha<input type="date" required value={p.fecha} onChange={(x) => setP({ ...p, fecha: x.target.value })} /></label></div>
        <div className="dos"><label>Fase<select value={p.fase_id} onChange={(x) => setP({ ...p, fase_id: x.target.value })}><option value="">Sin fase</option>{d.fases.map((fa) => <option key={fa.id} value={fa.id}>{fa.nombre}</option>)}</select></label><label>Jornada<input type="number" min="1" max="60" value={p.jornada} onChange={(x) => setP({ ...p, jornada: x.target.value })} /></label></div>
        <button className="p" type="submit">Añadir partido</button>
      </form>
      <div className="marco" style={{ marginTop: 12 }}><table><thead><tr><th>Fecha</th><th>Rival</th><th>Fase</th><th>J.</th><th>Resultado</th></tr></thead><tbody>
        {d.partidos.map((x) => <tr key={x.id} style={{ cursor: 'default' }}><td>{fecha(x.fecha)}</td><td><b>{x.rival || '—'}</b></td><td>{x.fase || '—'}</td><td>{x.jornada || '—'}</td>
          <td>{x.estado === 'jugado' ? <b>{x.goles_favor} – {x.goles_contra}</b> : (
            <span className="herr" style={{ margin: 0 }}><input type="number" min="0" style={{ width: 56 }} placeholder="GF" value={res[x.id]?.gf ?? ''} onChange={(e) => setRes({ ...res, [x.id]: { ...res[x.id], gf: e.target.value } })} /><input type="number" min="0" style={{ width: 56 }} placeholder="GC" value={res[x.id]?.gc ?? ''} onChange={(e) => setRes({ ...res, [x.id]: { ...res[x.id], gc: e.target.value } })} />
              <button disabled={res[x.id]?.gf === undefined || res[x.id]?.gc === undefined || res[x.id]?.gf === '' || res[x.id]?.gc === ''} onClick={() => ejecuta(() => resultadoPartido(uid, x.id, Number(res[x.id].gf), Number(res[x.id].gc)))}>Registrar resultado</button></span>)}</td></tr>)}
        {!d.partidos.length && <tr style={{ cursor: 'default' }}><td colSpan="5" className="muted">Sin partidos.</td></tr>}</tbody></table></div>
      <p className="muted">Las estadísticas por jugador de cada partido y su análisis se gestionarán en el módulo de partidos (pendiente).</p>
    </>)
}

function Vinculos({ d, id, uid, ejecuta }) {
  const [cv, setCv] = useState(''), [dc, setDc] = useState('')
  return (
    <div className="form">
      <h3 style={{ margin: 0 }}>Convocatorias</h3>
      <div className="herr"><select value={cv} onChange={(x) => setCv(x.target.value)} aria-label="Convocatoria a vincular"><option value="">Vincular convocatoria de la selección…</option>{d.convocatoriasDisp.filter((v) => !d.convocatorias.some((y) => y.id === v.id)).map((v) => <option key={v.id} value={v.id}>{v.titulo} · {v.estado}</option>)}</select><button disabled={!cv} onClick={() => ejecuta(async () => { await vincularConvocatoriaCamp(uid, id, cv); setCv('') })}>Vincular</button></div>
      {d.convocatorias.length ? <ul className="lista">{d.convocatorias.map((v) => <li key={v.id}><b>{v.titulo}</b> <span className="chip">{v.tipo}</span> <span className="chip">{v.estado}</span> <button onClick={() => ejecuta(() => desvincularConvocatoriaCamp(uid, id, v.id))}>Quitar</button></li>)}</ul> : <p className="muted">Sin convocatorias vinculadas.</p>}
      <h3>Documentos (normativa, reglamentos, informes)</h3>
      <div className="herr"><select value={dc} onChange={(x) => setDc(x.target.value)} aria-label="Documento a vincular"><option value="">Vincular un documento aprobado…</option>{d.documentosDisp.filter((v) => !d.documentos.some((y) => y.id === v.id)).map((v) => <option key={v.id} value={v.id}>{v.nombre} (v{v.version})</option>)}</select><button disabled={!dc} onClick={() => ejecuta(async () => { await vincularDocumentoCamp(uid, id, dc); setDc('') })}>Vincular</button></div>
      {d.documentos.length ? <ul className="lista">{d.documentos.map((v) => <li key={v.id}><b>{v.nombre}</b> <span className="muted">v{v.version} · {v.tipo_detectado || '—'}</span> <button onClick={() => ejecuta(() => desvincularDocumentoCamp(uid, id, v.id))}>Quitar</button></li>)}</ul> : <p className="muted">Sin documentos vinculados. Se suben y se aprueban en el Centro de documentos: allí puedes subir las bases del campeonato.</p>}
    </div>)
}

function Incidencias({ d, id, uid, ejecuta }) {
  const [i, setI] = useState({ fecha: new Date().toISOString().slice(0, 10), tipo: 'normativa', descripcion: '' })
  const [res, setRes] = useState({})
  return (
    <div className="form">
      <form className="form tarjeta" onSubmit={(ev) => { ev.preventDefault(); ejecuta(async () => { await crearIncidenciaCamp(uid, { ...i, campeonato_id: id }); setI({ ...i, descripcion: '' }) }) }}>
        <div className="dos"><label>Fecha<input type="date" required value={i.fecha} onChange={(x) => setI({ ...i, fecha: x.target.value })} /></label><label>Tipo<select value={i.tipo} onChange={(x) => setI({ ...i, tipo: x.target.value })}>{TIPOS_INCIDENCIA_CAMP.map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></label></div>
        <label>Descripción<textarea required minLength={3} maxLength={800} value={i.descripcion} onChange={(x) => setI({ ...i, descripcion: x.target.value })} /></label>
        <button className="p" type="submit">Registrar incidencia</button>
      </form>
      {d.incidencias.length ? <ol className="lista" style={{ listStyle: 'none', paddingLeft: 0 }}>{d.incidencias.map((x) => (
        <li key={x.id} className="tarjeta" style={{ padding: '8px 12px', marginBottom: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span><b>{x.fecha}</b> <span className="chip">{TIN[x.tipo]}</span> {x.descripcion}</span><span className={'chip ' + (x.resuelta ? 'e-convocado' : 'p-alta')}>{x.resuelta ? 'resuelta' : 'abierta'}</span></div>
          <div className="muted" style={{ fontSize: 12.5 }}>{x.quien || '—'}{x.resolucion ? ` · Resolución: ${x.resolucion}` : ''}</div>
          {!x.resuelta && <div className="herr" style={{ margin: '6px 0 0' }}><input style={{ flex: 1 }} placeholder="Cómo se resolvió" maxLength={800} value={res[x.id] || ''} onChange={(e) => setRes({ ...res, [x.id]: e.target.value })} /><button onClick={() => ejecuta(() => resolverIncidenciaCamp(uid, x.id, res[x.id]))}>Marcar resuelta</button></div>}
        </li>))}</ol> : <p className="muted">Sin incidencias.</p>}
    </div>)
}
