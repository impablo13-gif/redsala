import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  PLAN_CLAVES, listarPartidos, crearPartido, resultadoPartido, estadisticasPartido, guardarEstadisticasJugador, comparativaSeleccion, listarRivales, fichasRival, crearRival, crearFichaRival,
  listarPlanes, guardarPlan, cerrarPlan, informesSeleccion, informesColectivos, leerInformeColectivo, crearInformeColectivo, cerrarInformeColectivo, SELECCIONES,
} from './db.js'
import { leerCSVPartidos, analizarCSV, CAMPOS_CSV } from './csv.js'
import HojaBanquillo from './Hoja.jsx'
import { Quintetos, EquipoPortero } from './Staff.jsx'

const fd = (s) => (s ? String(s).slice(0, 10) : '—')
function mensaje(e) {
  const m = String(e?.message || e)
  if (/row-level security|permission denied|sin permiso|solo el autor/.test(m)) return 'Tu rol no permite esta acción en esta selección. Lo decide la base de datos, no la pantalla.'
  if (/datos de salud/.test(m)) return 'El texto parece contener datos de salud: RedSala no los almacena. Reformúlalo sin ellos.'
  if (/dorsales|números de jugadores rivales/.test(m)) return 'No se registran dorsales ni números de jugadores rivales (son menores). Solo el campo «Individualidades» admite referirse a un jugador, por función o dorsal.'
  if (/ABP aprobadas/.test(m)) return 'Solo se pueden elegir jugadas de ABP aprobadas por el grupo de trabajo.'
  if (/cerrado no se modifica/.test(m)) return 'El plan cerrado no se modifica.'
  if (/límite de lecturas/.test(m)) return 'Has alcanzado el límite de lecturas por hora de datos de menores. Espera un rato.'
  if (/duplicate|unique/.test(m)) return 'Ya existe un registro con esos datos.'
  if (/check/i.test(m)) return 'Algún valor no es válido (revisa fechas, marcador y longitudes).'
  return m
}

// ------------------------------------------------------------ Partidos y estadísticas
function leerInforme(texto, mapa = null) {
  if (!texto.trim().startsWith('{')) { const r = leerCSVPartidos(texto, mapa); leerInforme.avisos = r.errores; return r.partidos }
  leerInforme.avisos = []
  let j; try { j = JSON.parse(texto) } catch { throw new Error('El archivo no es un JSON válido.') }
  let crudos = []
  if (j?.formato === 'npa-stats-partido' && j.partido?.date) crudos = [j.partido]
  else if (j?.formato === 'npa-stats-copia' && j.datos && typeof j.datos === 'object') {
    for (const [k, v] of Object.entries(j.datos)) { if (!k.startsWith('matches:')) continue; try { const m = typeof v === 'string' ? JSON.parse(v) : v; if (m?.date) crudos.push(m) } catch { /* registro dañado: se ignora */ } }
  } else throw new Error('Formato no reconocido: sube la exportación de un partido o una copia de seguridad de la toma de datos.')
  const MAPA = { fouls: 'faltas', yellow: 'amarillas', red: 'rojas' }
  const out = crudos.map((m) => {
    const gente = [...(m.players || []), ...(m.convocados || [])]
    const num = (id, nombre, n) => { if (n !== null && n !== undefined && n !== '' && Number.isFinite(Number(n))) return Number(n); const p = (id && gente.find((x) => x.id === id)) || (nombre && gente.find((x) => x.name === nombre)); return p && Number.isFinite(Number(p.number)) ? Number(p.number) : null }
    const J = new Map(); const fila = (d) => { const k = d === null ? 'sd' : d; if (!J.has(k)) J.set(k, { dorsal: d, goles: 0, asistencias: 0, faltas: 0, amarillas: 0, rojas: 0 }); return J.get(k) }
    for (const g of m.goalEvents || []) { if (g.type !== 'for') continue; fila(num(g.authorId, g.authorName)).goles++; if (g.assistId || g.assistName) fila(num(g.assistId, g.assistName)).asistencias++ }
    for (const e of m.disciplineEvents || []) { const c = MAPA[e.type]; if (c) fila(num(e.playerId, e.playerName, e.playerNumber))[c]++ }
    const d = new Date(m.date)
    return { fecha: d, rival: String(m.rivalName || 'Rival').slice(0, 60), gf: Math.max(0, Math.min(99, Number(m.teamGoals) || 0)), gc: Math.max(0, Math.min(99, Number(m.rivalScore) || 0)), jug: [...J.values()].sort((a, b) => (a.dorsal === null) - (b.dorsal === null) || a.dorsal - b.dorsal), completo: (m.disciplineEvents || []).length > 0 }
  }).filter((m) => !Number.isNaN(m.fecha.getTime()))
  if (!out.length) throw new Error('El informe no contiene ningún partido con fecha válida.')
  return out.sort((a, b) => b.fecha - a.fecha)
}

