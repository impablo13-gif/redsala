// Alta de jugadores por lista, importación desde Toma de Datos, traslado al partido, decisiones propias y observación a ciegas.
import { useCallback, useEffect, useState } from 'react'
import {
  SELECCIONES, importarJugadores, listarPartidos, guardarEstadisticasJugador, trasladoPartido, marcarTraslado, resumenTraslado,
  listarDecisiones, crearDecision, revisarDecision, listarRondas, crearRonda, entregarObservacion, leerRonda,
} from './db.js'
import { analizarJugadores, filasCSV, partidosNPA, recuentosNPA, hoy } from './campo.js'
import { leerArchivo } from './lectura.js'
import { plantillaSel } from './Campo.jsx'
import { msg } from './Staff.jsx'

const SEL = Object.fromEntries(SELECCIONES)
const Aviso = ({ t }) => (t ? <div className="aviso" role="alert">{t}</div> : null)
const nombre = (j) => (j ? `${j.dorsal != null ? j.dorsal + ' · ' : ''}${j.nombre} ${j.apellidos}` : '—')
const Jugador = ({ lista, value, onChange }) => <label>Jugador<select required value={value} onChange={(e) => onChange(e.target.value)}><option value="">Elige…</option>{lista.map((j) => <option key={j.id} value={j.id}>{nombre(j)}</option>)}</select></label>

// Carga datos de la selección y ejecuta acciones recargando después.
function useDatos(cargar, deps) {
  const [d, setD] = useState(null), [aviso, setAviso] = useState('')
  const recarga = useCallback(async () => { try { setD(await cargar()) } catch (e) { setAviso(msg(e)) } }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setD(null); setAviso(''); recarga() }, [recarga])
  const ejecuta = async (fn) => { setAviso(''); try { await fn(); await recarga(); return true } catch (e) { setAviso(msg(e)); return false } }
  return { d, aviso, setAviso, ejecuta }
}

export function AltaJugadores({ uid, sel }) {
  const [filas, setFilas] = useState(null), [aviso, setAviso] = useState(''), [ok, setOk] = useState('')
  const leer = async (file) => {
    setAviso(''); setOk(''); setFilas(null)
    try {
      const r = await leerArchivo(file)
      if (!r.ok) throw new Error(r.aviso || 'No se pudo leer el archivo.')
      const tabla = /\.xlsx$/i.test(file.name) ? r.texto.split(/^## Hoja \d+\n/m)[1].split('\n').filter(Boolean).map((l) => l.split('\t')) : filasCSV(r.texto)
      setFilas(analizarJugadores(tabla, await plantillaSel(uid, sel)))
    } catch (e) { setAviso(msg(e)) }
  }
  const validas = (filas || []).filter((f) => !f.error && !f.duplicado)
  return (
    <>
      <h1>Alta de jugadores por lista</h1>
      <p className="sub">Excel (.xlsx, primera hoja) o CSV con las columnas <b>nombre, apellidos, nacimiento</b> y, si quieres, club, posición y dorsal. Entran en la {SEL[sel]}. Máximo 200.</p>
      <Aviso t={aviso} />{ok && <div className="aviso" role="status">{ok}</div>}
      <label>Archivo<input type="file" accept=".xlsx,.csv" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) leer(f) }} /></label>
      {filas && <>
        <div className="tabla-ancha"><table><thead><tr><th>Fila</th><th>Dorsal</th><th>Jugador</th><th>Nacimiento</th><th>Club</th><th>Estado</th></tr></thead>
          <tbody>{filas.map((f) => <tr key={f.fila}><td>{f.fila}</td><td>{f.dorsal}</td><td>{f.nombre} {f.apellidos}</td><td>{f.nacimiento}</td><td>{f.club}</td><td>{f.error || (f.duplicado ? 'Ya consta: no se añade' : 'Nuevo')}</td></tr>)}</tbody></table></div>
        <button className="p" disabled={!validas.length} onClick={async () => { try { const n = await importarJugadores(uid, sel, validas); setOk(`${n} jugadores dados de alta.`); setFilas(null) } catch (e) { setAviso(msg(e)) } }}>Dar de alta {validas.length}</button>
      </>}
    </>)
}

