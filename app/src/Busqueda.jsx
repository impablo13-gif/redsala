// Buscador global y acción rápida «Nueva observación» (pensada también para el móvil). Respetan los permisos de quien consulta (RLS y funciones de la base).
import { plantillaSel } from './Campo.jsx'
import { ETIQUETAS } from './campo.js'
import { useEffect, useRef, useState } from 'react'
import { buscarGlobal, anadirObservacion } from './db.js'

export function BuscadorGlobal({ uid, ir }) {
  const [q, setQ] = useState('')
  const [res, setRes] = useState(null)
  const [abierto, setAbierto] = useState(false)
  const caja = useRef(null)
  useEffect(() => {
    if (q.trim().length < 2) { setRes(null); return }
    const t = setTimeout(() => { buscarGlobal(uid, q.trim()).then(setRes).catch(() => setRes({ jugadores: [], tareas: [], rivales: [] })) }, 250)
    return () => clearTimeout(t)
  }, [q, uid])
  useEffect(() => { const f = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); caja.current?.focus() } }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f) }, [])
  const vacio = res && !res.jugadores.length && !res.tareas.length && !res.rivales.length
  const ir2 = (fn) => { setAbierto(false); setQ(''); setRes(null); fn() }
  return (
    <div className="buscador" role="search" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setAbierto(false) }}>
      <input ref={caja} type="search" aria-label="Buscar jugadores, tareas y rivales (Ctrl+K)" placeholder="Buscar… (Ctrl+K)" value={q} onFocus={() => setAbierto(true)} onChange={(e) => { setQ(e.target.value); setAbierto(true) }} />
      {abierto && q.trim().length >= 2 && (
        <div className="buscador-res" aria-live="polite">
          {!res && <p className="muted">Buscando…</p>}
          {vacio && <p className="muted">Sin resultados para «{q}».</p>}
          {res?.jugadores.length > 0 && <><div className="grp-b">Jugadores</div>{res.jugadores.map((j) => <button key={j.id} onClick={() => ir2(() => { try { sessionStorage.setItem('redsala.filtro', JSON.stringify({ q: j.nombre + ' ' + j.apellidos })) } catch (e) { /* sin filtro */ } ir('base') })}>{j.nombre} {j.apellidos} <span className="muted">· {j.demarcacion_principal || 'sin posición'}{j.club_actual ? ' · ' + j.club_actual : ''}</span></button>)}</>}
          {res?.tareas.length > 0 && <><div className="grp-b">Tareas</div>{res.tareas.map((t) => <button key={t.id} onClick={() => ir2(() => ir('bib'))}>{t.nombre}</button>)}</>}
          {res?.rivales.length > 0 && <><div className="grp-b">Rivales</div>{res.rivales.map((r) => <button key={r.id} onClick={() => ir2(() => ir('riv'))}>{r.nombre}</button>)}</>}
        </div>)}
    </div>)
}

// Registro rápido de una observación: elegir jugador, fecha, contexto y nota. Pensado para hacerlo en el momento, desde el móvil.
export function ObservacionRapida({ uid, sel, cerrar, embebida = false }) {
  const [plantilla, setPlantilla] = useState([])
  useEffect(() => { plantillaSel(uid, sel).then(setPlantilla).catch(() => {}) }, [uid, sel])
  const [q, setQ] = useState('')
  const [lista, setLista] = useState([])
  const [jug, setJug] = useState(null)
  const [f, setF] = useState({ fecha: new Date().toISOString().slice(0, 10), contexto: '', nota: '' })
  const [aviso, setAviso] = useState('')
  const [ok, setOk] = useState('')
  useEffect(() => {
    if (q.trim().length < 2) { setLista([]); return }
    const t = setTimeout(() => { buscarGlobal(uid, q.trim()).then((r) => setLista(r.jugadores)).catch(() => setLista([])) }, 250)
    return () => clearTimeout(t)
  }, [q, uid])
  const guardar = async (ev) => {
    ev.preventDefault(); setAviso(''); setOk('')
    try { await anadirObservacion(uid, jug.id, f.fecha, f.contexto, null, f.nota); setOk('Observación guardada en el expediente de ' + jug.nombre + '.'); setF({ ...f, nota: '' }); setJug(null) }
    catch (e) {
      const m = String(e?.message || e)
      setAviso(/datos de salud/.test(m) ? 'El texto parece contener datos de salud: RedSala no los almacena. Reformúlalo sin ellos.' : /row-level security|permission denied/.test(m) ? 'Tu rol no permite observar a este jugador.' : m)
    }
  }
  const formulario = (
      <form className={embebida ? 'form' : 'tarjeta form'} onClick={(e) => e.stopPropagation()} onSubmit={guardar} role={embebida ? undefined : 'dialog'} aria-label="Nueva observación rápida">
        {!embebida && <div style={{ display: 'flex', justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>Nueva observación</h2><button type="button" onClick={cerrar} aria-label="Cerrar">✕</button></div>}
        {aviso && <div className="aviso" role="alert">{aviso}</div>}
        {ok && <div className="aviso" role="status" style={{ borderLeftColor: 'var(--ok)' }}>{ok}</div>}
        {!jug ? (
          <>
            <label>Jugador<input autoFocus type="search" placeholder="Escribe al menos 2 letras del nombre" value={q} onChange={(e) => setQ(e.target.value)} /></label>
            {lista.map((j) => <button type="button" key={j.id} onClick={() => setJug(j)}>{j.nombre} {j.apellidos} <span className="muted">· {j.demarcacion_principal || '—'}</span></button>)}
            {!lista.length && <div className="fichas" role="group" aria-label="Jugadores de la selección">{plantilla.map((j) => <button type="button" key={j.id} onClick={() => { setJug(j); setOk('') }}>{j.dorsal != null ? j.dorsal + ' · ' : ''}{j.nombre}</button>)}</div>}
          </>
        ) : (
          <>
            <p style={{ margin: 0 }}><b>{jug.nombre} {jug.apellidos}</b> <button type="button" onClick={() => { setJug(null); setOk('') }}>Cambiar</button></p>
            <div className="dos"><label>Fecha<input type="date" required value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} /></label>
              <label>Contexto (partido, torneo, sesión)<input required minLength={3} maxLength={160} value={f.contexto} onChange={(e) => setF({ ...f, contexto: e.target.value })} /></label></div>
            <div className="fichas" role="group" aria-label="Etiqueta">{ETIQUETAS.map((t) => <button type="button" key={t} onClick={() => setF({ ...f, nota: `[${t}] ` + f.nota.replace(/^\[[^\]]*\] /, '') })}>{t}</button>)}</div>
            <label>Nota<textarea rows={4} maxLength={800} value={f.nota} onChange={(e) => setF({ ...f, nota: e.target.value })} /></label>
            <div className="herr"><button className="p" type="submit">Guardar observación</button></div>
          </>)}
      </form>)
  return embebida ? formulario : <div className="modal" onClick={cerrar}>{formulario}</div>
}