export function Partidos({ uid, sel, ir }) {
  const [d, setD] = useState(null)
  const [aviso, setAviso] = useState('')
  const [n, setN] = useState({ rival: '', fecha: '', competicion: '', local: '', gf: '', gc: '' })
  const [abierto, setAbierto] = useState(null)
  const [est, setEst] = useState(null)
  const [comp, setComp] = useState(null)
  const [informe, setInforme] = useState([])
  const [errInf, setErrInf] = useState('')
  const [mapeo, setMapeo] = useState(null)
  const [res, setRes] = useState({})
  const cargar = useCallback(async () => { try { setD(await listarPartidos(uid, sel)); setAviso('') } catch (e) { setD({ partidos: [], equipo: null, rivales: [], dorsales: [], jugadores: [] }); setAviso(mensaje(e)) } }, [uid, sel])
  useEffect(() => { setAbierto(null); cargar() }, [cargar])
  const ejecuta = async (fn) => { try { await fn(); setAviso(''); await cargar() } catch (e) { setAviso(mensaje(e)) } }
  useEffect(() => { if (abierto && d) estadisticasPartido(uid, abierto, d.jugadores).then(setEst).catch((e) => { setEst([]); setAviso(mensaje(e)) }); else setEst(null) }, [abierto, uid]) // eslint-disable-line
  const dorsalDe = useMemo(() => Object.fromEntries((d?.dorsales || []).map((x) => [x.dorsal, x.jugador_id])), [d])
  const nombreDe = useMemo(() => Object.fromEntries((d?.jugadores || []).map((j) => [j.id, `${j.nombre} ${j.apellidos}`])), [d])
  // Los CSV de cada club tienen columnas distintas: si no se reconocen, se pide emparejarlas una vez y se recuerda para ese formato (en este navegador).
  const MAPAS = 'redsala.mapasCsv'
  const mapaGuardado = (firma) => { try { return JSON.parse(localStorage.getItem(MAPAS) || '{}')[firma] || null } catch { return null } }
  const guardarMapa = (firma, mapa) => { try { const o = JSON.parse(localStorage.getItem(MAPAS) || '{}'); o[firma] = mapa; localStorage.setItem(MAPAS, JSON.stringify(o)) } catch { /* sin almacenamiento */ } }
  const aplicar = (texto, mapa) => { setInforme(leerInforme(texto, mapa)); setErrInf(leerInforme.avisos.length ? 'Filas ignoradas: ' + leerInforme.avisos.slice(0, 5).join(' ') : ''); setMapeo(null) }
  const leerArchivo = async (f) => {
    if (!f) return
    try {
      const texto = await f.text()
      if (texto.trim().startsWith('{')) { aplicar(texto, null); return }
      const an = analizarCSV(texto), guardado = mapaGuardado(an.firma)
      if (guardado) { aplicar(texto, guardado); return }
      if (an.faltan.length) { setInforme([]); setErrInf(''); setMapeo({ texto, ...an, mapa: { ...an.auto }, recordar: true }); return }
      aplicar(texto, null)
    } catch (e) { setInforme([]); setMapeo(null); setErrInf(e.message) }
  }
  const importar = (m) => ejecuta(async () => {
    const ya = d.partidos.find((p) => p.fecha === m.fecha.toISOString().slice(0, 10) && (p.rival || '').toLowerCase() === m.rival.toLowerCase())
    let pid = ya?.id
    if (!pid) pid = await crearPartido(uid, { seleccion: sel, rival: m.rival, fecha: m.fecha.toISOString().slice(0, 10), competicion: 'Estadísticas Partido', gf: m.gf, gc: m.gc })
    else if (ya.estado !== 'jugado') await resultadoPartido(uid, pid, m.gf, m.gc)
    for (const j of m.jug) { const jid = dorsalDe[j.dorsal]; if (jid) await guardarEstadisticasJugador(uid, pid, jid, { titular: false, ...j }) }
    setInforme((x) => x.filter((y) => y !== m)); setAbierto(pid)
  })
  return (
    <>
      <h1>Partidos y estadísticas</h1>
      <p className="sub">Resultados del equipo y estadísticas de cada jugador. La lectura de estadísticas de menores queda registrada por la base de datos.</p>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      <div className="tarjeta resumen">{d?.equipo ? <>
        <div className="cifra"><b>{d.equipo.jugados}</b><span>jugados</span></div><div className="cifra"><b>{d.equipo.ganados}</b><span>ganados</span></div><div className="cifra"><b>{d.equipo.empatados}</b><span>empatados</span></div><div className="cifra"><b>{d.equipo.perdidos}</b><span>perdidos</span></div><div className="cifra"><b>{d.equipo.goles_favor}</b><span>goles a favor</span></div><div className="cifra"><b>{d.equipo.goles_contra}</b><span>en contra</span></div></> : <span className="muted">Sin resultados visibles.</span>}</div>
      <div className="rejilla" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(340px,1fr))' }}>
        <form className="tarjeta form" onSubmit={(ev) => { ev.preventDefault(); ejecuta(async () => { await crearPartido(uid, { ...n, seleccion: sel }); setN({ ...n, rival: '', gf: '', gc: '' }) }) }}>
          <h2>Nuevo partido</h2>
          <div className="dos"><label>Rival<input required minLength={2} maxLength={80} list="rivales-p" value={n.rival} onChange={(e) => setN({ ...n, rival: e.target.value })} /><datalist id="rivales-p">{(d?.rivales || []).map((r) => <option key={r.id} value={r.nombre} />)}</datalist></label><label>Fecha<input type="date" required value={n.fecha} onChange={(e) => setN({ ...n, fecha: e.target.value })} /></label></div>
          <div className="dos"><label>Competición<input maxLength={80} value={n.competicion} onChange={(e) => setN({ ...n, competicion: e.target.value })} /></label><label>Local<select value={n.local} onChange={(e) => setN({ ...n, local: e.target.value })}><option value="">Sin indicar</option><option value="si">Local</option><option value="no">Visitante</option></select></label></div>
          <div className="dos"><label>Goles a favor (si ya se jugó)<input type="number" min="0" value={n.gf} onChange={(e) => setN({ ...n, gf: e.target.value })} /></label><label>Goles en contra<input type="number" min="0" value={n.gc} onChange={(e) => setN({ ...n, gc: e.target.value })} /></label></div>
          <button className="p" type="submit">Añadir partido</button>
        </form>
        <div className="tarjeta"><h2>Estadísticas Partido</h2>
          <p className="muted" style={{ marginTop: 0 }}>Sube el informe del partido (archivo .json exportado desde la Toma de Datos). Se lee solo en este navegador. Las estadísticas se vinculan con los jugadores por su <b>dorsal</b> (se asigna en «Plantilla y jugadores»); los dorsales sin asignar se listan y no se guarda nada de ellos.</p>
          <div className="herr"><label className="chip e-evaluado" style={{ cursor: 'pointer', padding: '8px 14px' }}>Subir informe<input type="file" accept=".json,application/json,.csv,text/csv" hidden onChange={(e) => { leerArchivo(e.target.files[0]); e.target.value = '' }} /></label>
            <a className="chip" href="https://impablo13-gif.github.io/npa-stats/" target="_blank" rel="noopener noreferrer">Abrir Toma de Datos ↗</a></div>
          {errInf && <div className="aviso rojo">{errInf}</div>}
          {mapeo && (
            <div className="tarjeta form" style={{ marginTop: 8 }}>
              <h3 style={{ margin: 0 }}>No reconozco todas las columnas: empareja las tuyas</h3>
              <p className="muted" style={{ margin: 0 }}>Solo la primera vez con este formato de archivo. Los datos que no tengas déjalos en «No hay».</p>
              {CAMPOS_CSV.map(([k, t, obl]) => <label key={k}>{t}{obl ? ' *' : ''}<select value={mapeo.mapa[k] ?? ''} onChange={(ev) => { const m = { ...mapeo.mapa }; if (ev.target.value === '') delete m[k]; else m[k] = Number(ev.target.value); setMapeo({ ...mapeo, mapa: m }) }}><option value="">No hay</option>{mapeo.cabeceras.map((h, i) => <option key={i} value={i}>{h || '(columna ' + (i + 1) + ')'}</option>)}</select></label>)}
              <label className="chk"><input type="checkbox" checked={mapeo.recordar} onChange={(ev) => setMapeo({ ...mapeo, recordar: ev.target.checked })} /> Recordar este emparejamiento para este formato (solo en este navegador)</label>
              <div className="herr"><button className="p" disabled={CAMPOS_CSV.some(([k, , obl]) => obl && mapeo.mapa[k] === undefined)} onClick={() => { try { aplicar(mapeo.texto, mapeo.mapa); if (mapeo.recordar) guardarMapa(mapeo.firma, mapeo.mapa) } catch (e) { setErrInf(e.message) } }}>Usar este emparejamiento</button><button onClick={() => setMapeo(null)}>Cancelar</button></div>
            </div>)}
          {informe.map((m, i) => (
            <div key={i} className="tarjeta" style={{ marginTop: 8, padding: '8px 12px' }}>
              <b>{fd(m.fecha.toISOString())} · vs {m.rival} · {m.gf}-{m.gc}</b>
              <div className="muted" style={{ fontSize: 13 }}>{m.jug.filter((j) => j.dorsal !== null && dorsalDe[j.dorsal]).length} jugadores vinculados · {m.jug.filter((j) => j.dorsal === null || !dorsalDe[j.dorsal]).length} sin vincular{m.completo ? '' : ' · este informe solo trae goles y asistencias (faltas y tarjetas vienen en la copia de seguridad)'}</div>
              <ul className="lista" style={{ margin: '4px 0' }}>{m.jug.map((j, k) => <li key={k}>{j.dorsal === null ? 'sin dorsal' : '#' + j.dorsal} → {dorsalDe[j.dorsal] ? nombreDe[dorsalDe[j.dorsal]] : <span className="chip p-alta">sin asignar</span>} <span className="muted">· {j.goles} G · {j.asistencias} A · {j.faltas} faltas · {j.amarillas} am. · {j.rojas} rojas</span></li>)}</ul>
              <button className="p" onClick={() => importar(m)}>Importar partido y estadísticas</button>
            </div>))}
          <p className="muted">No hay minutos jugados en el informe: no se muestran ni se inventan.</p>
        </div>
      </div>
      <div className="marco" style={{ marginTop: 12 }}><table><thead><tr><th>Fecha</th><th>Rival</th><th>Competición</th><th>Resultado</th><th>Estadísticas</th></tr></thead><tbody>
        {(d?.partidos || []).map((p) => <tr key={p.id} className={p.id === abierto ? 'activa' : ''} onClick={() => setAbierto(p.id === abierto ? null : p.id)}>
          <td>{fd(p.fecha)}</td><td><b>{p.rival || '—'}</b></td><td>{p.campeonato || p.competicion || '—'}</td>
          <td>{p.estado === 'jugado' ? <b>{p.goles_favor} – {p.goles_contra}</b> : <span onClick={(e) => e.stopPropagation()} className="herr" style={{ margin: 0 }}><input aria-label="Goles a favor" type="number" min="0" placeholder="GF" style={{ width: 54 }} value={res[p.id]?.gf ?? ''} onChange={(e) => setRes({ ...res, [p.id]: { ...res[p.id], gf: e.target.value } })} /><input aria-label="Goles en contra" type="number" min="0" placeholder="GC" style={{ width: 54 }} value={res[p.id]?.gc ?? ''} onChange={(e) => setRes({ ...res, [p.id]: { ...res[p.id], gc: e.target.value } })} /><button disabled={!res[p.id] || res[p.id].gf === '' || res[p.id].gc === '' || res[p.id].gf === undefined || res[p.id].gc === undefined} onClick={() => ejecuta(() => resultadoPartido(uid, p.id, Number(res[p.id].gf), Number(res[p.id].gc)))}>Resultado</button></span>}</td>
          <td>{p.con_estadisticas ? p.con_estadisticas + ' jugadores' : <span className="muted">—</span>}</td></tr>)}
        {d && !d.partidos.length && <tr style={{ cursor: 'default' }}><td colSpan="5" className="muted">Sin partidos visibles.</td></tr>}</tbody></table></div>
      {abierto && est && <DetallePartido uid={uid} pid={abierto} est={est} d={d} ejecuta={ejecuta} recarga={() => estadisticasPartido(uid, abierto, d.jugadores).then(setEst)} />}
      <div className="herr" style={{ marginTop: 12 }}><button onClick={() => comparativaSeleccion(uid, sel).then(setComp).catch((e) => setAviso(mensaje(e)))}>Ver comparativa de la temporada</button></div>
      {comp && <div className="marco"><table><thead><tr><th>Jugador</th><th>PJ</th><th>Min</th><th>G</th><th>A</th><th>Faltas</th></tr></thead><tbody>{comp.map((c) => <tr key={c.jugador_id} style={{ cursor: 'default' }}><td><b>{c.jugador}</b></td><td>{c.partidos}</td><td>{c.minutos}</td><td>{c.goles}</td><td>{c.asistencias}</td><td>{c.faltas}</td></tr>)}{!comp.length && <tr style={{ cursor: 'default' }}><td colSpan="6" className="muted">Sin estadísticas.</td></tr>}</tbody></table>
        <p className="muted" style={{ padding: '0 12px' }}>La comparativa es informativa y no ordena ni puntúa a los jugadores: compara con el contexto de edad, posición y minutos.</p></div>}
    </>)
}