export function ImportarToma({ uid, sel }) {
  const { d, aviso, setAviso } = useDatos(async () => ({ ...(await listarPartidos(uid, sel)), plantilla: await plantillaSel(uid, sel) }), [uid, sel])
  const [archivo, setArchivo] = useState(null), [origen, setOrigen] = useState(0), [pid, setPid] = useState(''), [ok, setOk] = useState('')
  const rec = archivo ? recuentosNPA(archivo[origen]) : null
  const porDorsal = new Map((d?.plantilla || []).filter((j) => j.dorsal != null).map((j) => [j.dorsal, j]))
  const casan = (rec?.jugadores || []).filter((r) => porDorsal.has(r.dorsal))
  const guardar = async () => {
    setAviso(''); setOk('')
    try {
      for (const r of casan) await guardarEstadisticasJugador(uid, pid, porDorsal.get(r.dorsal).id, { goles: r.goles, asistencias: r.asistencias, faltas: r.faltas, amarillas: r.amarillas, rojas: r.rojas })
      setOk(`Estadísticas guardadas de ${casan.length} jugadores.`); setArchivo(null)
    } catch (e) { setAviso(msg(e)) }
  }
  return (
    <>
      <h1>Traer un partido de Toma de Datos</h1>
      <p className="sub">Sube el JSON exportado (partido o copia completa). Los jugadores se casan por <b>dorsal</b>. Sustituye goles, asistencias, faltas y tarjetas del partido elegido; no trae minutos ni quintetos.</p>
      <Aviso t={aviso} />{ok && <div className="aviso" role="status">{ok}</div>}
      <label>Archivo de Toma de Datos<input type="file" accept=".json,application/json" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; setAviso(''); setOk(''); try { setArchivo(partidosNPA(await f.text())); setOrigen(0) } catch (er) { setArchivo(null); setAviso(msg(er)) } }} /></label>
      {archivo && d && <div className="form">
        <label>Partido del archivo<select value={origen} onChange={(e) => setOrigen(Number(e.target.value))}>{archivo.map((m, i) => <option key={i} value={i}>{String(m.date).slice(0, 10)} · {m.rivalName || 'rival'}</option>)}</select></label>
        <label>Partido de RedSala<select value={pid} onChange={(e) => setPid(e.target.value)}><option value="">Elige…</option>{d.partidos.map((p) => <option key={p.id} value={p.id}>{p.fecha} · {p.rival || 'rival'}</option>)}</select></label>
        <div className="tabla-ancha"><table><thead><tr><th>Dorsal</th><th>En RedSala</th><th>Goles</th><th>Asist.</th><th>Faltas</th><th>Amar.</th><th>Rojas</th></tr></thead>
          <tbody>{rec.jugadores.map((r) => <tr key={r.dorsal}><td>{r.dorsal}</td><td>{porDorsal.has(r.dorsal) ? nombre(porDorsal.get(r.dorsal)) : 'sin jugador con ese dorsal: no entra'}</td><td>{r.goles}</td><td>{r.asistencias}</td><td>{r.faltas}</td><td>{r.amarillas}</td><td>{r.rojas}</td></tr>)}</tbody></table></div>
        {rec.sinDorsal.length > 0 && <p className="muted">Sin dorsal en el archivo (no entran): {rec.sinDorsal.join(', ')}</p>}
        <button className="p" disabled={!pid || !casan.length} onClick={guardar}>Guardar en el partido</button>
      </div>}
    </>)
}

