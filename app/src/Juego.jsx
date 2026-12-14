import { useCallback, useEffect, useMemo, useState } from 'react'
import { SELECCIONES, FAMILIAS_ABP, listarAbp, proponerAbp, decidirAbp, cargarMdj, decidirMdjSeleccion, proponerOpcionMdj, validarMdj } from './db.js'

const FAM = Object.fromEntries(FAMILIAS_ABP), SEL = Object.fromEntries(SELECCIONES)
function mensaje(e) {
  const m = String(e?.message || e)
  if (/row-level security|permission denied|solo el grupo|la decisión la registra|la validación la registra/.test(m)) return 'Solo el grupo de trabajo correspondiente puede hacer esto. Lo decide la base de datos, no la pantalla.'
  if (/acta/.test(m)) return 'Indica la referencia al acta del grupo de trabajo.'
  if (/datos de salud/.test(m)) return 'El texto parece contener datos de salud: RedSala no los almacena.'
  if (/video|dominio/.test(m)) return 'El vídeo debe ser un enlace https de un dominio autorizado.'
  if (/duplicate|unique/.test(m)) return 'Ya existe ese registro.'
  if (/check/i.test(m)) return 'Algún valor no es válido (nombre de 3 a 80 caracteres; descripción hasta 1000).'
  return m
}

