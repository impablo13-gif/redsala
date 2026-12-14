// Constructor del modelo de juego: la plataforma da las herramientas; el contenido lo decide el cuerpo técnico.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  SELECCIONES, MOMENTOS, PUESTOS, FUENTES_DATO, listarModelos, detalleModelo, crearModelo, actualizarModelo, borrarModelo, crearElemento, actualizarElemento, borrarElemento,
  vincularTareaModelo, desvincularTareaModelo, publicarModelo, nuevaVersionModelo, derivarModelo, cargarEtapas, asignarEtapa, quitarEtapa,
} from './db.js'
import { ModeloJuego as Catalogo } from './Juego.jsx'
import { Indicador, Barras, Bloque } from './Graficos.jsx'
import { descargar } from './util.js'

const SEL = Object.fromEntries(SELECCIONES), MOM = Object.fromEntries(MOMENTOS), PUE = Object.fromEntries(PUESTOS), FUE = Object.fromEntries(FUENTES_DATO)
const TIPOS = { principio: 'Principio', subprincipio: 'Subprincipio', sistema: 'Sistema / estructura', rol: 'Rol por puesto', indicador: 'Indicador de seguimiento' }
const ESTADO = { borrador: 'Borrador', publicado: 'Publicado', archivado: 'Archivado' }
const fd = (s) => (s ? String(s).slice(0, 10) : '—')

function mensaje(e) {
  const m = String(e?.message || e)
  if (/datos de salud/.test(m)) return 'El texto parece contener datos de salud: RedSala no los almacena. Reformúlalo sin ellos.'
  if (/identidad/.test(m)) return 'Escribe la identidad del modelo antes de publicarlo.'
  if (/al menos un principio/.test(m)) return 'Añade al menos un principio antes de publicarlo.'
  if (/marco nacional publicado/.test(m)) return 'Todavía no hay un marco nacional publicado para esta temporada.'
  if (/asignar la etapa/.test(m)) return 'Administración debe asignar primero la etapa de esta selección (pestaña «Marco nacional»).'
  if (/solo administración/.test(m)) return 'Solo administración asigna la etapa de una selección.'
  if (/ya hay un borrador/.test(m)) return 'Ya hay un borrador de esta selección: termínalo o bórralo antes de crear otra versión.'
  if (/modelo_un_borrador|duplicate|unique/.test(m)) return 'Ya existe un borrador de esta selección.'
  if (/solo se edita el borrador|no se edita|archivado/.test(m)) return 'Ese modelo está publicado o archivado y no se edita: crea una versión nueva.'
  if (/row-level security|permission denied|no puedes/.test(m)) return 'Tu rol no permite esta acción sobre el modelo. Lo decide la base de datos, no la pantalla.'
  if (/principio del mismo modelo/.test(m)) return 'Un subprincipio debe colgar de un principio de este modelo.'
  if (/check/i.test(m)) return 'Algún valor no es válido: revisa que no falte el puesto (roles), la medida y la fuente (indicadores) o el principio (subprincipios).'
  return m
}

export default function Modelo({ uid, sel, ...resto }) {
  const [vista, setVista] = useState('modelo')
  return (
    <>
      <h1>Modelo de juego · {SEL[sel]}</h1>
      <div className="herr" role="tablist" aria-label="Secciones del modelo de juego">
        <button role="tab" aria-selected={vista === 'modelo'} className={vista === 'modelo' ? 'on' : ''} onClick={() => setVista('modelo')}>Mi modelo (constructor)</button>
        <button role="tab" aria-selected={vista === 'marco'} className={vista === 'marco' ? 'on' : ''} onClick={() => setVista('marco')}>Marco nacional (común)</button>
        <button role="tab" aria-selected={vista === 'catalogo'} className={vista === 'catalogo' ? 'on' : ''} onClick={() => setVista('catalogo')}>Catálogo de opciones</button>
      </div>
      {vista === 'modelo' ? <Constructor uid={uid} sel={sel} /> : vista === 'marco' ? <Constructor uid={uid} sel={sel} nacional /> : <Catalogo uid={uid} sel={sel} {...resto} sinTitulo />}
    </>)
}

