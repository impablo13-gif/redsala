import { CamposJugador } from './Campos.jsx'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  USUARIOS, SELECCIONES, ESTADOS, ANIO_COMPETICION, cargarBase, detalle, guardarScouting, anadirObservacion, registrarEstado, alternarSigo,
  listarFiltros, guardarFiltro, borrarFiltro, reiniciarBD, copiaBD, historialConvocatorias, estadisticasJugador,
} from './db.js'
import Informes from './Informes.jsx'
import Evolucion from './Evolucion.jsx'
import { Feedback, TrabajoPortero } from './Staff.jsx'
import { NotasPrivadas } from './Defensa.jsx'
import { resumenCampo, resumenPortero, fmt, MIN_MUESTRA, MIN_TIROS } from './estadistica.js'
import { descargar } from './util.js'
import { xlsxBlob } from './exportar.js'

const ETIQ = Object.fromEntries(ESTADOS), SEL = Object.fromEntries(SELECCIONES)
const FILTRO0 = {
  q: '', seleccion: '', pos: '', pierna: '', perfil: '', nivel: '', club: '', competicion: '', ccaa: '', provincia: '', estado: '', prioridad: '',
  edadMin: '', edadMax: '', interesMin: '', obsMin: '', solo: false, sinObs: false, sinScouting: false, revisionVencida: false, fueraEdad: false,
}
const COLS = [['nombre', 'Jugador'], ['edad', 'Edad'], ['seleccion', 'Categoría'], ['pos', 'Posición'], ['pierna', 'Pierna'], ['club', 'Club'], ['ccaa', 'Comunidad'], ['provincia', 'Provincia'],
  ['estado', 'Seguimiento'], ['prioridad', 'Prioridad'], ['interes', 'Interés'], ['obs', 'Obs.'], ['proxima', 'Próx. obs.']]
const HOY = new Date()
const edadDe = (nac) => { const d = new Date(nac); let e = HOY.getFullYear() - d.getFullYear(); if (HOY < new Date(HOY.getFullYear(), d.getMonth(), d.getDate())) e--; return e }
const anioMin = (j, lim) => (j.seleccion && lim[j.seleccion] ? lim[j.seleccion].anio : null)
const fuera = (j, lim) => { const a = anioMin(j, lim); return a !== null && Number(j.nacimiento.slice(0, 4)) < a }
// Categoría lógica = la que marca la edad (la de menor edad que admite su año de nacimiento). Si está en una superior, «juega por encima»: es un hecho, no un error.
const encima = (j, lim) => {
  const y = Number(j.nacimiento.slice(0, 4)); let logica = null
  for (const [id] of SELECCIONES) { const a = lim[id]?.anio; if (a != null && y >= a) { logica = id; break } }
  const o = SELECCIONES.findIndex(([id]) => id === logica), s = SELECCIONES.findIndex(([id]) => id === j.seleccion)
  return logica && o >= 0 && s >= 0 && o < s ? logica : null
}
const valor = {
  nombre: (j) => `${j.apellidos} ${j.nombre}`, edad: (j) => edadDe(j.nacimiento), seleccion: (j) => j.seleccion || '', pos: (j) => j.demarcacion_principal || '', pierna: (j) => j.pierna || '',
  club: (j) => j.club_actual || '', ccaa: (j) => j.comunidad_autonoma || '', provincia: (j) => j.provincia || '',
  estado: (j) => (j.estado ? ESTADOS.findIndex((e) => e[0] === j.estado) : 99), prioridad: (j) => ({ alta: 0, media: 1, baja: 2 }[j.scouting?.prioridad] ?? 9),
  interes: (j) => -(j.scouting?.interes || 0), obs: (j) => -j.nObs, proxima: (j) => j.scouting?.proxima_observacion || '9999',
}
const celda = (v) => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"' }
const fmtFecha = (s) => (s ? String(s).slice(0, 10) : '—')

function mensaje(e) {
  const m = String(e?.message || e)
  if (/row-level security|permission denied/.test(m)) return 'Tu rol no permite esta acción sobre este jugador. Lo decide la base de datos, no la pantalla.'
  if (/datos de salud/.test(m)) return 'El texto parece contener datos de salud: RedSala no los almacena. Reformúlalo sin ellos.'
  if (/pertenencia vigente/.test(m)) return 'El jugador no tiene pertenencia vigente en esa selección.'
  if (/duplicate|unique/.test(m)) return 'Ya existe un registro con ese nombre.'
  if (/check/i.test(m)) return 'Algún valor no es válido (revisa longitudes, prioridad e interés 1-5).'
  return m
}