const APARECIO = [['si', 'Sí'], ['a_medias', 'A medias'], ['no', 'No']]
export function Traslado({ uid, sel }) {
  const [pid, setPid] = useState('')
  const base = useDatos(async () => ({ partidos: (await listarPartidos(uid, sel)).partidos, resumen: await resumenTraslado(uid, sel) }), [uid, sel])
  const det = useDatos(async () => (pid ? trasladoPartido(uid, pid) : null), [uid, pid])
  useEffect(() => setPid(''), [sel])
  const marca = async (c, cambio) => { if (await det.ejecuta(() => marcarTraslado(uid, pid, c.id, { aparecio: c.aparecio, nota: c.nota, clip_id: c.clip_id, ...cambio }))) base.ejecuta(async () => {}) }
  return (
    <>
      <h1>Del entreno al partido</h1>
      <p className="sub">Para cada concepto que has entrenado, di si apareció en el partido. Solo salen los conceptos enlazados a sesiones de {SEL[sel]}.</p>
      <Aviso t={base.aviso || det.aviso} />
      <label>Partido<select value={pid} onChange={(e) => setPid(e.target.value)}><option value="">Elige…</option>{(base.d?.partidos || []).map((p) => <option key={p.id} value={p.id}>{p.fecha} · {p.rival || 'rival'}</option>)}</select></label>
      {det.d && !det.d.conceptos.length && <p className="muted">Todavía no hay conceptos enlazados a sesiones. Márcalos en Sesiones.</p>}
      {det.d?.conceptos.map((c) => <div key={c.id} className="tarjeta" style={{ marginTop: 8 }}>
        <b>{c.nombre}</b> <span className="muted">· entrenado en {c.sesiones} sesiones</span>
        <div className="herr" role="group" aria-label={`¿Apareció ${c.nombre}?`}>{APARECIO.map(([k, t]) => <button key={k} className={c.aparecio === k ? 'on' : ''} aria-pressed={c.aparecio === k} onClick={() => marca(c, { aparecio: c.aparecio === k ? null : k })}>{t}</button>)}</div>
        {c.aparecio && <div className="dos">
          <label>Nota<input key={c.nota || ''} defaultValue={c.nota || ''} maxLength={300} onBlur={(e) => e.target.value !== (c.nota || '') && marca(c, { nota: e.target.value })} /></label>
          <label>Clip<select value={c.clip_id || ''} onChange={(e) => marca(c, { clip_id: e.target.value })}><option value="">Sin clip</option>{det.d.clips.map((x) => <option key={x.id} value={x.id}>{x.titulo}</option>)}</select></label>
        </div>}
      </div>)}
      {base.d?.resumen.length > 0 && <><h2>Acumulado de la temporada</h2>
        <div className="tabla-ancha"><table><thead><tr><th>Concepto</th><th>Sí</th><th>A medias</th><th>No</th></tr></thead><tbody>{base.d.resumen.map((r) => <tr key={r.id}><td>{r.nombre}</td><td>{r.si}</td><td>{r.a_medias}</td><td>{r.no}</td></tr>)}</tbody></table></div></>}
    </>)
}