function Constructor({ uid, sel, nacional = false }) {
  const [lista, setLista] = useState(null)
  const [mid, setMidEstado] = useState(null)
  const mref = useRef(null)   // el id vigente se lee de aquí para que una recarga en curso nunca pise la versión recién elegida
  const setMid = (id) => { mref.current = id; setMidEstado(id) }
  const [d, setD] = useState(null)
  const [aviso, setAviso] = useState('')
  const [nuevo, setNuevo] = useState(null)
  const [etapas, setEtapas] = useState({ etapas: [], asignadas: {}, admin: false })
  const [info, setInfo] = useState('')
  const ambitoSel = nacional ? null : sel

  const cargarLista = useCallback(async () => { try { setLista(await listarModelos(uid, ambitoSel)); setAviso('') } catch (e) { setLista({ puede: false, filas: [] }); setAviso(mensaje(e)) } }, [uid, ambitoSel])
  const cargarEt = useCallback(async () => { try { setEtapas(await cargarEtapas(uid)) } catch (e) { /* sin etapas */ } }, [uid])
  useEffect(() => { cargarEt() }, [cargarEt])
  useEffect(() => { setLista(null); setMid(null); setD(null); setInfo(''); cargarLista() }, [cargarLista])
  // Por defecto se abre el borrador (si lo hay) o, si no, el modelo publicado vigente.
  useEffect(() => { if (lista && !mid && lista.filas.length) setMid((lista.filas.find((x) => x.estado === 'borrador') || lista.filas.find((x) => x.estado === 'publicado') || lista.filas[0]).id) }, [lista, mid])
  const cargarDetalle = useCallback(async () => { const id = mref.current; if (id) { try { const x = await detalleModelo(uid, id); if (mref.current === id) setD(x) } catch (e) { setAviso(mensaje(e)) } } }, [uid, mid])
  useEffect(() => { setD(null); cargarDetalle() }, [cargarDetalle])
  const refresca = async () => { await cargarLista(); await cargarDetalle(); await cargarEt() }
  const ejecuta = async (fn) => { try { await fn(); setAviso(''); await refresca() } catch (e) { setAviso(mensaje(e)) } }

  if (!lista) return <p className="muted">Cargando…</p>
  const hayBorrador = lista.filas.some((x) => x.estado === 'borrador')
  return (
    <>
      {nacional ? <p className="sub"><b>Marco nacional:</b> el modelo de juego común a todas las selecciones. Lo mantiene el grupo de trabajo del modelo de juego (y administración). Cada elemento indica desde qué etapa se introduce; cada selección deriva de aquí su modelo con los contenidos y la complejidad que corresponden a su etapa, y lo adapta.</p> :
      <p className="sub">Construye el modelo de juego de la selección: identidad, principios por momento del juego, sistemas, roles por puesto e indicadores, y enlázalo con las tareas que lo entrenan. RedSala no trae ningún modelo impuesto: el contenido es de vuestro cuerpo técnico y grupo de trabajo.</p>}
      {info && <div className="aviso" role="status" style={{ borderLeftColor: 'var(--ok)' }}>{info}</div>}
      {nacional && <EtapasSelecciones uid={uid} etapas={etapas} refresca={cargarEt} />}
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      <div className="herr">
        {lista.filas.map((x) => <button key={x.id} className={mid === x.id ? 'on' : ''} onClick={() => setMid(x.id)}>v{x.version} · {ESTADO[x.estado]}{x.estado !== 'borrador' && x.publicado_en ? ' · ' + fd(x.publicado_en) : ''}</button>)}
        <span style={{ flex: 1 }} />
        {!nacional && lista.puede && !hayBorrador && lista.marco && <button className="p" onClick={() => ejecuta(async () => { const x = await derivarModelo(uid, sel); setMid(x.id); setInfo(`Modelo derivado del marco nacional v${lista.marco.version}: se copiaron ${x.copiados} elemento(s) y se omitieron ${x.omitidos} que corresponden a etapas posteriores. Adáptalo a tu selección y publícalo.`) })}>Crear a partir del marco nacional</button>}
        {lista.puede && !hayBorrador && !lista.filas.length && <button className={nacional || !lista.marco ? 'p' : ''} onClick={() => setNuevo({ titulo: '', identidad: '', estilo: '' })}>{nacional ? '+ Crear el marco nacional' : '+ Crear desde cero'}</button>}
        {lista.puede && !hayBorrador && lista.filas.length > 0 && d && d.modelo.estado !== 'borrador' && <button className="p" onClick={() => ejecuta(async () => { setMid(await nuevaVersionModelo(uid, d.modelo.id)) })}>Nueva versión a partir de v{d.modelo.version}</button>}
      </div>
      {nuevo && (
        <form className="tarjeta form" onSubmit={(ev) => { ev.preventDefault(); ejecuta(async () => { setMid(await crearModelo(uid, ambitoSel, nuevo)); setNuevo(null) }) }}>
          <h2>{nacional ? 'Nuevo marco nacional' : 'Nuevo modelo de juego'}</h2>
          <label>Título<input required minLength={3} maxLength={120} value={nuevo.titulo} onChange={(e) => setNuevo({ ...nuevo, titulo: e.target.value })} placeholder="Ej.: Modelo de juego U-18 2026-27" /></label>
          <label>Identidad: filosofía y señas propias<textarea maxLength={2000} value={nuevo.identidad} onChange={(e) => setNuevo({ ...nuevo, identidad: e.target.value })} /></label>
          <label>Estilo: cómo queremos jugar<textarea maxLength={1500} value={nuevo.estilo} onChange={(e) => setNuevo({ ...nuevo, estilo: e.target.value })} /></label>
          <div className="herr"><button className="p" type="submit">Crear borrador</button><button type="button" onClick={() => setNuevo(null)}>Cancelar</button></div>
        </form>)}
      {!lista.filas.length && !nuevo && (
        <div className="tarjeta"><p style={{ margin: 0 }}>{nacional ? 'Todavía no hay marco nacional en esta temporada.' : 'Esta selección todavía no tiene modelo de juego en esta temporada.'}{lista.puede ? (nacional ? ' Créalo con «+ Crear el marco nacional».' : (lista.marco ? ' Puedes derivarlo del marco nacional o crearlo desde cero.' : ' Créalo con «+ Crear desde cero» (todavía no hay marco nacional publicado).')) : ' Cuando se publique, aparecerá aquí.'}</p></div>)}
      {d && <Detalle key={d.modelo.id} uid={uid} sel={sel} nacional={nacional} etapas={etapas.etapas} marcoVersion={lista.filas.find((x) => x.id === d.modelo.id)?.marco_version} marcoActual={lista.marco} d={d} ejecuta={ejecuta} borrado={() => { setMid(null); setD(null) }} />}
    </>)
}