function DetallePartido({ uid, pid, est, d, ejecuta, recarga }) {
  const [j, setJ] = useState('')
  const [e, setE] = useState({ titular: false, minutos: '', goles: 0, asistencias: 0, faltas: 0, amarillas: 0, rojas: 0, tiros: '', tiros_a_puerta: '', perdidas: '', recuperaciones: '' })
  const libres = d.jugadores.filter((x) => !est.some((y) => y.id === x.id))
  const num = (k) => (ev) => setE({ ...e, [k]: ev.target.value })
  return (
    <>
    <div className="tarjeta" style={{ marginTop: 12 }}><h2>Estadísticas del partido</h2>
      <div className="marco"><table><thead><tr><th>Jugador</th><th>Tit.</th><th>Min</th><th>G</th><th>A</th><th>Faltas</th><th>Amar.</th><th>Rojas</th><th title="Tiros">T</th><th title="Tiros a puerta">T. puerta</th><th title="Pérdidas">Pérd.</th><th title="Recuperaciones">Recup.</th></tr></thead><tbody>
        {est.map((x) => <tr key={x.id} style={{ cursor: 'default' }}><td><b>{x.nombre} {x.apellidos}</b></td><td>{x.titular ? '●' : ''}</td><td>{x.minutos ?? '—'}</td><td>{x.goles}</td><td>{x.asistencias}</td><td>{x.faltas}</td><td>{x.amarillas}</td><td>{x.rojas}</td><td>{x.tiros ?? '—'}</td><td>{x.tiros_a_puerta ?? '—'}</td><td>{x.perdidas ?? '—'}</td><td>{x.recuperaciones ?? '—'}</td></tr>)}
        {!est.length && <tr style={{ cursor: 'default' }}><td colSpan="12" className="muted">Sin estadísticas por jugador.</td></tr>}</tbody></table></div>
      <h3>Añadir o corregir estadísticas de un jugador</h3>
      <div className="herr"><select value={j} onChange={(x) => setJ(x.target.value)} aria-label="Jugador"><option value="">Elegir jugador…</option>{d.jugadores.map((x) => <option key={x.id} value={x.id}>{x.nombre} {x.apellidos}</option>)}</select>
        <label className="chk" style={{ display: 'flex' }}><input type="checkbox" checked={e.titular} onChange={(x) => setE({ ...e, titular: x.target.checked })} /> Titular</label>
        {[['minutos', 'Min', 0, 60], ['goles', 'G'], ['asistencias', 'A'], ['faltas', 'Faltas'], ['amarillas', 'Amar.'], ['rojas', 'Rojas'], ['tiros', 'Tiros'], ['tiros_a_puerta', 'T. puerta'], ['perdidas', 'Pérdidas'], ['recuperaciones', 'Recup.']].map(([k, t, mn, mx]) => <input key={k} type="number" min="0" max={mx} placeholder={t} title={t + (['tiros', 'tiros_a_puerta', 'perdidas', 'recuperaciones'].includes(k) ? ' (vacío = no registrado)' : '')} aria-label={t} style={{ width: 70 }} value={e[k]} onChange={num(k)} />)}
        <button disabled={!j} onClick={() => ejecuta(async () => { await guardarEstadisticasJugador(uid, pid, j, e); await recarga() })}>Guardar</button></div>
      <p className="muted">Hay {libres.length} jugadores sin estadísticas en este partido.</p>
    </div>
    <Quintetos uid={uid} pid={pid} est={est} />
    <EquipoPortero uid={uid} pid={pid} />
    </>)
}

