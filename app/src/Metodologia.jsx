import { useCallback, useEffect, useMemo, useState } from 'react'
import { SELECCIONES, cargarConocimiento, decisionesConcepto, crearConcepto, actualizarConcepto, decidirConcepto, crearRelacion, borrarRelacion } from './db.js'

export const AREAS = { logica: 'Lógica interna', tecnica: 'Técnica', percepcion: 'Percepción y decisión', tac_ind: 'Táctica individual', grupal: 'Táctica grupal', principio: 'Principios y fases', sistema: 'Sistemas', mecanismo: 'Mecanismos colectivos', especial: 'Situaciones especiales', modelo: 'Modelo de juego' }
const NIVELES = { 1: 'Elementales', 2: 'Técnicos y perceptivos', 3: 'Táctica individual', 4: 'Relaciones grupales', 5: 'Principios y organización', 6: 'Sistemas de juego', 7: 'Mecanismos avanzados', 8: 'Modelos y adaptaciones' }
const FASES = { transversal: 'Transversal', ataque: 'Ataque', defensa: 'Defensa', transicion_of: 'Transición ofensiva', transicion_df: 'Transición defensiva', especial: 'Situación especial' }
const SEL = Object.fromEntries(SELECCIONES)
const lineas = (s) => s.split('\n').map((x) => x.trim()).filter(Boolean)
const VACIO = { codigo: '', nombre: '', area: 'tecnica', nivel: 2, fase: 'ataque', definicion: '', observables: '', errores: '', evaluacion: '', ensenanza: '', categorias: [], fuentes: '' }

function mensaje(e) {
  const m = String(e?.message || e)
  if (/row-level security|permission denied|solo el grupo/.test(m)) return 'Solo el grupo de trabajo de metodología puede hacer esto. Lo decide la base de datos.'
  if (/ciclo/.test(m)) return 'Esa relación «requiere» formaría un ciclo.'
  if (/exige acta/.test(m)) return 'La decisión exige acta (mínimo 10 caracteres).'
  if (/datos de salud/.test(m)) return 'El texto parece contener datos de salud: RedSala no los almacena.'
  if (/duplicate|unique|primary/.test(m)) return 'Ya existe ese código o esa relación.'
  if (/check/i.test(m)) return 'Algún valor no es válido (código en MAYÚSCULAS, definición de al menos 10 caracteres).'
  return m
}