function Detalle({ uid, sel, nacional, etapas, marcoVersion, marcoActual, d, ejecuta, borrado }) {
  const { modelo: m, elementos, cobertura, vinculos } = d
  const edita = d.puede && m.estado === 'borrador'
  const [cab, setCab] = useState({ titulo: m.titulo, identidad: m.identidad || '', estilo: m.estilo || '', nota_version: m.nota_version || '' })
  const [form, setForm] = useState(null)        // elemento en alta o en edición
  const [pub, setPub] = useState(null)
  const [tareaSel, setTareaSel] = useState({})
  const hijos = (id) => elementos.filter((e) => e.padre_id === id)
  const principios = elementos.filter((e) => e.tipo === 'principio')
  const entrenables = elementos.filter((e) => ['principio', 'subprincipio', 'sistema'].includes(e.tipo))
  const sinEntrenar = nacional ? [] : entrenables.filter((e) => !(cobertura[e.id]?.tareas > 0))
  const ETA = Object.fromEntries(etapas.map((x) => [x.id, x.nombre]))
  const porMomento = useMemo(() => MOMENTOS.map(([k, t]) => ({ clave: k, etiqueta: t, valor: elementos.filter((e) => e.momento === k).length })).filter((x) => x.valor > 0), [elementos])
  const vincDe = (id) => vinculos.filter((v) => v.elemento_id === id)
  const guardaCab = () => ejecuta(() => actualizarModelo(uid, m.id, cab))

  const markdown = () => {
    const L = [`# ${m.titulo}`, `*${nacional ? 'Marco nacional del modelo de juego' : 'Modelo de juego · ' + SEL[sel]} · v${m.version} (${ESTADO[m.estado]})${m.publicado_en ? ' · publicado ' + fd(m.publicado_en) : ''}${m.acta_ref ? ' · ' + m.acta_ref : ''}*`, '', '## Identidad', m.identidad || '—', '', '## Estilo', m.estilo || '—', '']
    for (const [k, t] of MOMENTOS) {
      const es = elementos.filter((e) => e.momento === k); if (!es.length) continue
      L.push(`## ${t}`)
      for (const e of es.filter((x) => x.tipo !== 'subprincipio')) {
        L.push(`- **${e.titulo}** _(${TIPOS[e.tipo]}${e.puesto ? ' · ' + PUE[e.puesto] : ''})_${e.descripcion ? ': ' + e.descripcion : ''}`)
        if (e.tipo === 'indicador') L.push(`  - Cómo se observa: ${e.medida} (fuente: ${FUE[e.fuente_dato]})`)
        for (const h of hijos(e.id)) L.push(`  - ${h.titulo}${h.descripcion ? ': ' + h.descripcion : ''}`)
        const t2 = vincDe(e.id); if (t2.length) L.push(`  - Tareas: ${t2.map((v) => v.nombre).join('; ')}`)
      }
      L.push('')
    }
    if (m.nota_version) L.push('## Cambios respecto a la versión anterior', m.nota_version)
    descargar(L.join('\n'), `modelo_juego_${nacional ? 'marco' : sel}_v${m.version}.md`, 'text/markdown;charset=utf-8')
  }

  return (
    <>
      <div className="tarjeta resumen">
        <div className="cifra"><b>{principios.length}</b><span>principios</span></div>
        <div className="cifra"><b>{elementos.filter((e) => e.tipo === 'subprincipio').length}</b><span>subprincipios</span></div>
        <div className="cifra"><b>{elementos.filter((e) => e.tipo === 'sistema').length}</b><span>sistemas</span></div>
        <div className="cifra"><b>{elementos.filter((e) => e.tipo === 'rol').length}</b><span>roles</span></div>
        <div className="cifra"><b>{elementos.filter((e) => e.tipo === 'indicador').length}</b><span>indicadores</span></div>
        {!nacional && <div className="cifra" title="Principios, subprincipios y sistemas sin ninguna tarea enlazada"><b>{sinEntrenar.length}</b><span>sin entrenar todavía</span></div>}
      </div>

      <section className="tarjeta" aria-label="Datos generales del modelo">
        <div className="herr" style={{ margin: 0 }}>
          <span className={'chip ' + (m.estado === 'publicado' ? 'e-convocado' : m.estado === 'borrador' ? 'e-prioritario' : '')}>{ESTADO[m.estado]} · v{m.version}</span>
          {m.acta_ref && <span className="chip">{m.acta_ref}</span>}
          {m.marco_id && <span className="chip" title="Modelo derivado del marco nacional">Derivado del marco v{marcoVersion ?? '?'}</span>}
          {m.marco_id && marcoActual && marcoActual.id !== m.marco_id && <span className="chip p-media" title="Se ha publicado un marco más reciente">Hay un marco más reciente (v{marcoActual.version})</span>}
          <span style={{ flex: 1 }} />
          <button onClick={markdown}>Descargar documento</button><button onClick={() => window.print()}>Imprimir / PDF</button>
          {edita && <button className="p" onClick={() => setPub({ nota: m.nota_version || '', acta: '' })}>Publicar…</button>}
          {edita && <button onClick={() => window.confirm('¿Borrar este borrador y todo su contenido?') && ejecuta(async () => { await borrarModelo(uid, m.id); borrado() })}>Borrar borrador</button>}
        </div>
        {edita ? (
          <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
            <label>Título<input maxLength={120} value={cab.titulo} onChange={(e) => setCab({ ...cab, titulo: e.target.value })} onBlur={guardaCab} /></label>
            <label>Identidad: filosofía y señas propias<textarea maxLength={2000} rows={3} value={cab.identidad} onChange={(e) => setCab({ ...cab, identidad: e.target.value })} onBlur={guardaCab} /></label>
            <label>Estilo: cómo queremos jugar<textarea maxLength={1500} rows={3} value={cab.estilo} onChange={(e) => setCab({ ...cab, estilo: e.target.value })} onBlur={guardaCab} /></label>
            <label>Qué cambia respecto a la versión anterior (opcional)<textarea maxLength={600} rows={2} value={cab.nota_version} onChange={(e) => setCab({ ...cab, nota_version: e.target.value })} onBlur={guardaCab} /></label>
          </div>
        ) : (
          <div style={{ marginTop: 10 }}>
            <h2 style={{ marginBottom: 4 }}>{m.titulo}</h2>
            <p><b>Identidad.</b> {m.identidad || <span className="muted">—</span>}</p>
            <p><b>Estilo.</b> {m.estilo || <span className="muted">—</span>}</p>
            {m.nota_version && <p className="muted"><b>Cambios respecto a la versión anterior.</b> {m.nota_version}</p>}
            {d.puede && m.estado === 'publicado' && <p className="muted" style={{ marginBottom: 0 }}>Un modelo publicado no se edita. Para cambiarlo, crea una versión nueva: la actual queda archivada como historial.</p>}
          </div>)}
      </section>

      {pub && (
        <form className="tarjeta form" onSubmit={(ev) => { ev.preventDefault(); ejecuta(async () => { await publicarModelo(uid, m.id, pub.nota, pub.acta); setPub(null) }) }}>
          <h2>Publicar la versión {m.version}</h2>
          <p className="muted" style={{ margin: 0 }}>Al publicar, el cuerpo técnico lo ve en solo lectura y la versión publicada anterior pasa a archivada. Tras publicar no se puede editar.</p>
          <label>Qué cambia respecto a la anterior<textarea maxLength={600} value={pub.nota} onChange={(e) => setPub({ ...pub, nota: e.target.value })} /></label>
          <label>Referencia al acta del grupo de trabajo (opcional)<input maxLength={120} value={pub.acta} onChange={(e) => setPub({ ...pub, acta: e.target.value })} /></label>
          <div className="herr"><button className="p" type="submit">Publicar</button><button type="button" onClick={() => setPub(null)}>Cancelar</button></div>
        </form>)}

      {porMomento.length > 0 && <Bloque titulo="Contenido por momento del juego" fuente="elementos de esta versión del modelo" n={elementos.length} ayuda="Cuántos elementos has definido en cada momento"><Barras datos={porMomento} total={elementos.length} /></Bloque>}

      {MOMENTOS.map(([k, titulo]) => {
        const es = elementos.filter((e) => e.momento === k && e.tipo !== 'subprincipio')
        if (!es.length && !(edita)) return null
        return (
          <section key={k} aria-label={titulo}>
            <div className="grupo">{titulo} <span className="chip">{elementos.filter((e) => e.momento === k).length}</span>
              {edita && <button style={{ marginLeft: 10 }} onClick={() => setForm({ nuevo: true, tipo: 'principio', momento: k, titulo: '', descripcion: '', etapa_desde: '' })}>+ Añadir</button>}</div>
            {!es.length && <p className="muted" style={{ margin: '0 0 8px' }}>Sin elementos definidos en este momento.</p>}
            <div className="rejilla">
              {es.map((e) => <Tarjeta key={e.id} e={e} hijos={hijos(e.id)} cobertura={cobertura} vincDe={vincDe} edita={edita} nacional={nacional} ETA={ETA} puedeVincular={!nacional && d.puede && m.estado !== 'archivado'} tareas={d.tareas} tareaSel={tareaSel} setTareaSel={setTareaSel}
                onEditar={(x) => setForm({ ...x })} onBorrar={(x) => window.confirm(`¿Borrar «${x.titulo}»${hijos(x.id).length ? ' y sus subprincipios' : ''}?`) && ejecuta(() => borrarElemento(uid, x.id))}
                onSub={(p) => setForm({ nuevo: true, tipo: 'subprincipio', momento: p.momento, padre_id: p.id, titulo: '', descripcion: '' })}
                vincula={(el, t) => ejecuta(() => vincularTareaModelo(uid, el, t))} desvincula={(el, t) => ejecuta(() => desvincularTareaModelo(uid, el, t))} />)}
            </div>
          </section>)
      })}

      {form && <FormElemento nacional={nacional} etapas={etapas} form={form} setForm={setForm} principios={principios} opciones={d.opciones} cancelar={() => setForm(null)}
        guardar={() => ejecuta(async () => { form.nuevo ? await crearElemento(uid, m.id, form) : await actualizarElemento(uid, form.id, form); setForm(null) })} />}
      <p className="muted" style={{ marginTop: 12 }}>Los indicadores deben poder calcularse con datos registrados. Hoy las estadísticas de partido guardan partidos, minutos, goles, asistencias y faltas; lo demás se registra como observación o vídeo. El modelo describe funciones, no personas.</p>
    </>)
}