const DEC = { convocar: 'Convocar', no_convocar: 'No convocar', seguir: 'Seguir observando' }
export function Decisiones({ uid, sel }) {
  const { d, aviso, ejecuta } = useDatos(async () => ({ lista: await listarDecisiones(uid, sel), plantilla: await plantillaSel(uid, sel) }), [uid, sel])
  const enTres = () => { const f = new Date(); f.setMonth(f.getMonth() + 3); return f.toLocaleDateString('sv') }
  const [f, setF] = useState({ jugador_id: '', decision: 'convocar', espero: '', revisar_el: enTres() })
  const [paso, setPaso] = useState({})
  const jug = new Map((d?.plantilla || []).map((j) => [j.id, j]))
  return (
    <>
      <h1>Revisar mis decisiones</h1>
      <p className="sub">Escribe hoy qué esperas ver y vuelve en la fecha. <b>Solo lo ves tú</b> y lo que esperabas no se puede cambiar. Sin puntuar al jugador.</p>
      <Aviso t={aviso} />
      <form className="tarjeta form" onSubmit={async (e) => { e.preventDefault(); if (await ejecuta(() => crearDecision(uid, sel, f))) setF({ ...f, jugador_id: '', espero: '' }) }}>
        <div className="dos"><Jugador lista={d?.plantilla || []} value={f.jugador_id} onChange={(v) => setF({ ...f, jugador_id: v })} />
          <label>Decisión<select value={f.decision} onChange={(e) => setF({ ...f, decision: e.target.value })}>{Object.entries(DEC).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label></div>
        <label>Qué espero ver<textarea required minLength={5} maxLength={500} value={f.espero} onChange={(e) => setF({ ...f, espero: e.target.value })} /></label>
        <label>Revisar el<input type="date" required value={f.revisar_el} onChange={(e) => setF({ ...f, revisar_el: e.target.value })} /></label>
        <button className="p" type="submit">Guardar</button>
      </form>
      {d?.lista.map((x) => <div key={x.id} className="tarjeta" style={{ marginTop: 8 }}>
        <b>{nombre(jug.get(x.jugador_id))}</b> <span className="chip">{DEC[x.decision]}</span> <span className="muted">· {x.fecha} · revisar el {x.revisar_el}{!x.paso && x.revisar_el <= hoy() ? ' · TOCA REVISAR' : ''}</span>
        <p><b>Esperaba:</b> {x.espero}</p>
        {x.paso ? <p><b>Pasó:</b> {x.paso}</p> : <form className="form" onSubmit={(e) => { e.preventDefault(); ejecuta(() => revisarDecision(uid, x.id, paso[x.id])) }}>
          <label>Qué pasó de verdad<textarea required maxLength={500} value={paso[x.id] || ''} onChange={(e) => setPaso({ ...paso, [x.id]: e.target.value })} /></label><button type="submit">Cerrar la revisión</button></form>}
      </div>)}
    </>)
}

const EJES = [['tecnica', 'Técnica'], ['tactica', 'Táctica'], ['actitud', 'Actitud'], ['fisico', 'Físico']]
const VAL = { destaca: 'Destaca', correcto: 'Correcto', a_mejorar: 'A mejorar', no_visto: 'No visto' }
const VACIA = { tecnica: 'no_visto', tactica: 'no_visto', actitud: 'no_visto', fisico: 'no_visto', nota: '' }

function Ronda({ uid, r, jugador, ejecuta }) {
  const [o, setO] = useState(VACIA), [ver, setVer] = useState(null), [aviso, setAviso] = useState('')
  return (
    <div className="tarjeta" style={{ marginTop: 8 }}>
      <b>{nombre(jugador)}</b> <span className="muted">· {r.contexto} · {r.fecha} · {r.entregas} entregadas</span>
      <Aviso t={aviso} />
      {!r.entregada ? <form className="form" onSubmit={(e) => { e.preventDefault(); ejecuta(() => entregarObservacion(uid, r.id, o)) }}>
        <div className="dos">{EJES.map(([k, t]) => <label key={k}>{t}<select value={o[k]} onChange={(e) => setO({ ...o, [k]: e.target.value })}>{Object.entries(VAL).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>)}</div>
        <label>Nota<textarea maxLength={500} value={o.nota} onChange={(e) => setO({ ...o, nota: e.target.value })} /></label>
        <button className="p" type="submit">Entregar (no se puede cambiar)</button></form>
        : <button onClick={() => (ver ? setVer(null) : leerRonda(uid, r.id).then(setVer).catch((e) => setAviso(msg(e))))}>{ver ? 'Ocultar' : 'Comparar'}</button>}
      {ver && <>
        <div className="tabla-ancha"><table><thead><tr><th></th>{ver.map((v, i) => <th key={i}>{v.mia ? 'Tú' : v.autor}</th>)}</tr></thead>
          <tbody>{EJES.map(([k, t]) => { const distintas = new Set(ver.map((v) => v[k]).filter((x) => x !== 'no_visto')).size > 1; return <tr key={k}><th>{t}{distintas ? ' ≠' : ''}</th>{ver.map((v, i) => <td key={i}>{VAL[v[k]]}</td>)}</tr> })}</tbody></table></div>
        {ver.filter((v) => v.nota).map((v, i) => <p key={i}><b>{v.mia ? 'Tú' : v.autor}:</b> {v.nota}</p>)}
        <p className="muted">≠ marca dónde discrepáis: es el tema para la reunión.</p>
      </>}
    </div>)
}

export function Ciegas({ uid, sel }) {
  const { d, aviso, ejecuta } = useDatos(async () => ({ rondas: await listarRondas(uid, sel), plantilla: await plantillaSel(uid, sel) }), [uid, sel])
  const [f, setF] = useState({ jugador_id: '', contexto: '' })
  const jug = new Map((d?.plantilla || []).map((j) => [j.id, j]))
  return (
    <>
      <h1>Observación a ciegas</h1>
      <p className="sub">Cada técnico apunta lo suyo sin ver lo de los demás. Al entregar, se abren todas para compararlas.</p>
      <Aviso t={aviso} />
      <form className="tarjeta form" onSubmit={async (e) => { e.preventDefault(); if (await ejecuta(() => crearRonda(uid, sel, f.jugador_id, f.contexto))) setF({ jugador_id: '', contexto: '' }) }}>
        <div className="dos"><Jugador lista={d?.plantilla || []} value={f.jugador_id} onChange={(v) => setF({ ...f, jugador_id: v })} />
          <label>Partido o sesión<input required minLength={3} maxLength={160} value={f.contexto} onChange={(e) => setF({ ...f, contexto: e.target.value })} /></label></div>
        <button className="p" type="submit">Abrir ronda</button>
      </form>
      {d?.rondas.map((r) => <Ronda key={r.id + r.entregada} uid={uid} r={r} jugador={jug.get(r.jugador_id)} ejecuta={ejecuta} />)}
    </>)
}