export default function Base({ uid, usuario }) {
  const [datos, setDatos] = useState(null)
  const [f, setF] = useState(() => { try { const v = sessionStorage.getItem('redsala.filtro'); if (v) { sessionStorage.removeItem('redsala.filtro'); return { ...FILTRO0, ...JSON.parse(v) } } } catch (e) { /* sin filtro previo */ } return FILTRO0 })
  const [avz, setAvz] = useState(() => Object.entries(f).some(([k, v]) => k !== 'q' && v !== FILTRO0[k]))
  const [modo, setModo] = useState('tabla')
  const [orden, setOrden] = useState({ k: 'nombre', dir: 1 })
  const [cols, setCols] = useState(() => new Set(['nombre', 'edad', 'seleccion', 'pos', 'club', 'ccaa', 'estado', 'prioridad', 'obs']))
  const [marcados, setMarcados] = useState(new Set())
  const [abierto, setAbierto] = useState(null)
  const [comparar, setComparar] = useState(false)
  const [filtros, setFiltros] = useState([])
  const [nombreFiltro, setNombreFiltro] = useState('')
  const [aviso, setAviso] = useState('')

  const cargar = useCallback(async () => {
    try { setDatos(await cargarBase(uid)); setFiltros(await listarFiltros(uid)); setAviso('') } catch (e) { setDatos({ jugadores: [], limites: {} }); setAviso(mensaje(e)) }
  }, [uid])
  useEffect(() => { setDatos(null); setAbierto(null); setMarcados(new Set()); cargar() }, [cargar])

  const js = datos?.jugadores || [], lim = datos?.limites || {}
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const uniq = (fn) => [...new Set(js.map(fn).filter(Boolean))].sort()
  const lista = useMemo(() => {
    const q = f.q.trim().toLowerCase()
    return js.filter((j) => {
      const e = edadDe(j.nacimiento), c = j.scouting
      return (!q || [j.nombre, j.apellidos, j.segundo_apellido, j.club_actual, j.municipio, j.id_federativo].some((x) => x && x.toLowerCase().includes(q))) &&
        (!f.seleccion || j.seleccion === f.seleccion) && (!f.pos || j.demarcacion_principal === f.pos) && (!f.pierna || j.pierna === f.pierna) && (!f.perfil || j.perfil_juego === f.perfil) &&
        (!f.nivel || j.nivel_competitivo === f.nivel) && (!f.club || (j.club_actual || '').toLowerCase().includes(f.club.toLowerCase())) &&
        (!f.competicion || (j.competicion_habitual || '').toLowerCase().includes(f.competicion.toLowerCase())) && (!f.ccaa || j.comunidad_autonoma === f.ccaa) && (!f.provincia || j.provincia === f.provincia) &&
        (!f.estado || j.estado === f.estado) && (!f.prioridad || c?.prioridad === f.prioridad) && (f.edadMin === '' || e >= Number(f.edadMin)) && (f.edadMax === '' || e <= Number(f.edadMax)) &&
        (f.interesMin === '' || (c?.interes || 0) >= Number(f.interesMin)) && (f.obsMin === '' || j.nObs >= Number(f.obsMin)) && (!f.solo || j.sigo) && (!f.sinObs || j.nObs === 0) && (!f.sinScouting || !c) &&
        (!f.revisionVencida || (c?.proxima_observacion && new Date(c.proxima_observacion) < HOY)) && (!f.fueraEdad || fuera(j, lim))
    }).sort((a, b) => { const x = valor[orden.k](a), y = valor[orden.k](b); return (x < y ? -1 : x > y ? 1 : 0) * orden.dir })
  }, [js, f, orden, lim])
  const ficha = js.find((j) => j.id === abierto)
  const activos = Object.entries(f).filter(([k, v]) => v !== FILTRO0[k]).length

  const alterna = (id) => setMarcados((m) => { const n = new Set(m); n.has(id) ? n.delete(id) : n.add(id); return n })
  const exportar = async (formato = 'csv') => {
    const base = marcados.size ? lista.filter((j) => marcados.has(j.id)) : lista
    if (!base.length) return
    if (!window.confirm(`Vas a exportar ${base.length} jugadores con datos identificativos. Aquí son inventados; con datos reales de menores exige base jurídica y custodia. ¿Exportar?`)) return
    const c = [['Nombre', (j) => j.nombre], ['Apellidos', (j) => `${j.apellidos} ${j.segundo_apellido || ''}`.trim()], ['Nacimiento', (j) => j.nacimiento], ['Edad', (j) => edadDe(j.nacimiento)], ['Categoría', (j) => SEL[j.seleccion]],
      ['Posición', (j) => j.demarcacion_principal], ['Club', (j) => j.club_actual], ['Comunidad', (j) => j.comunidad_autonoma], ['Provincia', (j) => j.provincia], ['Seguimiento', (j) => ETIQ[j.estado]],
      ['Prioridad', (j) => j.scouting?.prioridad], ['Interés', (j) => j.scouting?.interes], ['Observaciones', (j) => j.nObs]]
    const dia = new Date().toISOString().slice(0, 10)
    if (formato === 'xlsx') { descargar(await xlsxBlob([{ nombre: 'Jugadores', filas: [c.map((x) => x[0]), ...base.map((j) => c.map((x) => x[1](j)))] }]), `jugadores_${dia}.xlsx`); return }
    descargar(new Blob(['﻿' + [c.map((x) => celda(x[0])).join(';'), ...base.map((j) => c.map((x) => celda(x[1](j))).join(';'))].join('\r\n')], { type: 'text/csv;charset=utf-8' }), `jugadores_${dia}.csv`)
  }
  const guardarActual = async () => {
    try { await guardarFiltro(uid, nombreFiltro.trim(), f); setNombreFiltro(''); setFiltros(await listarFiltros(uid)); setAviso('') } catch (e) { setAviso(mensaje(e)) }
  }
  const aplicar = (id) => { const x = filtros.find((y) => y.id === id); if (x) setF({ ...FILTRO0, ...x.definicion }) }
  const quitar = async (id) => { try { await borrarFiltro(uid, id); setFiltros(await listarFiltros(uid)) } catch (e) { setAviso(mensaje(e)) } }
  const seguir = async (j) => { try { await alternarSigo(uid, j.id, j.sigo); await cargar() } catch (e) { setAviso(mensaje(e)) } }
  const ordenar = (k) => setOrden((o) => (o.k === k ? { k, dir: -o.dir } : { k, dir: 1 }))
  const copia = async () => { try { descargar(await copiaBD(), `redsala-base-datos_${new Date().toISOString().slice(0, 10)}.tar.gz`) } catch (e) { setAviso('No se pudo crear la copia: ' + mensaje(e)) } }
  const reiniciar = async () => { if (window.confirm('Se borra la base de pruebas de este navegador y se recrea con los datos sintéticos. ¿Continuar?')) { await reiniciarBD(); window.location.reload() } }

  const porEstado = ESTADOS.map(([id, n]) => [id, n, js.filter((j) => j.estado === id).length])
  const celdaDe = {
    nombre: (j) => <b>{j.nombre} {j.apellidos}</b>, edad: (j) => <>{edadDe(j.nacimiento)}{fuera(j, lim) && <span className="chip fuera" title="Nació antes del límite de edad de su categoría"> edad</span>}{encima(j, lim) && <span className="chip p-media" title={`Por edad es de ${SEL[encima(j, lim)]}: juega por encima`}> ↑ {SEL[encima(j, lim)]}</span>}</>,
    seleccion: (j) => SEL[j.seleccion] || '—', pos: (j) => j.demarcacion_principal || '—', pierna: (j) => j.pierna || '—', club: (j) => j.club_actual || '—', ccaa: (j) => j.comunidad_autonoma || '—', provincia: (j) => j.provincia || '—',
    estado: (j) => (j.estado ? <span className={'chip e-' + j.estado}>{ETIQ[j.estado]}</span> : <span className="muted">Sin estado</span>),
    prioridad: (j) => (j.scouting?.prioridad ? <span className={'chip p-' + j.scouting.prioridad}>{j.scouting.prioridad}</span> : <span className="muted">—</span>),
    interes: (j) => j.scouting?.interes ?? '—', obs: (j) => j.nObs, proxima: (j) => fmtFecha(j.scouting?.proxima_observacion),
  }
  const agrupar = (clave) => { const m = new Map(); lista.forEach((j) => { const k = clave(j) || '—'; m.set(k, [...(m.get(k) || []), j]) }); return [...m.entries()].sort((a, b) => b[1].length - a[1].length) }
  const tarjeta = (j) => (
    <div key={j.id} className={'tarjeta jug' + (j.id === abierto ? ' activa' : '')} onClick={() => setAbierto(j.id)}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><b>{j.nombre} {j.apellidos}</b><input type="checkbox" checked={marcados.has(j.id)} onClick={(e) => e.stopPropagation()} onChange={() => alterna(j.id)} aria-label={'Seleccionar ' + j.nombre} /></div>
      <span className="muted">{SEL[j.seleccion]} · {j.demarcacion_principal} · {edadDe(j.nacimiento)} años</span>
      <span className="muted">{j.club_actual} · {j.municipio}, {j.comunidad_autonoma}</span>
      <div className="chips">{celdaDe.estado(j)}{celdaDe.prioridad(j)}<span className="chip">{j.nObs} obs.</span></div>
    </div>)

  return (
    <>
      <h1>Base nacional de jugadores</h1>
      <p className="sub">Un expediente único por jugador, aunque cambie de categoría, club o selección. {usuario.rol}: {js.length} jugadores visibles.</p>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      <div className="tarjeta resumen">
        <div className="cifra"><b>{js.length}</b><span>jugadores visibles</span></div>
        <div className="cifra"><b>{lista.length}</b><span>con los filtros</span></div>
        <div className="cifra"><b>{js.filter((j) => !j.scouting).length}</b><span>sin ficha de scouting</span></div>
        <div className="cifra"><b>{js.filter((j) => j.sigo).length}</b><span>en mi seguimiento</span></div>
        <div className="chips" aria-label="Por estado">{porEstado.map(([id, n, c]) => <button key={id} className={'chip e-' + id + (f.estado === id ? ' sel' : '')} onClick={() => setF({ ...f, estado: f.estado === id ? '' : id })}>{n} · {c}</button>)}</div>
      </div>

      <div className="herr">
        <input type="search" placeholder="Búsqueda rápida: nombre, club, municipio o identificador" value={f.q} onChange={set('q')} aria-label="Búsqueda rápida" />
        <select value={f.seleccion} onChange={set('seleccion')} aria-label="Categoría"><option value="">Todas las categorías</option>{SELECCIONES.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>
        <button className={avz ? 'on' : ''} onClick={() => setAvz(!avz)}>Filtros avanzados{activos ? ` (${activos})` : ''}</button>
        <button onClick={() => setF(FILTRO0)}>Limpiar</button>
      </div>

      {avz && (
        <div className="tarjeta">
          <div className="avanzados">
            <label>Edad (mín – máx)<span className="par"><input type="number" min="5" max="40" value={f.edadMin} onChange={set('edadMin')} /><input type="number" min="5" max="40" value={f.edadMax} onChange={set('edadMax')} /></span></label>
            <label>Posición<select value={f.pos} onChange={set('pos')}><option value="">Todas</option>{uniq((j) => j.demarcacion_principal).map((x) => <option key={x}>{x}</option>)}</select></label>
            <label>Pierna dominante<select value={f.pierna} onChange={set('pierna')}><option value="">Todas</option>{uniq((j) => j.pierna).map((x) => <option key={x}>{x}</option>)}</select></label>
            <label>Perfil de jugador<select value={f.perfil} onChange={set('perfil')}><option value="">Todos</option>{uniq((j) => j.perfil_juego).map((x) => <option key={x}>{x}</option>)}</select></label>
            <label>Nivel competitivo<select value={f.nivel} onChange={set('nivel')}><option value="">Todos</option>{uniq((j) => j.nivel_competitivo).map((x) => <option key={x}>{x}</option>)}</select></label>
            <label>Club (contiene)<input value={f.club} onChange={set('club')} /></label>
            <label>Competición (contiene)<input value={f.competicion} onChange={set('competicion')} /></label>
            <label>Comunidad autónoma<select value={f.ccaa} onChange={set('ccaa')}><option value="">Todas</option>{uniq((j) => j.comunidad_autonoma).map((x) => <option key={x}>{x}</option>)}</select></label>
            <label>Provincia<select value={f.provincia} onChange={set('provincia')}><option value="">Todas</option>{uniq((j) => j.provincia).map((x) => <option key={x}>{x}</option>)}</select></label>
            <label>Estado de seguimiento<select value={f.estado} onChange={set('estado')}><option value="">Todos</option>{ESTADOS.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
            <label>Prioridad<select value={f.prioridad} onChange={set('prioridad')}><option value="">Todas</option><option>alta</option><option>media</option><option>baja</option></select></label>
            <label>Interés mínimo (1-5)<input type="number" min="1" max="5" value={f.interesMin} onChange={set('interesMin')} /></label>
            <label>Observaciones (mín.)<input type="number" min="0" value={f.obsMin} onChange={set('obsMin')} /></label>
            <label className="chk"><input type="checkbox" checked={f.solo} onChange={set('solo')} /> Solo los que sigo</label>
            <label className="chk"><input type="checkbox" checked={f.sinScouting} onChange={set('sinScouting')} /> Sin ficha de scouting</label>
            <label className="chk"><input type="checkbox" checked={f.sinObs} onChange={set('sinObs')} /> Sin ninguna observación</label>
            <label className="chk"><input type="checkbox" checked={f.revisionVencida} onChange={set('revisionVencida')} /> Revisión vencida</label>
            <label className="chk"><input type="checkbox" checked={f.fueraEdad} onChange={set('fueraEdad')} /> Fuera de edad</label>
          </div>
          <div className="herr" style={{ marginTop: 12 }}>
            <input placeholder="Nombre para guardar este filtro" value={nombreFiltro} onChange={(e) => setNombreFiltro(e.target.value)} />
            <button onClick={guardarActual} disabled={nombreFiltro.trim().length < 2 || !activos}>Guardar filtro</button>
            {filtros.length > 0 && <><select onChange={(e) => e.target.value && aplicar(e.target.value)} defaultValue="" aria-label="Filtros guardados"><option value="">Filtros guardados…</option>{filtros.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select>
              {filtros.map((x) => <button key={x.id} className="chip" title="Borrar este filtro" onClick={() => quitar(x.id)}>{x.nombre} ✕</button>)}</>}
          </div>
        </div>
      )}

      <div className="herr">
        {[['tabla', 'Tabla'], ['compacta', 'Compacta'], ['tarjetas', 'Tarjetas'], ['posicion', 'Por posición'], ['categoria', 'Por categoría'], ['territorial', 'Territorial']].map(([k, t]) => <button key={k} className={modo === k ? 'on' : ''} onClick={() => setModo(k)}>{t}</button>)}
        <span style={{ flex: 1 }} />
        <button onClick={() => setComparar(true)} disabled={marcados.size < 2 || marcados.size > 4}>Comparar ({marcados.size})</button>
        <button onClick={() => exportar('csv')} disabled={!lista.length}>Exportar CSV ({marcados.size || lista.length})</button>
        <button onClick={() => exportar('xlsx')} disabled={!lista.length}>Exportar Excel ({marcados.size || lista.length})</button>
        {usuario.rol === 'Administración' && <button onClick={copia}>Copia de seguridad</button>}
        <button className="peligro" onClick={reiniciar}>Reiniciar datos de prueba</button>
      </div>
      {(modo === 'tabla' || modo === 'compacta') && (
        <details style={{ margin: '0 0 8px' }}><summary className="muted">Columnas visibles</summary>
          <div className="chips" style={{ marginTop: 6 }}>{COLS.map(([k, t]) => <label key={k} className="chk" style={{ display: 'flex' }}><input type="checkbox" checked={cols.has(k)} disabled={k === 'nombre'} onChange={() => setCols((c) => { const n = new Set(c); n.has(k) ? n.delete(k) : n.add(k); return n })} /> {t}</label>)}</div></details>)}

      {!datos ? <p className="muted">Cargando la base de datos local…</p> : modo === 'tarjetas' ? <div className="rejilla">{lista.map(tarjeta)}</div>
        : ['posicion', 'categoria', 'territorial'].includes(modo) ? (
          <div>{agrupar(modo === 'posicion' ? (j) => j.demarcacion_principal : modo === 'categoria' ? (j) => SEL[j.seleccion] : (j) => j.comunidad_autonoma).map(([g, arr]) => (
            <div key={g}><div className="grupo">{g} <span className="chip">{arr.length}</span>{modo === 'territorial' && <span className="barraT" style={{ width: Math.max(6, arr.length * 10) }} />}</div><div className="rejilla">{arr.map(tarjeta)}</div></div>))}
            {modo === 'territorial' && <p className="muted">Cantidad de jugadores observados por comunidad: <b>no mide la calidad del talento de una región</b>.</p>}</div>
        ) : (
          <div className={'marco' + (modo === 'compacta' ? ' compacta' : '')}><table>
            <thead><tr><th></th>{COLS.filter(([k]) => cols.has(k)).map(([k, t]) => <th key={k} aria-sort={orden.k === k ? (orden.dir === 1 ? 'ascending' : 'descending') : 'none'}><button onClick={() => ordenar(k)}>{t}{orden.k === k ? (orden.dir === 1 ? ' ▲' : ' ▼') : ''}</button></th>)}<th></th></tr></thead>
            <tbody>{lista.map((j) => (
              <tr key={j.id} className={j.id === abierto ? 'activa' : ''} onClick={() => setAbierto(j.id)}>
                <td><input type="checkbox" checked={marcados.has(j.id)} onClick={(e) => e.stopPropagation()} onChange={() => alterna(j.id)} aria-label={'Seleccionar ' + j.nombre} /></td>
                {COLS.filter(([k]) => cols.has(k)).map(([k]) => <td key={k}>{celdaDe[k](j)}</td>)}
                <td><button className={j.sigo ? 'on' : ''} aria-pressed={j.sigo} onClick={(e) => { e.stopPropagation(); seguir(j) }}>{j.sigo ? '★' : '☆'}</button></td>
              </tr>))}
              {!lista.length && <tr><td colSpan={cols.size + 2} className="muted">{js.length ? 'Ningún jugador cumple los filtros.' : 'Este usuario no puede ver ningún jugador.'}</td></tr>}</tbody></table></div>)}

      {ficha && <Expediente key={ficha.id} uid={uid} j={ficha} lim={lim} cerrar={() => setAbierto(null)} refrescar={cargar} />}
      {comparar && <Comparar uid={uid} jugadores={js.filter((j) => marcados.has(j.id))} lim={lim} cerrar={() => setComparar(false)} />}
    </>
  )
}

function Comparar({ uid, jugadores, lim, cerrar }) {
  const [est, setEst] = useState(null)
  useEffect(() => {
    let vivo = true
    Promise.all(jugadores.map((j) => estadisticasJugador(uid, j.id, !!j.porta).then((e) => [j.id, e]).catch(() => [j.id, { campo: [], portero: [] }])))
      .then((x) => { if (vivo) setEst(Object.fromEntries(x)) })
    return () => { vivo = false }
  }, [uid, jugadores])
  const rc = (j) => resumenCampo(est?.[j.id]?.campo || []), rp = (j) => resumenPortero(est?.[j.id]?.portero || [])
  const filas = [
    ['Edad', (j) => edadDe(j.nacimiento)], ['Categoría', (j) => SEL[j.seleccion] || '—'], ['Posición', (j) => j.demarcacion_principal || '—'], ['Posiciones alternativas', (j) => (j.posiciones_alternativas || []).join(', ') || '—'],
    ['Perfil', (j) => j.perfil_juego || '—'], ['Pierna', (j) => j.pierna || '—'], ['Nivel competitivo', (j) => j.nivel_competitivo || '—'], ['Club', (j) => j.club_actual || '—'], ['Territorio', (j) => `${j.provincia || ''}, ${j.comunidad_autonoma || ''}`],
    ['Seguimiento', (j) => ETIQ[j.estado] || '—'], ['Prioridad', (j) => j.scouting?.prioridad || '—'], ['Interés (1-5)', (j) => j.scouting?.interes ?? '—'], ['Observaciones', (j) => j.nObs],
    ['Fortalezas', (j) => j.scouting?.fortalezas || '—'], ['Aspectos de mejora', (j) => j.scouting?.aspectos_mejora || '—'], ['Fuera de edad de su categoría', (j) => (fuera(j, lim) ? 'sí' : 'no')],
  ]
  const medidas = est ? [
    ['Partidos con estadísticas', (j) => (j.porta ? rp(j).partidos : rc(j).partidos)],
    ['Minutos registrados', (j) => (j.porta ? '—' : rc(j).minutos)],
    ['Goles / 40 min (jugadores de campo)', (j) => (j.porta ? 'no aplica' : rc(j).suficiente ? rc(j).golesPor40 : 'muestra insuficiente')],
    ['Asistencias / 40 min (jugadores de campo)', (j) => (j.porta ? 'no aplica' : rc(j).suficiente ? rc(j).asistenciasPor40 : 'muestra insuficiente')],
    ['Tiros / 40 min (campo)', (j) => (j.porta ? 'no aplica' : rc(j).fs.tiros.partidos === 0 ? 'no registrado' : rc(j).fs.tiros.por40 ?? 'muestra insuficiente')],
    ['Pérdidas / 40 min (campo)', (j) => (j.porta ? 'no aplica' : rc(j).fs.perdidas.partidos === 0 ? 'no registrado' : rc(j).fs.perdidas.por40 ?? 'muestra insuficiente')],
    ['Recuperaciones / 40 min (campo)', (j) => (j.porta ? 'no aplica' : rc(j).fs.recuperaciones.partidos === 0 ? 'no registrado' : rc(j).fs.recuperaciones.por40 ?? 'muestra insuficiente')],
    ['% de paradas (porteros)', (j) => (!j.porta ? 'no aplica' : rp(j).suficiente ? `${rp(j).pctParadas} % (${rp(j).tiros} tiros)` : 'muestra insuficiente')],
  ] : []
  // Avisos de comparabilidad: solo se comparan cifras equivalentes.
  const avisos = []
  if (new Set(jugadores.map((j) => !!j.porta)).size > 1) avisos.push('Se mezclan porteros y jugadores de campo: sus estadísticas no son comparables.')
  if (new Set(jugadores.map((j) => j.seleccion || '—')).size > 1) avisos.push('Los jugadores son de categorías distintas (edades y competiciones distintas).')
  if (new Set(jugadores.map((j) => j.demarcacion_principal || '—')).size > 1) avisos.push('Las posiciones principales son distintas: el rendimiento depende de la función.')
  const comps = new Set((est ? jugadores.flatMap((j) => [...(est[j.id]?.campo || []), ...(est[j.id]?.portero || [])].map((x) => x.competicion || '—')) : []))
  if (comps.size > 1) avisos.push('Las estadísticas proceden de competiciones distintas.')
  return (
    <div className="modal" onClick={cerrar}><div className="tarjeta" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Comparación de perfiles">
      <div style={{ display: 'flex', justifyContent: 'space-between' }}><h2>Comparación de perfiles</h2><button onClick={cerrar} aria-label="Cerrar">✕</button></div>
      <p className="muted">Se comparan perfiles para aportar información; las valoraciones son de los profesionales que las registraron y <b>no se suman ni se ordenan automáticamente</b>. Las tasas solo se calculan con una muestra mínima (${MIN_MUESTRA} min en campo, ${MIN_TIROS} tiros en porteros).</p>
      {avisos.length > 0 && <div className="aviso" role="note"><b>Muestras no equivalentes.</b><ul style={{ margin: '4px 0 0' }}>{avisos.map((a) => <li key={a}>{a}</li>)}</ul></div>}
      <div className="marco"><table><thead><tr><th></th>{jugadores.map((j) => <th key={j.id}>{j.nombre} {j.apellidos}</th>)}</tr></thead>
        <tbody>{filas.map(([t, fn]) => <tr key={t} style={{ cursor: 'default' }}><td className="muted">{t}</td>{jugadores.map((j) => <td key={j.id} style={{ whiteSpace: 'normal', minWidth: 150 }}>{fn(j)}</td>)}</tr>)}
          {medidas.length > 0 && <tr style={{ cursor: 'default' }}><th colSpan={jugadores.length + 1}>Rendimiento registrado (lectura registrada por la base de datos)</th></tr>}
          {medidas.map(([t, fn]) => <tr key={t} style={{ cursor: 'default' }}><td className="muted">{t}</td>{jugadores.map((j) => <td key={j.id} style={{ whiteSpace: 'normal' }}>{fmt(fn(j))}</td>)}</tr>)}</tbody></table></div>
    </div></div>)
}

const PESTANAS = [['resumen', 'Resumen'], ['deportiva', 'Deportiva'], ['scouting', 'Scouting'], ['obs', 'Observaciones'], ['evol', 'Evolución'], ['informes', 'Informes'], ['feedback', 'Feedback'], ['notas', 'Mis notas'], ['portero', 'Portero'], ['conv', 'Convocatorias'], ['hist', 'Historial']]
function Expediente({ uid, j, lim, cerrar, refrescar }) {
  const [tab, setTab] = useState('resumen')
  const [det, setDet] = useState({ obs: [], hist: [] })
  const [aviso, setAviso] = useState('')
  const [sc, setSc] = useState({ ...(j.scouting || {}) })
  const [ob, setOb] = useState({ fecha: new Date().toISOString().slice(0, 10), contexto: '', club: '', nota: '' })
  const [es, setEs] = useState({ estado: j.estado || 'observacion', nota: '' })
  const [hc, setHc] = useState([])
  useEffect(() => { detalle(uid, j.id).then(setDet).catch(() => {}) }, [uid, j.id, j])
  useEffect(() => { historialConvocatorias(uid, j.id).then(setHc).catch(() => setHc([])) }, [uid, j.id])
  const ejecuta = async (fn) => { try { await fn(); setAviso(''); await refrescar() } catch (e) { setAviso(mensaje(e)) } }
  const campo = (k, etq, tipo = 'text', extra = {}) => <label>{etq}<input type={tipo} value={sc[k] ?? ''} onChange={(e) => setSc({ ...sc, [k]: e.target.value })} {...extra} /></label>
  const area = (k, etq) => <label>{etq}<textarea value={sc[k] ?? ''} maxLength={600} onChange={(e) => setSc({ ...sc, [k]: e.target.value })} /></label>
  return (
    <aside className="ficha" aria-label="Expediente del jugador">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><div><h2 style={{ margin: 0, fontSize: 21 }}>{j.nombre} {j.apellidos} {j.segundo_apellido}</h2><span className="muted">{SEL[j.seleccion]} · {j.demarcacion_principal} · {edadDe(j.nacimiento)} años</span></div><span style={{ display: 'flex', gap: 6 }} className="no-imprimir"><button onClick={() => window.print()}>Imprimir / PDF</button><button onClick={cerrar} aria-label="Cerrar">✕</button></span></div>
      <div className="pestanas no-imprimir">{PESTANAS.filter(([k]) => k !== 'portero' || j.porta).map(([k, t]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{t}</button>)}</div>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      {tab === 'resumen' && (<div className="form">
        <div className="chips">{j.estado ? <span className={'chip e-' + j.estado}>{ETIQ[j.estado]}</span> : <span className="chip">Sin estado</span>}{j.scouting?.prioridad && <span className={'chip p-' + j.scouting.prioridad}>prioridad {j.scouting.prioridad}</span>}{fuera(j, lim) && <span className="chip fuera">fuera de edad de {SEL[j.seleccion]}</span>}{encima(j, lim) && <span className="chip p-media" title="Su categoría lógica la marca la edad; está en una selección superior">categoría lógica por edad: {SEL[encima(j, lim)]} (juega por encima)</span>}</div>
        <p style={{ margin: 0 }}><b>Última observación:</b> {fmtFecha(j.ultimaObs)} · <b>Nº observaciones:</b> {j.nObs}</p>
        <p style={{ margin: 0 }}><b>Próxima observación:</b> {fmtFecha(j.scouting?.proxima_observacion)}</p>
        <p style={{ margin: 0 }}><b>Fortalezas:</b> {j.scouting?.fortalezas || '—'}</p>
        <p style={{ margin: 0 }}><b>Aspectos de mejora:</b> {j.scouting?.aspectos_mejora || '—'}</p>
        <p style={{ margin: 0 }}><b>Recomendaciones:</b> {j.scouting?.recomendaciones || '—'}</p>
        <p className="muted" style={{ margin: 0 }}>Límite de edad de {SEL[j.seleccion]}: nacidos en {lim[j.seleccion]?.anio ?? '—'} o después ({lim[j.seleccion]?.origen === 'supuesto_por_defecto' ? `supuesto ${ANIO_COMPETICION} − N, por confirmar` : lim[j.seleccion]?.origen}).</p>
        <button className={j.sigo ? 'on' : ''} onClick={() => ejecuta(() => alternarSigo(uid, j.id, j.sigo))}>{j.sigo ? '★ Lo sigo' : '☆ Seguir'}</button>
        <CamposJugador uid={uid} j={j} />
      </div>)}
      {tab === 'deportiva' && (<div className="form">
        {[['Posición principal', j.demarcacion_principal], ['Posiciones alternativas', (j.posiciones_alternativas || []).join(', ')], ['Perfil de juego', j.perfil_juego], ['Pierna dominante', j.pierna], ['Nivel competitivo', j.nivel_competitivo], ['Club actual', j.club_actual],
          ['Competición habitual', j.competicion_habitual], ['Federación territorial', j.federacion_territorial], ['Comunidad autónoma', j.comunidad_autonoma], ['Provincia', j.provincia], ['Municipio', j.municipio], ['Nacionalidad', j.nacionalidad],
          ['Fecha de nacimiento', j.nacimiento], ['Identificador federativo', j.id_federativo]].map(([t, v]) => <div key={t}><span className="muted" style={{ fontSize: 12.5 }}>{t}</span><div>{v || '—'}</div></div>)}
        <p className="muted">La lectura de fichas y listados queda registrada por la base de datos. Pendiente en esta pestaña: edición de los datos deportivos y fotografía (desactivada por ser menores).</p>
      </div>)}
      {tab === 'scouting' && (<form className="form" onSubmit={(e) => { e.preventDefault(); ejecuta(() => guardarScouting(uid, j.id, sc)) }}>
        <div className="dos">{campo('detectado_en', 'Fecha de detección', 'date')}{campo('detectado_por', 'Detectado por', 'text', { maxLength: 120 })}</div>
        <div className="dos">{campo('territorio_seguimiento', 'Territorio de seguimiento', 'text', { maxLength: 80 })}{campo('proxima_observacion', 'Próxima observación', 'date')}</div>
        <div className="dos"><label>Prioridad<select value={sc.prioridad ?? ''} onChange={(e) => setSc({ ...sc, prioridad: e.target.value })}><option value="">—</option><option>alta</option><option>media</option><option>baja</option></select></label>{campo('interes', 'Interés (1-5)', 'number', { min: 1, max: 5 })}</div>
        {campo('perfil_jugador', 'Perfil de jugador', 'text', { maxLength: 200 })}
        {area('potencial_observado', 'Potencial observado')}{area('fortalezas', 'Fortalezas')}{area('aspectos_mejora', 'Aspectos de mejora')}{area('recomendaciones', 'Recomendaciones')}
        <button className="p" type="submit">Guardar ficha de scouting</button>
        <p className="muted">Prioridad e interés son valoraciones de quien las registra (con autor y fecha); no hay puntuación automática.</p>
      </form>)}
      {tab === 'obs' && (<div className="form">
        <form className="form" onSubmit={(e) => { e.preventDefault(); ejecuta(async () => { await anadirObservacion(uid, j.id, ob.fecha, ob.contexto, ob.club, ob.nota, ob.fuente); setOb({ ...ob, contexto: '', nota: '' }) }) }}>
          <div className="dos"><label>Fecha<input type="date" required value={ob.fecha} onChange={(e) => setOb({ ...ob, fecha: e.target.value })} /></label><label>Club observado<input value={ob.club} maxLength={100} onChange={(e) => setOb({ ...ob, club: e.target.value })} /></label></div>
          <label>Cómo lo viste<select value={ob.fuente || ''} onChange={(e) => setOb({ ...ob, fuente: e.target.value })}><option value="">Sin indicar</option><option value="presencial">Presencial</option><option value="video">Vídeo</option><option value="otra">Otra</option></select></label>
          <label>Contexto (partido, torneo o sesión)<input required minLength={3} maxLength={160} value={ob.contexto} onChange={(e) => setOb({ ...ob, contexto: e.target.value })} /></label>
          <label>Nota<textarea maxLength={800} value={ob.nota} onChange={(e) => setOb({ ...ob, nota: e.target.value })} /></label>
          <button className="p" type="submit">Añadir observación</button>
        </form>
        {det.clubes?.length > 0 && <p className="muted" style={{ margin: 0 }}><b>Cambios de club:</b> {det.clubes.map((c) => `${String(c.en).slice(0, 10)}: ${c.club_anterior || '—'} → ${c.club_nuevo || '—'}`).join(' · ')}</p>}
        {det.obs.length ? <ol className="lista">{det.obs.map((o, i) => <li key={i}><b>{fmtFecha(o.fecha)}</b> · {o.contexto}{o.club_observado && ` · ${o.club_observado}`}{o.fuente && <span className="chip"> {o.fuente === 'video' ? 'vídeo' : o.fuente}</span>}{o.nota && <div className="muted">{o.nota}</div>}</li>)}</ol> : <p className="muted">Sin observaciones visibles. El historial no se edita ni se borra.</p>}
      </div>)}
      {tab === 'evol' && <Evolucion uid={uid} j={j} det={det} />}
      {tab === 'informes' && <Informes uid={uid} j={j} />}
      {tab === 'feedback' && <Feedback uid={uid} j={j} />}
      {tab === 'notas' && <NotasPrivadas uid={uid} j={j} />}
      {tab === 'portero' && j.porta && <TrabajoPortero uid={uid} j={j} />}
      {tab === 'conv' && (<div className="form">
        <p className="muted" style={{ margin: 0 }}>Historial de convocatorias del jugador en todas las categorías (listas publicadas o cerradas; no incluye las notas de justificación).</p>
        {hc.length ? <ol className="lista">{hc.map((h, i) => <li key={i}><b>{SEL[h.seleccion_id] || h.seleccion_id}</b> · {h.titulo || 'Convocatoria'} <span className="chip">{h.tipo}</span> <span className="chip e-prioritario">{h.estado_jugador}</span><div className="muted">{fmtFecha(h.fecha)} · temporada {h.temporada_id || '—'} · lista {h.estado_convocatoria}</div></li>)}</ol> : <p className="muted">Sin convocatorias publicadas.</p>}
      </div>)}
      {tab === 'hist' && (<div className="form">
        <form className="form" onSubmit={(e) => { e.preventDefault(); ejecuta(async () => { await registrarEstado(uid, j.id, j.seleccion, es.estado, es.nota); setEs({ ...es, nota: '' }) }) }}>
          <label>Estado de seguimiento<select value={es.estado} onChange={(e) => setEs({ ...es, estado: e.target.value })}>{ESTADOS.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
          <label>Nota (opcional)<textarea maxLength={500} value={es.nota} onChange={(e) => setEs({ ...es, nota: e.target.value })} /></label>
          <button className="p" type="submit">Registrar estado</button>
        </form>
        {det.hist.length ? <ol className="lista">{det.hist.map((h, i) => <li key={i}><span className={'chip e-' + h.estado}>{ETIQ[h.estado]}</span> <small className="muted">{SEL[h.seleccion_id]} · {String(h.en).slice(0, 16).replace('T', ' ')}</small>{h.nota && <div>{h.nota}</div>}</li>)}</ol> : <p className="muted">Sin registros visibles.</p>}
      </div>)}
    </aside>)
}