function Tarjeta({ e, hijos, cobertura, vincDe, edita, nacional, ETA, puedeVincular, tareas, tareaSel, setTareaSel, onEditar, onBorrar, onSub, vincula, desvincula }) {
    const Fila = ({ x, sub }) => {
    const c = cobertura[x.id], vs = vincDe(x.id), ent = !nacional && ['principio', 'subprincipio', 'sistema'].includes(x.tipo)
    return (
      <div style={{ display: 'grid', gap: 5, ...(sub ? { marginLeft: 12, paddingLeft: 10, borderLeft: '3px solid var(--line)' } : {}) }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}><b>{x.titulo}</b><span className="chip">{TIPOS[x.tipo]}{x.puesto ? ' · ' + PUE[x.puesto] : ''}</span></div>
        {x.etapa_desde && <span className="chip" style={{ justifySelf: 'start' }} title="Se introduce desde esta etapa">desde {ETA[x.etapa_desde] || x.etapa_desde}</span>}
        {x.descripcion && <span style={{ fontSize: 13.5 }}>{x.descripcion}</span>}
        {x.tipo === 'indicador' && <span style={{ fontSize: 13 }}>Cómo se observa: {x.medida} <span className="chip">{FUE[x.fuente_dato]}</span></span>}
        {x.opcion_id && <span className="muted" style={{ fontSize: 12 }}>Apoyado en una opción del catálogo</span>}
        {ent && (
          <div className="chips">
            {c?.tareas > 0 ? <span className="chip e-convocado">{c.tareas} tarea(s) · {c.sesiones} sesión(es)</span> : <span className="chip p-media" title="Ninguna tarea enlazada">sin entrenar todavía</span>}
            {vs.map((v) => <span key={v.tarea_id} className="chip">{v.nombre}{puedeVincular && <button aria-label={`Quitar la tarea ${v.nombre}`} style={{ border: 0, background: 'transparent', padding: '0 0 0 4px', minHeight: 0 }} onClick={() => desvincula(x.id, v.tarea_id)}>×</button>}</span>)}
          </div>)}
        {ent && puedeVincular && (
          <div className="herr" style={{ margin: 0 }}>
            <select aria-label={`Enlazar una tarea a ${x.titulo}`} value={tareaSel[x.id] || ''} onChange={(ev) => setTareaSel({ ...tareaSel, [x.id]: ev.target.value })}><option value="">Enlazar una tarea…</option>{tareas.filter((t) => !vs.some((v) => v.tarea_id === t.id)).map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}</select>
            <button disabled={!tareaSel[x.id]} onClick={() => { vincula(x.id, tareaSel[x.id]); setTareaSel({ ...tareaSel, [x.id]: '' }) }}>Enlazar</button>
          </div>)}
        {edita && <div className="herr" style={{ margin: 0 }}><button onClick={() => onEditar(x)}>Editar</button><button onClick={() => onBorrar(x)}>Borrar</button>{x.tipo === 'principio' && <button onClick={() => onSub(x)}>+ Subprincipio</button>}</div>}
      </div>)
  }
  return <div className="tarjeta" style={{ display: 'grid', gap: 10 }}><Fila x={e} />{hijos.map((h) => <Fila key={h.id} x={h} sub />)}</div>
}