// ------------------------------------------------------------ Balón parado (ABP)
export function Abp({ uid, sel }) {
  const [d, setD] = useState(null)
  const [f, setF] = useState({ familia: '', estado: '', q: '' })
  const [abierta, setAbierta] = useState(null)
  const [nueva, setNueva] = useState(null)
  const [acta, setActa] = useState('')
  const [aviso, setAviso] = useState('')
  const cargar = useCallback(async () => { try { setD(await listarAbp(uid)); setAviso('') } catch (e) { setD({ jugadas: [], grupo: false }); setAviso(mensaje(e)) } }, [uid])
  useEffect(() => { cargar() }, [cargar])
  const ejecuta = async (fn) => { try { await fn(); setAviso(''); await cargar() } catch (e) { setAviso(mensaje(e)) } }
  const vis = useMemo(() => (d?.jugadas || []).filter((a) => (!f.familia || a.familia === f.familia) && (!f.estado || a.estado === f.estado) && (!f.q || (a.nombre + ' ' + (a.descripcion || '')).toLowerCase().includes(f.q.toLowerCase()))), [d, f])
  const a = d?.jugadas.find((x) => x.id === abierta)
  const campo = (k, t, area) => (area ? <label>{t}<textarea maxLength={1000} value={nueva[k] ?? ''} onChange={(e) => setNueva({ ...nueva, [k]: e.target.value })} /></label> : <label>{t}<input maxLength={80} value={nueva[k] ?? ''} onChange={(e) => setNueva({ ...nueva, [k]: e.target.value })} /></label>)
  const alterna = (k, v) => setNueva({ ...nueva, [k]: (nueva[k] || []).includes(v) ? nueva[k].filter((x) => x !== v) : [...(nueva[k] || []), v] })
  return (
    <>
      <h1>Balón parado (ABP)</h1>
      <p className="sub">Catálogo de jugadas de balón parado. Cualquier profesional con permiso <b>propone</b>; las <b>aprueba el grupo de trabajo de ABP</b>, con acta. Solo las aprobadas se pueden elegir en el plan de partido.</p>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      <div className="herr">
        <input type="search" placeholder="Buscar jugada" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Buscar jugada" />
        <select aria-label="Todas las familias" value={f.familia} onChange={(e) => setF({ ...f, familia: e.target.value })}><option value="">Todas las familias</option>{FAMILIAS_ABP.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select aria-label="Todos los estados" value={f.estado} onChange={(e) => setF({ ...f, estado: e.target.value })}><option value="">Todos los estados</option><option value="propuesta">Propuesta</option><option value="aprobada">Aprobada</option><option value="retirada">Retirada</option></select>
        <span style={{ flex: 1 }} /><button className="p" onClick={() => setNueva({ familia: 'esquina', nombre: '', descripcion: '', objetivo: 'finalizar', lectura_defensa: [], selecciones: [sel], nivel: 'N2', variantes: '', errores_previstos: '', correcciones: '' })}>+ Proponer jugada</button>
      </div>
      <div className="rejilla">{vis.map((x) => (
        <div key={x.id} className={'tarjeta jug' + (x.id === abierta ? ' activa' : '')} onClick={() => setAbierta(x.id === abierta ? null : x.id)}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}><b>{x.nombre}</b><span className={'chip ' + (x.estado === 'aprobada' ? 'e-convocado' : x.estado === 'retirada' ? 'p-baja' : 'e-prioritario')}>{x.estado}</span></div>
          <span className="muted">{FAM[x.familia]} · {x.objetivo || 'objetivo sin indicar'} · {x.nivel || '—'}</span>
          <span style={{ fontSize: 13.5 }}>{(x.descripcion || '').slice(0, 120)}{(x.descripcion || '').length > 120 ? '…' : ''}</span>
          <div className="chips">{(x.selecciones || []).map((s) => <span key={s} className="chip">{SEL[s] || s}</span>)}</div>
        </div>))}
        {d && !vis.length && <p className="muted">Sin jugadas con esos filtros.</p>}</div>
      {a && !nueva && (
        <aside className="ficha" aria-label="Ficha de ABP">
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><div><h2 style={{ margin: 0, fontSize: 21 }}>{a.nombre}</h2><span className="muted">{FAM[a.familia]} · propuesta por {a.autor}</span></div><button onClick={() => setAbierta(null)} aria-label="Cerrar">✕</button></div>
          <div className="chips" style={{ margin: '8px 0' }}><span className={'chip ' + (a.estado === 'aprobada' ? 'e-convocado' : 'e-prioritario')}>{a.estado}</span>{a.acta_ref && <span className="chip">acta: {a.acta_ref}</span>}</div>
          {[['Descripción', a.descripcion], ['Objetivo', a.objetivo], ['Lectura de la defensa', (a.lectura_defensa || []).join(', ')], ['Nivel', a.nivel], ['Variantes', a.variantes], ['Errores previstos', a.errores_previstos], ['Correcciones', a.correcciones], ['Vídeo', a.video_url]].filter(([, v]) => v).map(([k, v]) => <p key={k} style={{ margin: '8px 0' }}><b>{k}:</b> {v}</p>)}
          <p className="muted">Sin jugadas mecanizadas ni roles fijos pronto: en formación se trabajan situaciones reducidas con lectura de la defensa.</p>
          {d.grupo && a.estado !== 'retirada' && (
            <div className="form"><label>Referencia al acta del grupo<input value={acta} onChange={(e) => setActa(e.target.value)} placeholder="p. ej. Acta 05-11-2026" /></label>
              <div className="herr">{a.estado === 'propuesta' && <button className="s" disabled={!acta.trim()} onClick={() => ejecuta(async () => { await decidirAbp(uid, a.id, 'aprobada', acta); setActa('') })}>Aprobar</button>}<button disabled={!acta.trim()} onClick={() => ejecuta(async () => { await decidirAbp(uid, a.id, 'retirada', acta); setActa('') })}>Retirar</button></div></div>)}
          {!d.grupo && <p className="muted">Solo el grupo de trabajo de ABP aprueba o retira jugadas.</p>}
        </aside>)}
      {nueva && (
        <aside className="ficha" aria-label="Proponer jugada" style={{ width: 'min(620px,100%)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>Proponer jugada</h2><button onClick={() => setNueva(null)} aria-label="Cerrar">✕</button></div>
          <form className="form" style={{ marginTop: 10 }} onSubmit={(ev) => { ev.preventDefault(); ejecuta(async () => { await proponerAbp(uid, nueva); setNueva(null) }) }}>
            <div className="dos"><label>Familia<select value={nueva.familia} onChange={(e) => setNueva({ ...nueva, familia: e.target.value })}>{FAMILIAS_ABP.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label><label>Nivel<select value={nueva.nivel} onChange={(e) => setNueva({ ...nueva, nivel: e.target.value })}>{['N1', 'N2', 'N3', 'N4', 'N5', 'N6'].map((x) => <option key={x}>{x}</option>)}</select></label></div>
            <label>Nombre<input required minLength={3} maxLength={80} value={nueva.nombre} onChange={(e) => setNueva({ ...nueva, nombre: e.target.value })} /></label>
            {campo('descripcion', 'Descripción (organización, movimientos, secuencia)', true)}
            <label>Objetivo<select value={nueva.objetivo} onChange={(e) => setNueva({ ...nueva, objetivo: e.target.value })}><option value="conservar">Conservar</option><option value="progresar">Progresar</option><option value="finalizar">Finalizar</option></select></label>
            <label>Lectura de la defensa<div className="chips">{['individual', 'zonal', 'mixta', 'alternativa'].map((x) => <label key={x} className="chk" style={{ display: 'flex' }}><input type="checkbox" checked={(nueva.lectura_defensa || []).includes(x)} onChange={() => alterna('lectura_defensa', x)} /> {x}</label>)}</div></label>
            <label>Selecciones<div className="chips">{SELECCIONES.map(([k, v]) => <label key={k} className="chk" style={{ display: 'flex' }}><input type="checkbox" checked={(nueva.selecciones || []).includes(k)} onChange={() => alterna('selecciones', k)} /> {v}</label>)}</div></label>
            {campo('variantes', 'Variantes', true)}{campo('errores_previstos', 'Errores previstos', true)}{campo('correcciones', 'Correcciones', true)}
            <button className="p" type="submit">Proponer al grupo de trabajo</button>
            <p className="muted">Sin nombres de jugadores. Nace «propuesta»; no se aprueba sin el grupo.</p>
          </form>
        </aside>)}
    </>)
}

// ------------------------------------------------------------ Modelo de juego
const CATS = { proceso: 'Cómo construir el modelo', momento: 'Momentos y fases del juego', individual: 'Técnica y táctica individual', grupal2_of: 'Medios tácticos ofensivos de 2', grupal3_of: 'Medios tácticos ofensivos de 3', grupal2_df: 'Medios tácticos defensivos de 2', grupal3_df: 'Medios tácticos defensivos de 3', sistema: 'Sistemas de juego', defensa: 'Modelo defensivo', transicion: 'Transiciones', especial: 'Situaciones especiales', referencia: 'Referencias externas (no adoptadas)' }
const DEC = [['adoptada', 'Adoptada'], ['en_estudio', 'En estudio'], ['descartada', 'Descartada']]
export function ModeloJuego({ uid, sel, sinTitulo }) {
  const [d, setD] = useState(null)
  const [f, setF] = useState({ q: '', cat: '', dec: '' })
  const [nota, setNota] = useState({})
  const [nueva, setNueva] = useState(null)
  const [acta, setActa] = useState({})
  const [aviso, setAviso] = useState('')
  const cargar = useCallback(async () => { try { setD(await cargarMdj(uid, sel)); setAviso('') } catch (e) { setD({ opciones: [], decisiones: [], grupo: false }); setAviso(mensaje(e)) } }, [uid, sel])
  useEffect(() => { cargar() }, [cargar])
  const ejecuta = async (fn) => { try { await fn(); setAviso(''); await cargar() } catch (e) { setAviso(mensaje(e)) } }
  const decDe = useMemo(() => Object.fromEntries((d?.decisiones || []).map((x) => [x.opcion_id, x])), [d])
  const vis = (d?.opciones || []).filter((o) => (!f.q || (o.titulo + ' ' + (o.descripcion || '')).toLowerCase().includes(f.q.toLowerCase())) && (!f.cat || o.categoria === f.cat) && (!f.dec || (f.dec === 'sin' ? !decDe[o.id] : decDe[o.id]?.decision === f.dec)))
  const adoptadas = (d?.decisiones || []).filter((x) => x.decision === 'adoptada').length
  return (
    <>
      {!sinTitulo && <h1>Modelo de juego · {SEL[sel]}</h1>}
      <p className="sub">Catálogo de <b>opciones</b> para construir el modelo de juego de la selección (no es el modelo de nadie). El cuerpo técnico adopta, estudia o descarta cada una; el grupo de trabajo valida el catálogo con acta. <b>Un sistema no es un modelo de juego</b>: el modelo añade principios, mecanismos, roles, transiciones, estrategia y adaptaciones.</p>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      <div className="tarjeta resumen"><div className="cifra"><b>{adoptadas}</b><span>adoptadas</span></div><div className="cifra"><b>{(d?.decisiones || []).filter((x) => x.decision === 'en_estudio').length}</b><span>en estudio</span></div><div className="cifra"><b>{(d?.opciones || []).length}</b><span>opciones en el catálogo</span></div><div className="cifra"><b>{(d?.opciones || []).filter((o) => o.estado === 'validada').length}</b><span>validadas por el grupo</span></div></div>
      <div className="herr">
        <input type="search" placeholder="Buscar opción" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Buscar opción" />
        <select aria-label="Todas las categorías" value={f.cat} onChange={(e) => setF({ ...f, cat: e.target.value })}><option value="">Todas las categorías</option>{Object.entries(CATS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select aria-label="Todas las decisiones" value={f.dec} onChange={(e) => setF({ ...f, dec: e.target.value })}><option value="">Todas las decisiones</option>{DEC.map(([k, v]) => <option key={k} value={k}>{v}</option>)}<option value="sin">Sin decidir</option></select>
        <span style={{ flex: 1 }} />{d?.grupo && <button className="p" onClick={() => setNueva({ categoria: 'sistema', grupo: '', titulo: '', descripcion: '', fuente: '' })}>+ Añadir opción</button>}
      </div>
      {nueva && (
        <form className="tarjeta form" onSubmit={(ev) => { ev.preventDefault(); ejecuta(async () => { await proponerOpcionMdj(uid, nueva); setNueva(null) }) }}>
          <h2>Nueva opción del catálogo</h2>
          <div className="dos"><label>Categoría<select value={nueva.categoria} onChange={(e) => setNueva({ ...nueva, categoria: e.target.value })}>{Object.entries(CATS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label><label>Grupo (opcional)<input maxLength={80} value={nueva.grupo} onChange={(e) => setNueva({ ...nueva, grupo: e.target.value })} /></label></div>
          <label>Título<input required minLength={3} maxLength={120} value={nueva.titulo} onChange={(e) => setNueva({ ...nueva, titulo: e.target.value })} /></label>
          <label>Descripción<textarea maxLength={600} value={nueva.descripcion} onChange={(e) => setNueva({ ...nueva, descripcion: e.target.value })} /></label>
          <label>Fuente (obligatoria)<input required minLength={3} maxLength={300} value={nueva.fuente} onChange={(e) => setNueva({ ...nueva, fuente: e.target.value })} /></label>
          <div className="herr"><button className="p" type="submit">Añadir (queda pendiente de validación)</button><button type="button" onClick={() => setNueva(null)}>Cancelar</button></div>
        </form>)}
      {Object.entries(CATS).map(([cat, nombre]) => {
        const arr = vis.filter((o) => o.categoria === cat); if (!arr.length) return null
        return (<div key={cat}><div className="grupo">{nombre} <span className="chip">{arr.length}</span></div>
          <div className="rejilla">{arr.map((o) => { const x = decDe[o.id]; return (
            <div key={o.id} className="tarjeta" style={{ display: 'grid', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}><b>{o.titulo}</b><span className={'chip ' + (o.estado === 'validada' ? 'e-convocado' : 'e-prioritario')} title="Estado en el catálogo">{o.estado === 'pendiente_validacion' ? 'sin validar' : o.estado}</span></div>
              <span className="muted" style={{ fontSize: 12 }}>{o.codigo}{o.grupo ? ' · ' + o.grupo : ''}</span>
              <span style={{ fontSize: 13.5 }}>{o.descripcion}</span>
              <span className="muted" style={{ fontSize: 12 }}>Fuente: {o.fuente}</span>
              <div className="chips">{DEC.map(([k, v]) => <button key={k} className={'chip' + (x?.decision === k ? ' sel e-convocado' : '')} onClick={() => ejecuta(() => decidirMdjSeleccion(uid, sel, o.id, x?.decision === k ? null : k, nota[o.id] ?? x?.nota))}>{v}</button>)}</div>
              {x && <input placeholder="Cómo se concreta en esta selección (opcional)" maxLength={600} value={nota[o.id] ?? x.nota ?? ''} onChange={(e) => setNota({ ...nota, [o.id]: e.target.value })} onBlur={() => nota[o.id] !== undefined && ejecuta(() => decidirMdjSeleccion(uid, sel, o.id, x.decision, nota[o.id]))} />}
              {d.grupo && o.estado === 'pendiente_validacion' && (
                <div className="herr" style={{ margin: 0 }}><input placeholder="Acta del grupo" value={acta[o.id] || ''} onChange={(e) => setActa({ ...acta, [o.id]: e.target.value })} style={{ flex: 1 }} /><button disabled={!(acta[o.id] || '').trim()} onClick={() => ejecuta(() => validarMdj(uid, o.id, 'validada', acta[o.id]))}>Validar</button></div>)}
            </div>) })}</div></div>)
      })}
      <p className="muted" style={{ marginTop: 12 }}>El catálogo inicial es una propuesta del desarrollador a partir de fuentes citadas y entra «sin validar». Las decisiones de cada selección son del cuerpo técnico.</p>
    </>)
}