// ------------------------------------------------------------ Rivales y scouting
const SIST = ['2-2', '3-1', '4-0', 'otro'], DEF = ['individual', 'zonal', 'mixta', 'alternativa'], ALT = ['alta', 'media', 'baja']
const BLOQUES = [['salida_presion', 'Salida de presión'], ['ataque_posicional', 'Ataque posicional'], ['transicion_ofensiva', 'Transición ofensiva'], ['transicion_defensiva', 'Transición defensiva'], ['abp_observadas', 'ABP a favor'], ['abp_defensivas', 'ABP en contra'], ['portero_jugador_uso', 'Portero-jugador'], ['ritmo_y_gestion', 'Ritmo y gestión (faltas, tiempos)'], ['fortalezas', 'Fortalezas'], ['debilidades', 'Debilidades'], ['individualidades', 'Individualidades (por función o dorsal)'], ['recomendaciones', 'Recomendaciones para el plan de partido']]
export function Rivales({ uid, sel, ir }) {
  const [lista, setLista] = useState(null)
  const [abierto, setAbierto] = useState(null)
  const [fichas, setFichas] = useState([])
  const [nuevo, setNuevo] = useState('')
  const [f, setF] = useState({ fecha: new Date().toISOString().slice(0, 10), fuente_observacion: 'video', sistema: '3-1', defensa: 'mixta', altura_defensa: 'media', usa_portero_jugador: '' })
  const [aviso, setAviso] = useState('')
  const cargar = useCallback(async () => { try { setLista(await listarRivales(uid)); setAviso('') } catch (e) { setLista([]); setAviso(mensaje(e)) } }, [uid])
  useEffect(() => { cargar() }, [cargar])
  useEffect(() => { if (abierto) fichasRival(uid, abierto, sel).then(setFichas).catch(() => setFichas([])); else setFichas([]) }, [abierto, uid, sel])
  const ejecuta = async (fn) => { try { await fn(); setAviso(''); await cargar(); if (abierto) setFichas(await fichasRival(uid, abierto, sel)) } catch (e) { setAviso(mensaje(e)) } }
  const r = lista?.find((x) => x.id === abierto)
  return (
    <>
      <h1>Rivales y scouting</h1>
      <p className="sub">Información del <b>equipo</b> rival, organizada por momentos del juego. Nunca de sus jugadores: también son menores.</p>
      <div className="aviso rojo"><b>Información del equipo.</b> No se registran nombres. Solo el campo «Individualidades» admite referirse a un jugador, por función (pívot, cierre, ala, portero) o por dorsal; en el resto se rechazan los dorsales (escritos como «#9» o «dorsal 9»; es una comprobación automática limitada: revisa tú que no se cuelen números sueltos).</div>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      <div className="herr"><input aria-label="Nombre del nuevo rival" placeholder="Nuevo rival" value={nuevo} onChange={(e) => setNuevo(e.target.value)} minLength={2} maxLength={80} /><button disabled={nuevo.trim().length < 2} onClick={() => ejecuta(async () => { const id = await crearRival(uid, nuevo.trim()); setNuevo(''); setAbierto(id) })}>Añadir rival</button></div>
      <div className="marco"><table><thead><tr><th>Rival</th><th>Partidos</th><th>Fichas de scouting</th><th>Última</th></tr></thead><tbody>
        {(lista || []).map((x) => <tr key={x.id} className={x.id === abierto ? 'activa' : ''} onClick={() => setAbierto(x.id === abierto ? null : x.id)}><td><b>{x.nombre}</b></td><td>{x.partidos}</td><td>{x.fichas}</td><td>{fd(x.ultima)}</td></tr>)}
        {lista && !lista.length && <tr style={{ cursor: 'default' }}><td colSpan="4" className="muted">Sin rivales.</td></tr>}</tbody></table></div>
      {r && (
        <aside className="ficha" aria-label="Ficha de rival" style={{ width: 'min(680px,100%)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>{r.nombre}</h2><button onClick={() => setAbierto(null)} aria-label="Cerrar">✕</button></div>
          <h3>Nueva ficha de observación</h3>
          <form className="form" onSubmit={(ev) => { ev.preventDefault(); ejecuta(() => crearFichaRival(uid, r.id, sel, f)) }}>
            <div className="dos"><label>Fecha<input type="date" required value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} /></label><label>Fuente<select value={f.fuente_observacion} onChange={(e) => setF({ ...f, fuente_observacion: e.target.value })}><option value="video">Vídeo</option><option value="presencial">Presencial</option><option value="estadisticas">Estadísticas</option><option value="otra">Otra</option></select></label></div>
            <div className="dos"><label>Sistema ofensivo<select value={f.sistema} onChange={(e) => setF({ ...f, sistema: e.target.value })}>{SIST.map((x) => <option key={x}>{x}</option>)}</select></label><label>Defensa<select value={f.defensa} onChange={(e) => setF({ ...f, defensa: e.target.value })}>{DEF.map((x) => <option key={x}>{x}</option>)}</select></label></div>
            <div className="dos"><label>Altura de la defensa<select value={f.altura_defensa} onChange={(e) => setF({ ...f, altura_defensa: e.target.value })}>{ALT.map((x) => <option key={x}>{x}</option>)}</select></label><label>Usa portero-jugador<select value={f.usa_portero_jugador} onChange={(e) => setF({ ...f, usa_portero_jugador: e.target.value })}><option value="">Sin indicar</option><option value="si">Sí</option><option value="no">No</option></select></label></div>
            {BLOQUES.map(([k, t]) => <label key={k}>{t}<textarea maxLength={k.startsWith('abp') ? 600 : k === 'individualidades' ? 800 : 500} value={f[k] ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>)}
            <button className="p" type="submit">Guardar ficha</button>
          </form>
          <h3>Historial contra este rival</h3>
          {fichas.length ? <ol className="lista">{fichas.map((x) => <li key={x.id}><b>{fd(x.fecha)}</b> · {x.fuente_observacion || '—'} · sistema {x.sistema || '—'} · defensa {x.defensa || '—'} ({x.altura_defensa || '—'})<div className="muted" style={{ fontSize: 13 }}>Fortalezas: {x.fortalezas || '—'} · Debilidades: {x.debilidades || '—'}</div>{x.recomendaciones && <div style={{ fontSize: 13 }}>Recomendaciones: {x.recomendaciones}</div>}</li>)}</ol> : <p className="muted">Sin fichas de esta selección.</p>}
          <div className="herr"><button onClick={() => ir('plan')}>Ir al plan de partido</button></div>
        </aside>)}
    </>)
}

// ------------------------------------------------------------ Plan de partido
const BLOQUES_PLAN = [['Antes del partido', ['contexto', 'rival', 'objetivos']], ['Fases del juego', ['ataque', 'defensa', 'transiciones', 'abp', 'situaciones_especiales']], ['Gestión', ['quintetos', 'individualidades', 'tiempos_y_faltas', 'banquillo']], ['Durante y después', ['ajustes', 'plan_b', 'mensajes', 'descanso', 'post']]]
export function PlanPartido({ uid, sel }) {
  const [d, setD] = useState(null)
  const [pid, setPid] = useState('')
  const [sec, setSec] = useState({})
  const [abpSel, setAbpSel] = useState([])
  const [mdjSel, setMdjSel] = useState([])
  const [bloque, setBloque] = useState(0)
  const [hoja, setHoja] = useState(false)
  const [aviso, setAviso] = useState('')
  const cargar = useCallback(async () => { try { setD(await listarPlanes(uid, sel)); setAviso('') } catch (e) { setD({ partidos: [], planes: [], abp: [], mdj: [] }); setAviso(mensaje(e)) } }, [uid, sel])
  useEffect(() => { setPid(''); cargar() }, [cargar])
  const plan = d?.planes.find((p) => p.partido_id === pid)
  useEffect(() => { setSec(plan?.secciones || {}); setAbpSel(plan?.abp_ids || []); setMdjSel(plan?.opciones_mdj || []) }, [pid, plan?.id]) // eslint-disable-line
  const ejecuta = async (fn) => { try { await fn(); setAviso(''); await cargar() } catch (e) { setAviso(mensaje(e)) } }
  const cerrado = plan?.estado === 'cerrado'
  const lleno = PLAN_CLAVES.filter(([k]) => (sec[k] || '').trim()).length
  const nombreClave = Object.fromEntries(PLAN_CLAVES)
  const copiar = () => navigator.clipboard.writeText(PLAN_CLAVES.filter(([k]) => (sec[k] || '').trim()).map(([k, t]) => `${t}\n${sec[k]}`).join('\n\n'))
  return (
    <>
      <h1>Plan de partido</h1>
      <p className="sub">Plan por bloques para un partido concreto. Sin nombres de jugadores: los quintetos se describen por funciones. Las jugadas de ABP elegidas deben estar aprobadas.</p>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      <div className="herr"><select value={pid} onChange={(e) => setPid(e.target.value)} aria-label="Partido"><option value="">Elegir partido…</option>{(d?.partidos || []).map((p) => <option key={p.id} value={p.id}>{fd(p.fecha)} · vs {p.rival || 'rival por confirmar'} ({p.estado})</option>)}</select>
        {pid && <><span className="chip">{plan ? (cerrado ? 'plan cerrado' : 'borrador') : 'sin plan'}</span><span className="chip">{lleno}/{PLAN_CLAVES.length} secciones</span></>}</div>
      {pid && (
        <div className="tarjeta">
          <div className="pestanas">{BLOQUES_PLAN.map(([t], i) => <button key={t} className={bloque === i ? 'on' : ''} onClick={() => setBloque(i)}>{i + 1}. {t}</button>)}</div>
          <div className="form">
            {BLOQUES_PLAN[bloque][1].map((k) => <label key={k}>{nombreClave[k]}<textarea maxLength={1500} disabled={cerrado} value={sec[k] || ''} onChange={(e) => setSec({ ...sec, [k]: e.target.value })} /></label>)}
            {bloque === 1 && <>
              <label>Jugadas de ABP aprobadas<div className="chips">{(d.abp || []).map((a) => <label key={a.id} className="chk" style={{ display: 'flex' }}><input type="checkbox" disabled={cerrado} checked={abpSel.includes(a.id)} onChange={() => setAbpSel(abpSel.includes(a.id) ? abpSel.filter((x) => x !== a.id) : [...abpSel, a.id])} /> {a.nombre}</label>)}{!d.abp.length && <span className="muted">No hay jugadas aprobadas todavía (las aprueba el grupo de trabajo de ABP).</span>}</div></label>
              <label>Opciones del modelo de juego adoptadas por la selección<div className="chips">{(d.mdj || []).map((o) => <label key={o.id} className="chk" style={{ display: 'flex' }}><input type="checkbox" disabled={cerrado} checked={mdjSel.includes(o.id)} onChange={() => setMdjSel(mdjSel.includes(o.id) ? mdjSel.filter((x) => x !== o.id) : [...mdjSel, o.id])} /> {o.titulo}</label>)}{!d.mdj.length && <span className="muted">La selección no ha adoptado opciones del modelo de juego todavía.</span>}</div></label></>}
          </div>
          <div className="herr" style={{ marginTop: 10 }}>
            {!cerrado && <button className="p" onClick={() => ejecuta(() => guardarPlan(uid, sel, pid, plan?.id, sec, abpSel, mdjSel))}>Guardar borrador</button>}
            {plan && !cerrado && <button className="s" onClick={() => window.confirm('Un plan cerrado no se modifica. ¿Cerrar?') && ejecuta(() => cerrarPlan(uid, plan.id))}>Cerrar plan</button>}
            <button onClick={copiar}>Copiar plan</button><button onClick={() => setHoja(true)}>Hoja de una página (banquillo)</button><button onClick={() => window.print()}>Imprimir / PDF</button>
          </div>
          <div className="pestanas" style={{ marginTop: 8 }}>{bloque > 0 && <button onClick={() => setBloque(bloque - 1)}>‹ Anterior</button>}{bloque < 3 && <button onClick={() => setBloque(bloque + 1)}>Siguiente ›</button>}</div>
        </div>)}
      {hoja && pid && <HojaBanquillo uid={uid} sel={sel} selNombre={Object.fromEntries(SELECCIONES)[sel]} partido={d.partidos.find((p) => p.id === pid)} sec={sec} abp={(d.abp || []).filter((a) => abpSel.includes(a.id))} mdj={(d.mdj || []).filter((o) => mdjSel.includes(o.id))} cerrar={() => setHoja(false)} />}
    </>)
}

// ------------------------------------------------------------ Informes
const TIPOS_COL = [['colectivo', 'Colectivo'], ['temporada', 'De temporada']]   // los informes de un partido concreto se crearán desde el módulo de partidos (exigen partido)
export function Informes({ uid, sel, ir }) {
  const [ind, setInd] = useState(null)
  const [col, setCol] = useState([])
  const [ver, setVer] = useState(null)
  const [nuevo, setNuevo] = useState(null)
  const [aviso, setAviso] = useState('')
  const cargar = useCallback(async () => { try { setInd(await informesSeleccion(uid, sel)); setCol(await informesColectivos(uid, sel)); setAviso('') } catch (e) { setInd([]); setAviso(mensaje(e)) } }, [uid, sel])
  useEffect(() => { cargar() }, [cargar])
  const ejecuta = async (fn) => { try { await fn(); setAviso(''); await cargar() } catch (e) { setAviso(mensaje(e)) } }
  return (
    <>
      <h1>Informes</h1>
      <p className="sub">Informes individuales (dentro del expediente de cada jugador) e informes colectivos, de partido y de temporada de la selección activa. Un informe cerrado no se modifica.</p>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      <div className="herr"><button className="p" onClick={() => setNuevo({ tipo: 'colectivo', titulo: '', desde: '', hasta: '', secciones: [{ titulo: 'Resumen', texto: '' }, { titulo: 'Conclusiones', texto: '' }] })}>+ Nuevo informe colectivo</button></div>
      {nuevo && (
        <form className="tarjeta form" onSubmit={(ev) => { ev.preventDefault(); ejecuta(async () => { await crearInformeColectivo(uid, { ...nuevo, seleccion: sel, secciones: nuevo.secciones.filter((s) => s.texto.trim()) }); setNuevo(null) }) }}>
          <h2>Nuevo informe</h2>
          <div className="dos"><label>Tipo<select value={nuevo.tipo} onChange={(e) => setNuevo({ ...nuevo, tipo: e.target.value })}>{TIPOS_COL.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label><label>Título<input required minLength={3} maxLength={120} value={nuevo.titulo} onChange={(e) => setNuevo({ ...nuevo, titulo: e.target.value })} /></label></div>
          <div className="dos"><label>Periodo desde<input type="date" value={nuevo.desde} onChange={(e) => setNuevo({ ...nuevo, desde: e.target.value })} /></label><label>hasta<input type="date" value={nuevo.hasta} onChange={(e) => setNuevo({ ...nuevo, hasta: e.target.value })} /></label></div>
          {nuevo.secciones.map((s, i) => <label key={i}>{s.titulo}<textarea maxLength={1500} value={s.texto} onChange={(e) => setNuevo({ ...nuevo, secciones: nuevo.secciones.map((x, k) => (k === i ? { ...x, texto: e.target.value } : x)) })} /></label>)}
          <div className="herr"><button className="p" type="submit">Guardar borrador</button><button type="button" onClick={() => setNuevo(null)}>Cancelar</button><button type="button" onClick={() => setNuevo({ ...nuevo, secciones: [...nuevo.secciones, { titulo: 'Sección ' + (nuevo.secciones.length + 1), texto: '' }] })}>+ Sección</button></div>
          <p className="muted">Sin nombres de jugadores en los informes colectivos.</p>
        </form>)}
      <h2 style={{ marginTop: 16 }}>Colectivos, de partido y de temporada</h2>
      <div className="marco"><table><thead><tr><th>Informe</th><th>Tipo</th><th>Periodo</th><th>Estado</th><th>Autor</th><th></th></tr></thead><tbody>
        {col.map((i) => <tr key={i.id} style={{ cursor: 'default' }}><td><b>{i.titulo}</b></td><td>{i.tipo}</td><td>{fd(i.desde)} → {fd(i.hasta)}</td><td><span className={'chip ' + (i.estado === 'cerrado' ? 'e-convocado' : 'e-prioritario')}>{i.estado}</span></td><td>{i.autor}</td>
          <td><button onClick={() => ejecuta(async () => setVer(await leerInformeColectivo(uid, i.id)))}>Ver</button> {i.estado === 'borrador' && <button className="s" onClick={() => ejecuta(() => cerrarInformeColectivo(uid, i.id))}>Cerrar</button>}</td></tr>)}
        {!col.length && <tr style={{ cursor: 'default' }}><td colSpan="6" className="muted">Sin informes colectivos visibles.</td></tr>}</tbody></table></div>
      {ver && <div className="tarjeta" style={{ marginTop: 10 }}><div style={{ display: 'flex', justifyContent: 'space-between' }}><h2>{ver.titulo}</h2><button onClick={() => setVer(null)}>✕</button></div>{(ver.secciones || []).map((s, i) => <div key={i}><h3>{s.titulo}</h3><p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{s.texto}</p></div>)}</div>}
      <h2 style={{ marginTop: 16 }}>Informes individuales de la selección</h2>
      <div className="marco"><table><thead><tr><th>Jugador</th><th>Informe</th><th>Tipo</th><th>Versión</th><th>Estado</th><th>Autor</th></tr></thead><tbody>
        {(ind || []).map((i) => <tr key={i.id} style={{ cursor: 'default' }}><td><b>{i.jugador}</b></td><td>{i.titulo}</td><td>{i.tipo}</td><td>v{i.version}</td><td><span className={'chip ' + (i.estado === 'cerrado' ? 'e-convocado' : 'e-prioritario')}>{i.estado}</span></td><td>{i.autor}</td></tr>)}
        {ind && !ind.length && <tr style={{ cursor: 'default' }}><td colSpan="6" className="muted">Sin informes individuales visibles. Se crean en la pestaña «Informes» del expediente de cada jugador (Base nacional).</td></tr>}</tbody></table>
        <p className="muted" style={{ padding: '0 12px' }}>Los borradores solo los ve su autor.</p></div>
      <div className="herr"><button onClick={() => ir('base')}>Ir a la Base nacional</button></div>
    </>)
}