export default function Metodologia({ uid, usuario }) {
  const [d, setD] = useState(null)
  const [f, setF] = useState({ q: '', area: '', nivel: '', fase: '', estado: '' })
  const [sel, setSel] = useState(null)
  const [dec, setDec] = useState([])
  const [ed, setEd] = useState(null)
  const [acta, setActa] = useState('')
  const [rel, setRel] = useState({ destino: '', tipo: 'relacionado' })
  const [aviso, setAviso] = useState('')
  const cargar = useCallback(async () => { try { setD(await cargarConocimiento(uid)); setAviso('') } catch (e) { setD({ conceptos: [], relaciones: [], grupo: false }); setAviso(mensaje(e)) } }, [uid])
  useEffect(() => { setD(null); setSel(null); setEd(null); cargar() }, [cargar])
  const cs = d?.conceptos || [], rels = d?.relaciones || []
  const porId = useMemo(() => Object.fromEntries(cs.map((c) => [c.id, c])), [cs])
  const abierto = porId[sel]
  useEffect(() => { if (sel) decisionesConcepto(uid, sel).then(setDec).catch(() => setDec([])); else setDec([]) }, [uid, sel, d])
  const lista = cs.filter((c) => (!f.q || (c.nombre + ' ' + c.codigo + ' ' + c.definicion).toLowerCase().includes(f.q.toLowerCase())) && (!f.area || c.area === f.area) && (!f.nivel || c.nivel === Number(f.nivel)) && (!f.fase || c.fase === f.fase) && (!f.estado || c.estado === f.estado))
  const ejecuta = async (fn) => { try { await fn(); setAviso(''); await cargar() } catch (e) { setAviso(mensaje(e)) } }
  const requiere = abierto ? rels.filter((r) => r.origen === abierto.id && r.tipo === 'requiere').map((r) => porId[r.destino]).filter(Boolean) : []
  const habilita = abierto ? rels.filter((r) => r.destino === abierto.id && r.tipo === 'requiere').map((r) => porId[r.origen]).filter(Boolean) : []
  const otras = abierto ? rels.filter((r) => (r.origen === abierto.id || r.destino === abierto.id) && r.tipo !== 'requiere') : []
  // Ruta de aprendizaje: todos los conceptos que hay que dominar antes (prerrequisitos transitivos), ordenados por nivel.
  const ruta = useMemo(() => {
    if (!abierto) return []
    const vistos = new Set(), pila = [abierto.id]
    while (pila.length) { const x = pila.pop(); for (const r of rels) if (r.origen === x && r.tipo === 'requiere' && !vistos.has(r.destino)) { vistos.add(r.destino); pila.push(r.destino) } }
    return [...vistos].map((id) => porId[id]).filter(Boolean).sort((a, b) => a.nivel - b.nivel)
  }, [abierto, rels, porId])
  const abrirEditor = (c) => setEd(c ? { ...c, observables: c.observables.join('\n'), errores: c.errores.join('\n'), categorias: c.categorias_recomendadas || [], fuentes: c.fuentes || '', evaluacion: c.evaluacion || '', ensenanza: c.ensenanza || '' } : { ...VACIO })
  const guardar = (ev) => {
    ev.preventDefault()
    const c = { ...ed, nivel: Number(ed.nivel), observables: lineas(ed.observables), errores: lineas(ed.errores) }
    ejecuta(async () => { if (ed.id) await actualizarConcepto(uid, ed.id, c); else { const id = await crearConcepto(uid, c); setSel(id) } setEd(null) })
  }
  const set = (k) => (e) => setEd({ ...ed, [k]: e.target.value })

  return (
    <>
      <h1>Metodología y conocimiento</h1>
      <p className="sub">Mapa de conceptos del fútbol sala, de los fundamentos elementales a los modelos de juego, conectados por prerrequisitos. <b>Un sistema (cómo se ocupa el espacio) no es un modelo de juego</b>: el modelo añade principios, mecanismos, roles, transiciones, estrategia y adaptaciones. La taxonomía base es un <b>borrador propio</b>; la valida el grupo de trabajo con acta.</p>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      <div className="herr">
        <input type="search" placeholder="Buscar concepto, código o definición" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Buscar concepto" />
        <select aria-label="Todas las áreas" value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })}><option value="">Todas las áreas</option>{Object.entries(AREAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select aria-label="Todos los niveles" value={f.nivel} onChange={(e) => setF({ ...f, nivel: e.target.value })}><option value="">Todos los niveles</option>{Object.entries(NIVELES).map(([k, v]) => <option key={k} value={k}>{k} · {v}</option>)}</select>
        <select aria-label="Todas las fases" value={f.fase} onChange={(e) => setF({ ...f, fase: e.target.value })}><option value="">Todas las fases</option>{Object.entries(FASES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select aria-label="Todos los estados" value={f.estado} onChange={(e) => setF({ ...f, estado: e.target.value })}><option value="">Todos los estados</option><option value="borrador">Borrador</option><option value="validado">Validado</option><option value="retirado">Retirado</option></select>
        <button onClick={() => setF({ q: '', area: '', nivel: '', fase: '', estado: '' })}>Limpiar</button>
        {d?.grupo ? <button className="p" onClick={() => abrirEditor(null)}>+ Nuevo concepto</button> : <span className="muted">Solo el grupo de metodología crea y valida.</span>}
      </div>
      <p className="muted">{lista.length} de {cs.length} conceptos · {cs.filter((c) => c.estado === 'validado').length} validados</p>

      {!d ? <p className="muted">Cargando…</p> : Object.keys(NIVELES).map((n) => {
        const arr = lista.filter((c) => c.nivel === Number(n)); if (!arr.length) return null
        return (<div key={n}><div className="grupo">Nivel {n} · {NIVELES[n]} <span className="chip">{arr.length}</span></div>
          <div className="rejilla">{arr.map((c) => (
            <div key={c.id} className={'tarjeta jug' + (c.id === sel ? ' activa' : '')} onClick={() => setSel(c.id)}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><b>{c.nombre}</b><span className={'chip ' + (c.estado === 'validado' ? 'e-convocado' : c.estado === 'retirado' ? 'p-baja' : 'e-prioritario')}>{c.estado}</span></div>
              <span className="muted" style={{ fontSize: 12.5 }}>{c.codigo} · {AREAS[c.area]} · {FASES[c.fase]}</span>
              <span style={{ fontSize: 13.5 }}>{c.definicion.length > 110 ? c.definicion.slice(0, 110) + '…' : c.definicion}</span>
            </div>))}</div></div>)
      })}

      {abierto && !ed && (
        <aside className="ficha" aria-label="Ficha de conocimiento">
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><div><h2 style={{ margin: 0, fontSize: 21 }}>{abierto.nombre}</h2><span className="muted">{abierto.codigo} · Nivel {abierto.nivel} · {AREAS[abierto.area]} · {FASES[abierto.fase]}</span></div><button onClick={() => setSel(null)} aria-label="Cerrar">✕</button></div>
          <div className="chips" style={{ margin: '8px 0' }}><span className={'chip ' + (abierto.estado === 'validado' ? 'e-convocado' : 'e-prioritario')}>{abierto.estado}</span><span className="chip">origen: {abierto.origen === 'taxonomia_base' ? 'taxonomía base (borrador propio)' : 'grupo de trabajo'}</span>{(abierto.categorias_recomendadas || []).map((c) => <span key={c} className="chip">{SEL[c] || c}</span>)}</div>
          <p>{abierto.definicion}</p>
          {abierto.observables.length > 0 && <><h3>Comportamientos observables</h3><ul className="lista">{abierto.observables.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
          {abierto.errores.length > 0 && <><h3>Errores frecuentes</h3><ul className="lista">{abierto.errores.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
          {abierto.evaluacion && <><h3>Cómo se evalúa</h3><p style={{ margin: 0 }}>{abierto.evaluacion}</p></>}
          {abierto.ensenanza && <><h3>Cómo se enseña y se entrena</h3><p style={{ margin: 0 }}>{abierto.ensenanza}</p></>}
          <h3>Requiere (prerrequisitos directos)</h3>
          <div className="chips">{requiere.length ? requiere.map((c) => <button key={c.id} className="chip" onClick={() => setSel(c.id)}>{c.nombre}{d.grupo && <span onClick={(e) => { e.stopPropagation(); ejecuta(() => borrarRelacion(uid, abierto.id, c.id, 'requiere')) }}> ✕</span>}</button>) : <span className="muted">Ninguno</span>}</div>
          <h3>Habilita (se construye sobre este concepto)</h3>
          <div className="chips">{habilita.length ? habilita.map((c) => <button key={c.id} className="chip" onClick={() => setSel(c.id)}>{c.nombre}</button>) : <span className="muted">Ninguno</span>}</div>
          {otras.length > 0 && <><h3>Relacionados</h3><div className="chips">{otras.map((r) => { const o = porId[r.origen === abierto.id ? r.destino : r.origen]; return o && <button key={r.origen + r.destino + r.tipo} className="chip" onClick={() => setSel(o.id)}>{r.tipo.replace('_', ' ')}: {o.nombre}</button> })}</div></>}
          <h3>Ruta de aprendizaje ({ruta.length})</h3>
          {ruta.length ? <ol className="lista">{ruta.map((c) => <li key={c.id}><a style={{ cursor: 'pointer', textDecoration: 'underline' }} onClick={() => setSel(c.id)}>{c.nombre}</a> <span className="muted">· nivel {c.nivel}</span></li>)}</ol> : <p className="muted" style={{ margin: 0 }}>No tiene prerrequisitos: es un punto de partida.</p>}
          {abierto.fuentes && <p className="muted" style={{ marginTop: 10 }}>Fuente: {abierto.fuentes}</p>}
          <h3>Decisiones del grupo de trabajo</h3>
          {dec.length ? <ol className="lista">{dec.map((x, i) => <li key={i}><span className="chip">{x.estado}</span> <small className="muted">{x.quien} · {String(x.en).slice(0, 16).replace('T', ' ')}</small><div>{x.acta}</div></li>)}</ol> : <p className="muted" style={{ margin: 0 }}>Sin decisiones registradas: sigue siendo un borrador.</p>}
          {d.grupo && (
            <div className="form" style={{ marginTop: 12 }}>
              <div className="herr"><button onClick={() => abrirEditor(abierto)} disabled={abierto.estado === 'retirado'}>Editar ficha</button></div>
              <label>Relacionar con otro concepto
                <div className="herr" style={{ margin: 0 }}>
                  <select aria-label="Concepto de destino" value={rel.destino} onChange={(e) => setRel({ ...rel, destino: e.target.value })}><option value="">Elegir…</option>{cs.filter((c) => c.id !== abierto.id).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>
                  <select aria-label="Tipo de relación" value={rel.tipo} onChange={(e) => setRel({ ...rel, tipo: e.target.value })}><option value="requiere">requiere</option><option value="relacionado">relacionado</option><option value="variante_de">variante de</option><option value="habilita">habilita</option></select>
                  <button disabled={!rel.destino} onClick={() => ejecuta(() => crearRelacion(uid, abierto.id, rel.destino, rel.tipo))}>Añadir</button></div></label>
              <label>Acta de la decisión (mín. 10 caracteres)<textarea value={acta} onChange={(e) => setActa(e.target.value)} placeholder="Reunión, fecha y acuerdo" /></label>
              <div className="herr">{['validado', 'borrador', 'retirado'].map((e) => <button key={e} disabled={acta.trim().length < 10 || abierto.estado === e} className={e === 'validado' ? 's' : ''} onClick={() => ejecuta(async () => { await decidirConcepto(uid, abierto.id, e, acta); setActa('') })}>{e === 'validado' ? 'Validar' : e === 'borrador' ? 'Devolver a borrador' : 'Retirar'}</button>)}</div>
            </div>)}
        </aside>)}

      {ed && (
        <aside className="ficha" aria-label="Editor de concepto">
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>{ed.id ? 'Editar concepto' : 'Nuevo concepto'}</h2><button onClick={() => setEd(null)} aria-label="Cerrar">✕</button></div>
          <form className="form" onSubmit={guardar} style={{ marginTop: 10 }}>
            <div className="dos"><label>Código (MAYÚSCULAS, p. ej. TEC.PAS)<input value={ed.codigo} disabled={!!ed.id} required pattern="[A-Z0-9][A-Z0-9._\-]{1,30}" onChange={set('codigo')} /></label><label>Nombre<input value={ed.nombre} required minLength={2} maxLength={120} onChange={set('nombre')} /></label></div>
            <div className="dos"><label>Área<select value={ed.area} onChange={set('area')}>{Object.entries(AREAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label><label>Nivel (1-8)<select value={ed.nivel} onChange={set('nivel')}>{Object.entries(NIVELES).map(([k, v]) => <option key={k} value={k}>{k} · {v}</option>)}</select></label></div>
            <label>Fase del juego<select value={ed.fase} onChange={set('fase')}>{Object.entries(FASES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>Definición (10 a 1500 caracteres)<textarea value={ed.definicion} required minLength={10} maxLength={1500} onChange={set('definicion')} /></label>
            <label>Comportamientos observables (uno por línea)<textarea value={ed.observables} onChange={set('observables')} /></label>
            <label>Errores frecuentes (uno por línea)<textarea value={ed.errores} onChange={set('errores')} /></label>
            <label>Cómo se evalúa<textarea value={ed.evaluacion} maxLength={800} onChange={set('evaluacion')} /></label>
            <label>Cómo se enseña y se entrena<textarea value={ed.ensenanza} maxLength={800} onChange={set('ensenanza')} /></label>
            <label>Categorías recomendadas<div className="chips">{SELECCIONES.map(([id, n]) => <label key={id} className="chk" style={{ display: 'flex' }}><input type="checkbox" checked={ed.categorias.includes(id)} onChange={() => setEd({ ...ed, categorias: ed.categorias.includes(id) ? ed.categorias.filter((x) => x !== id) : [...ed.categorias, id] })} /> {n}</label>)}</div></label>
            <label>Fuentes<input value={ed.fuentes} maxLength={400} onChange={set('fuentes')} /></label>
            <button className="p" type="submit">Guardar</button>
            <p className="muted">Un concepto nuevo nace como borrador; solo cambia de estado con una decisión del grupo y su acta.</p>
          </form>
        </aside>)}
    </>
  )
}
