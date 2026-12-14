// Para la pista: modo pista (tarea, cronómetro, anotar con un toque), hoja de sesión imprimible y duplicar.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cargarBase, dorsalesSeleccion, detalleSesion, leerAsistencia, anadirObservacion, duplicarSesion } from './db.js'
import { reloj, ETIQUETAS, hoy } from './campo.js'
import { msg } from './Staff.jsx'

export async function plantillaSel(uid, sel) {
  const [b, d] = await Promise.all([cargarBase(uid), dorsalesSeleccion(uid, sel)])
  const dorsal = new Map(d.map((x) => [x.jugador_id, x.dorsal]))
  return b.jugadores.filter((j) => j.seleccion === sel).map((j) => ({ ...j, dorsal: dorsal.get(j.id) })).sort((x, y) => (x.dorsal ?? 999) - (y.dorsal ?? 999) || x.nombre.localeCompare(y.nombre))
}

function ModoPista({ uid, titulo, tareas, jugadores, cerrar }) {
  const [i, setI] = useState(0)
  const segundos = (n) => (Number(tareas[n]?.duracion_min) || 0) * 60
  const [resto, setResto] = useState(() => segundos(0))
  const [fin, setFin] = useState(null)   // momento en que acaba: contar contra el reloj aguanta la app en segundo plano
  const [jug, setJug] = useState(null), [etiqueta, setEtiqueta] = useState(''), [texto, setTexto] = useState(''), [aviso, setAviso] = useState('')
  const audio = useRef(null)
  const t = tareas[i]

  useEffect(() => {
    if (!fin) return
    const id = setInterval(() => {
      const r = Math.max(0, Math.ceil((fin - Date.now()) / 1000))
      setResto(r)
      if (r) return
      setFin(null)
      navigator.vibrate?.([400, 150, 400, 150, 400])
      const c = audio.current
      if (c) for (const k of [0, 1, 2]) { const o = c.createOscillator(); o.frequency.value = 2200; o.connect(c.destination); o.start(c.currentTime + k * 0.4); o.stop(c.currentTime + k * 0.4 + 0.25) }
    }, 250)
    return () => clearInterval(id)
  }, [fin])

  // La pantalla no se apaga mientras el modo pista está abierto (si el navegador lo permite).
  useEffect(() => {
    let candado, fuera = false
    const pedir = () => { if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').then((c) => (fuera ? c.release() : (candado = c))).catch(() => {}) }
    pedir()
    document.addEventListener('visibilitychange', pedir)
    return () => { fuera = true; document.removeEventListener('visibilitychange', pedir); candado?.release(); audio.current?.close() }
  }, [])

  const ir = (n) => { setI(n); setFin(null); setResto(segundos(n)) }
  const empezar = () => {
    audio.current ||= window.AudioContext ? new AudioContext() : null   // el sonido solo puede nacer de un toque
    audio.current?.resume()
    setFin(Date.now() + (resto || segundos(i)) * 1000)
  }
  const anotar = async (e) => {
    e.preventDefault()
    try {
      await anadirObservacion(uid, jug.id, hoy(), ('Entreno: ' + titulo).slice(0, 160), null, (etiqueta ? `[${etiqueta}] ` : '') + texto.trim())
      setAviso(`Anotado: ${jug.nombre}.`); setJug(null); setTexto(''); setEtiqueta('')
    } catch (err) { setAviso(msg(err)) }
  }

  return createPortal(
    <div className="modo-pista" role="dialog" aria-modal="true" aria-label="Modo pista">
      <div className="pista-barra"><b>{i + 1} / {tareas.length} · {t.nombre}</b><button type="button" onClick={cerrar}>Salir</button></div>
      <div className={'crono' + (resto === 0 ? ' acabado' : '')} role="timer">{reloj(resto)}</div>
      <div className="pista-botones">
        <button type="button" disabled={!i} onClick={() => ir(i - 1)}>‹ Anterior</button>
        <button type="button" className="p" onClick={() => (fin ? setFin(null) : empezar())}>{fin ? 'Pausa' : 'Empezar'}</button>
        <button type="button" disabled={i === tareas.length - 1} onClick={() => ir(i + 1)}>Siguiente ›</button>
      </div>
      <p>{t.objetivo}</p>
      {t.desarrollo && <p className="muted">{t.desarrollo}</p>}
      {t.consignas && <p><b>Consignas:</b> {t.consignas}</p>}
      {aviso && <div className="aviso" role="status">{aviso}</div>}
      <div className="fichas" role="group" aria-label="Anotar sobre un jugador">{jugadores.map((j) => <button type="button" key={j.id} className={jug?.id === j.id ? 'on' : ''} aria-pressed={jug?.id === j.id} onClick={() => { setJug(jug?.id === j.id ? null : j); setAviso('') }}>{j.dorsal != null ? j.dorsal + ' · ' : ''}{j.nombre}</button>)}</div>
      {jug && <form className="form" onSubmit={anotar}>
        <div className="fichas" role="group" aria-label="Etiqueta">{ETIQUETAS.map((n) => <button type="button" key={n} className={etiqueta === n ? 'on' : ''} aria-pressed={etiqueta === n} onClick={() => setEtiqueta(etiqueta === n ? '' : n)}>{n}</button>)}</div>
        <label>Qué has visto en {jug.nombre}<textarea required maxLength={780} value={texto} onChange={(e) => setTexto(e.target.value)} /></label>
        <button className="p" type="submit">Guardar observación</button>
      </form>}
    </div>, document.body)
}

const raya = '______________________'
const Lineas = ({ n }) => Array.from({ length: n }, (_, i) => <p key={i} className="raya" />)

function HojaSesion({ sesion, det, jugadores, asistencia, selNombre, cerrar }) {
  const marca = new Map(asistencia.map((a) => [a.jugador_id, a]))
  return createPortal(
    <div className="hoja-1pg hoja-sesion" role="dialog" aria-label="Hoja de sesión">
      <div className="no-imprimir hoja-barra"><button className="p" onClick={() => window.print()}>Imprimir / PDF</button><button onClick={cerrar}>Cerrar</button><span className="muted">En el diálogo elige «Guardar como PDF».</span></div>
      <header className="hoja-cab"><b>{selNombre} · Sesión: {sesion.objetivo_principal}</b><span>{sesion.fecha || String(sesion.inicio || '').slice(0, 10) || raya} · {sesion.duracion_min || '—'} min</span></header>
      <p className="hoja-linea">Lugar: {raya} · Citación: ______ · Vestuario: ______</p>
      <p className="hoja-linea">112 · DEA en: {raya} · Responsable del pabellón: {raya}</p>
      <table><thead><tr><th>Dorsal</th><th>Jugador</th><th>Vino</th><th>Tarde</th><th>Faltó</th><th>Motivo</th></tr></thead>
        <tbody>{jugadores.map((j) => { const a = marca.get(j.id); return <tr key={j.id}><td>{j.dorsal ?? ''}</td><td>{j.apellidos}, {j.nombre}</td>{['presente', 'tarde', 'ausente'].map((k) => <td key={k}>{a?.estado === k ? '☒' : '☐'}</td>)}<td>{a?.motivo || ''}</td></tr> })}</tbody></table>
      <h3>Tareas</h3>
      {det.tareas.length ? det.tareas.map((t, i) => <section key={t.orden} className="hoja-bloque"><h4>{i + 1}. {t.nombre} · {t.duracion_min || '—'} min</h4><p>{t.objetivo}</p>{t.desarrollo && <p>{t.desarrollo}</p>}{t.consignas && <p><b>Consignas:</b> {t.consignas}</p>}{t.video_url && <p>Vídeo: {t.video_url}</p>}<Lineas n={2} /></section>) : <Lineas n={8} />}
      {det.conceptos.length > 0 && <p><b>Conceptos:</b> {det.conceptos.map((c) => c.nombre).join(' · ')}</p>}
      <h3>Reporte post-entreno</h3>
      {[['hecho', 'Qué se hizo'], ['logrado', 'Qué se logró'], ['retomar', 'Qué retomar']].map(([k, n]) => <div key={k}><p><b>{n}</b></p>{sesion.registro_posterior?.[k] ? <p>{sesion.registro_posterior[k]}</p> : <Lineas n={2} />}</div>)}
      <footer className="hoja-pie">Contiene datos de menores: no difundir y destruir cuando deje de hacer falta.</footer>
    </div>, document.body)
}

export function AccionesSesion({ uid, sel, selNombre, sesion, alDuplicar }) {
  const [pista, setPista] = useState(null), [hoja, setHoja] = useState(null), [aviso, setAviso] = useState('')
  const preparar = async (con) => {
    setAviso('')
    try {
      const [det, jugadores] = await Promise.all([detalleSesion(uid, sesion.id), plantillaSel(uid, sel)])
      // la asistencia (con motivo) se lee solo al pedirlo, porque cada lectura queda registrada
      const asistencia = await leerAsistencia(uid, sesion.id).catch(() => [])
      if (con === 'hoja') return setHoja({ det, jugadores, asistencia })
      if (!det.tareas.length) return setAviso('Añade tareas a la sesión para usar el modo pista.')
      const faltan = new Set(asistencia.filter((a) => a.estado === 'ausente').map((a) => a.jugador_id))
      setPista({ tareas: det.tareas, jugadores: jugadores.filter((j) => !faltan.has(j.id)) })
    } catch (e) { setAviso(msg(e)) }
  }
  return (
    <>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      <div className="herr">
        <button className="p" onClick={() => preparar('pista')}>▶ Modo pista</button>
        <button onClick={() => preparar('hoja')}>Hoja de sesión (PDF)</button>
        {alDuplicar && <button onClick={() => duplicarSesion(uid, sesion.id).then(alDuplicar).catch((e) => setAviso(msg(e)))}>Duplicar sesión</button>}
      </div>
      {pista && <ModoPista uid={uid} titulo={sesion.objetivo_principal} {...pista} cerrar={() => setPista(null)} />}
      {hoja && <HojaSesion sesion={sesion} selNombre={selNombre} {...hoja} cerrar={() => setHoja(null)} />}
    </>)
}