function FormElemento({ nacional, etapas, form, setForm, principios, opciones, guardar, cancelar }) {
  const f = form, set = (k) => (ev) => setForm({ ...f, [k]: ev.target.value })
  return (
    <aside className="ficha" aria-label={f.nuevo ? 'Nuevo elemento del modelo' : 'Editar elemento del modelo'} style={{ width: 'min(620px,100%)' }}>
      <form className="form" onSubmit={(ev) => { ev.preventDefault(); guardar() }}>
        <h2>{f.nuevo ? 'Nuevo elemento' : 'Editar elemento'}</h2>
        <div className="dos">
          <label>Tipo<select value={f.tipo} onChange={set('tipo')} disabled={!f.nuevo}>{Object.entries(TIPOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Momento del juego<select value={f.momento} onChange={set('momento')}>{MOMENTOS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        </div>
        {f.tipo === 'subprincipio' && f.nuevo && <label>Cuelga del principio<select required value={f.padre_id || ''} onChange={set('padre_id')}><option value="">Elige un principio…</option>{principios.map((p) => <option key={p.id} value={p.id}>{p.titulo}</option>)}</select></label>}
        <label>Título<input required minLength={3} maxLength={120} value={f.titulo} onChange={set('titulo')} autoFocus /></label>
        <label>Descripción: qué significa y cómo se concreta<textarea maxLength={800} rows={3} value={f.descripcion || ''} onChange={set('descripcion')} /></label>
        {f.tipo === 'rol' && <label>Puesto<select required value={f.puesto || ''} onChange={set('puesto')}><option value="">Elige un puesto…</option>{PUESTOS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
        {f.tipo === 'indicador' && <div className="dos">
          <label>Cómo se observa o calcula<input required maxLength={400} value={f.medida || ''} onChange={set('medida')} /></label>
          <label>Fuente del dato<select required value={f.fuente_dato || ''} onChange={set('fuente_dato')}><option value="">Elige…</option>{FUENTES_DATO.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label></div>}
        {nacional && <label>Se introduce desde la etapa (vacío = todas)<select value={f.etapa_desde || ''} onChange={set('etapa_desde')}><option value="">Todas las etapas</option>{etapas.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>}
        <label>Opción del catálogo en la que se apoya (opcional)<select value={f.opcion_id || ''} onChange={set('opcion_id')}><option value="">Ninguna</option>{opciones.map((o) => <option key={o.id} value={o.id}>{o.titulo}</option>)}</select></label>
        <div className="herr"><button className="p" type="submit">Guardar</button><button type="button" onClick={cancelar}>Cancelar</button></div>
      </form>
    </aside>)
}

// Etapa de cada selección: la asigna administración (no viene en los apuntes); el resto la consulta.
function EtapasSelecciones({ uid, etapas, refresca }) {
  const [aviso, setAviso] = useState('')
  const ejecuta = async (fn) => { try { await fn(); setAviso(''); await refresca() } catch (e) { setAviso(mensaje(e)) } }
  return (
    <details className="tarjeta" open={false} style={{ marginBottom: 12 }}>
      <summary><b>Etapa de cada selección</b> <span className="muted">· decide qué parte del marco recibe cada una</span></summary>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      <p className="muted">La correspondencia entre categorías y etapas no viene en los apuntes: la fija y valida administración. Mientras una selección no tenga etapa, no puede derivar su modelo del marco.</p>
      <table><thead><tr><th>Selección</th><th>Etapa</th></tr></thead><tbody>
        {SELECCIONES.map(([id, n]) => <tr key={id} style={{ cursor: 'default' }}><td><b>{n}</b></td><td>
          {etapas.admin
            ? <select aria-label={'Etapa de ' + n} value={etapas.asignadas[id]?.etapa_id || ''} onChange={(ev) => ejecuta(() => ev.target.value ? asignarEtapa(uid, id, ev.target.value) : quitarEtapa(uid, id))}><option value="">Sin asignar</option>{etapas.etapas.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select>
            : (etapas.etapas.find((x) => x.id === etapas.asignadas[id]?.etapa_id)?.nombre || <span className="muted">Sin asignar</span>)}
        </td></tr>)}
      </tbody></table>
    </details>)
}
