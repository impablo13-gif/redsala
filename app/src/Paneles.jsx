import { useCallback, useEffect, useMemo, useState } from 'react'
import MesCalendario from './MesCalendario.jsx'
import { tareaDeTexto } from './apuntes.js'
import { lineasHoy, pendientes, agruparPendientes, posponer } from './hoy.js'
import { Bloque, Barras } from './Graficos.jsx'
import { PanelPersonal } from './Posibilidades.jsx'
import { listarModelos, detalleModelo } from './db.js'
import { SELECCIONES, ESTADOS, TIPOS_EVENTO, resumenNacional, panelHoy, calendarioGeneral, permisosUsuario, resumenSemana, estadoAcuerdo, crearAcuerdo, posponerAcuerdo } from './db.js'

const SEL = Object.fromEntries(SELECCIONES), ETIQ = Object.fromEntries(ESTADOS), TEV = Object.fromEntries(TIPOS_EVENTO)
const COLOR = { u15: '#8b5cf6', u17: '#0ea5a4', u18: '#f2542d', u19: '#d99a00', u21: '#2f6fde', u23: '#5b2a86' }
const fh = (s) => (s ? String(s).slice(0, 16).replace('T', ' ') : '—')
const fd = (s) => (s ? String(s).slice(0, 10) : '—')
const dias = (s) => Math.ceil((new Date(s) - new Date()) / 86400000)

// ------------------------------------------------------------ Resumen federativo
export function Resumen({ uid, sel, setSel, ir }) {
  const [d, setD] = useState(null)
  useEffect(() => { resumenNacional(uid).then(setD).catch(() => setD({ jugadores: {}, convocatorias: {}, camps: {}, concs: {}, abiertas: {}, proximos: [], federativos: [], sinScouting: 0, revisionesVencidas: 0 })) }, [uid])
  if (!d) return <p className="muted">Cargando…</p>
  const prox = Object.fromEntries(d.proximos.map((p) => [p.sel, p]))
  const total = Object.values(d.jugadores).reduce((a, b) => a + b, 0)
  return (
    <>
      <h1>Resumen federativo</h1>
      <p className="sub">Visión global de la estructura nacional, sin entrar en cada selección. Cada profesional solo ve lo que su rol permite.</p>
      <div className="tarjeta resumen">
        <div className="cifra"><b>{total}</b><span>jugadores en selecciones</span></div>
        <div className="cifra"><b>{Object.values(d.camps).reduce((a, b) => a + b, 0)}</b><span>campeonatos abiertos</span></div>
        <div className="cifra"><b>{Object.values(d.concs).reduce((a, b) => a + b, 0)}</b><span>concentraciones previstas</span></div>
        <div className="cifra"><b>{Object.values(d.abiertas).reduce((a, b) => a + b, 0)}</b><span>incidencias abiertas</span></div>
        <div className="cifra"><b>{d.sinScouting}</b><span>sin ficha de scouting</span></div>
        <div className="cifra"><b>{d.revisionesVencidas}</b><span>revisiones vencidas</span></div>
      </div>
      <Bloque titulo="Jugadores por selección" fuente="pertenencia vigente de la temporada" n={total} ayuda="Pulsa una barra para abrir la plantilla de esa selección">
        <Barras datos={SELECCIONES.map(([id, n]) => ({ clave: id, etiqueta: n, valor: d.jugadores[id] || 0, color: COLOR[id] }))} total={total} onClick={(x) => { setSel(x.clave); ir('jug') }} />
      </Bloque>
      <div className="rejilla" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(280px,1fr))' }}>
        {SELECCIONES.map(([id, n]) => (
          <div key={id} className="tarjeta jug" style={{ borderTop: `4px solid ${COLOR[id]}` }} onClick={() => { setSel(id); ir('hoy') }}>
            <span className="muted" style={{ fontSize: 12, letterSpacing: '.1em' }}>SELECCIÓN</span>
            <b style={{ fontSize: 26, lineHeight: 1 }}>{n}</b>
            <span>{d.jugadores[id] || 0} jugadores · {d.convocatorias[id] || 0} convocatorias publicadas</span>
            <span>{d.camps[id] ? `${d.camps[id]} campeonato(s) abierto(s)` : 'Sin campeonato abierto'} · {d.concs[id] || 0} concentración(es)</span>
            <span className="muted">{prox[id] ? <>Próximo: <b>{prox[id].titulo}</b> · {fd(prox[id].inicio)} (en {dias(prox[id].inicio)} días)</> : 'Sin eventos próximos registrados'}</span>
            <div className="chips">{d.abiertas[id] ? <span className="chip p-alta">{d.abiertas[id]} incidencia(s) abierta(s)</span> : <span className="chip e-convocado">sin incidencias</span>}<span className="chip">{sel === id ? 'selección activa' : 'abrir'}</span></div>
          </div>))}
      </div>
      {d.federativos.length > 0 && <div className="tarjeta" style={{ marginTop: 14 }}><h2>Eventos federativos próximos</h2><ul className="lista">{d.federativos.map((e, i) => <li key={i}><b>{e.titulo}</b> <span className="muted">· {TEV[e.tipo]} · {fh(e.inicio)}</span></li>)}</ul></div>}
      <p className="muted" style={{ marginTop: 14 }}>Las categorías femeninas se podrán añadir como selecciones nuevas sin cambiar el sistema (todavía no hay ninguna creada en esta demo).</p>
    </>)
}

// ------------------------------------------------------------ Hoy (selección activa)
export function Hoy({ uid, sel, ir }) {
  const [d, setD] = useState(null)
  const [sem, setSem] = useState(null)
  const [aviso, setAviso] = useState('')
  const [tarea, setTarea] = useState('')
  const cargar = useCallback(() => Promise.all([panelHoy(uid, sel), resumenSemana(uid, sel).catch(() => null)]).then(([p, s]) => { setD(p); setSem(s) })
    .catch(() => { setD({ proximos: [], estados: [], jugadores: 0, convocatorias: [], campeonato: null, concentracion: null, incidencias: [], observaciones: [], revisiones: [], sesiones: 0 }); setSem(null) }), [uid, sel])
  useEffect(() => { cargar() }, [cargar])
  const hecho = async (id) => { setAviso(''); try { await estadoAcuerdo(uid, id, 'hecho'); await cargar() } catch (e) { setAviso('No se pudo marcar el acuerdo como hecho: tu rol no puede cambiarlo.'); await cargar() } }
  const pospone = async (x, hoy) => { setAviso(''); try { await posponerAcuerdo(uid, x.acuerdoId, posponer(x.fecha, hoy)); await cargar() } catch (e) { setAviso('No se pudo posponer el acuerdo: tu rol no puede cambiarlo.'); await cargar() } }
  const anadir = async (ev) => {
    ev.preventDefault()
    const t = tareaDeTexto(tarea)
    if (!t) return
    setAviso('')
    try { await crearAcuerdo(uid, { seleccion: sel, titulo: t.titulo, responsable_id: uid, vence: t.vence, origen: 'Apunte rápido' }); setTarea(''); await cargar() }
    catch (e) { setAviso(/row-level security|permission denied/.test(String(e?.message || e)) ? 'Tu rol no puede crear tareas en esta selección.' : String(e?.message || e)) }
  }
  if (!d) return <p className="muted">Cargando…</p>
  const n = SEL[sel]
  const hoy = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  const lineas = lineasHoy(d, sem, hoy)
  const grupos = agruparPendientes(pendientes(d, sem), hoy)
  const cifra = (valor, texto, ruta) => <button className="cifra" onClick={() => ir(ruta)}><b>{valor}</b><span>{texto}</span></button>
  return (
    <>
      <h1>Hoy · {n}</h1>
      <p className="sub">Lo que hay que hacer hoy en la selección activa y, debajo, el detalle.</p>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      <section className="tarjeta" aria-label="¿Qué hago hoy?" style={{ marginBottom: 12 }}>
        <h2 style={{ marginTop: 0 }}>¿Qué hago hoy?</h2>
        {lineas.length ? <ul className="lineas-hoy">{lineas.map((l) => <li key={l.clave}><button onClick={() => ir(l.ruta)}>{l.texto}<span aria-hidden="true">→</span></button></li>)}</ul> : <p className="muted" style={{ margin: 0 }}>Nada urgente hoy.</p>}
      </section>
      <form className="barra-tarea" onSubmit={anadir} aria-label="Apuntar una tarea">
        <input value={tarea} maxLength={120} onChange={(e) => setTarea(e.target.value)} placeholder="Apunta una tarea… (p. ej. «revisar vídeo del rival el viernes»)" aria-label="Apunta una tarea" />
        <button className="p" type="submit" disabled={!tarea.trim()}>Añadir</button>
      </form>
      <section className="tarjeta" aria-label="Pendientes" style={{ marginBottom: 12 }}>
        <h2 style={{ marginTop: 0 }}>Pendientes</h2>
        {grupos.length ? grupos.map(([k, etiqueta, xs]) => (
          <div key={k} className={'pend-grupo ' + k}><h3>{etiqueta} · {xs.length}</h3>
            <ul className="pend">{xs.map((x) => (
              <li key={x.clave}>
                {x.acuerdoId ? <input type="checkbox" aria-label={'Marcar como hecho: ' + x.titulo} onChange={() => hecho(x.acuerdoId)} /> : <span className="pend-punto" aria-hidden="true" />}
                <button className="enlace" onClick={() => ir(x.ruta)}>{x.titulo}</button> <span className="chip">{x.tipo}</span>
                <span className="muted">{x.fecha ? fd(x.fecha) : ''}{x.detalle ? (x.fecha ? ' · ' : '') + x.detalle : ''}</span>
                {x.acuerdoId && <button type="button" className="enlace" aria-label={'Posponer un día: ' + x.titulo} onClick={() => pospone(x, hoy)}>Posponer</button>}
              </li>))}</ul>
          </div>)) : <p className="muted" style={{ margin: 0 }}>Sin pendientes.</p>}
      </section>
      <PanelPersonal uid={uid} sel={sel} ir={ir} />
      <AvisoModelo uid={uid} sel={sel} d={d} ir={ir} />
      <div className="tarjeta resumen">
        {cifra(d.jugadores, 'jugadores', 'jug')}
        {cifra(d.convocatorias.length, 'convocatorias recientes', 'conv')}
        {cifra(d.incidencias.length, 'incidencias abiertas', 'conc')}
        {cifra(d.revisiones.length, 'revisiones programadas', 'agenda')}
        {cifra(d.sesiones, 'sesiones registradas', 'ses')}
      </div>
      <h2 style={{ margin: '18px 0 8px' }}>Detalle</h2>
      <div className="rejilla" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(320px,1fr))' }}>
        <div className="tarjeta"><h2>Próximos eventos</h2>{d.proximos.length ? <ul className="lista">{d.proximos.map((e) => <li key={e.id}><b>{e.titulo}</b><div className="muted">{TEV[e.tipo]} · {fh(e.inicio)} · {e.lugar || 'sin lugar'}</div></li>)}</ul> : <p className="muted">Sin eventos próximos.</p>}<button onClick={() => ir('cal')}>Ver calendario</button></div>
        <div className="tarjeta"><h2>Competición en curso</h2>
          {d.campeonato ? <p style={{ margin: 0 }}><b>{d.campeonato.nombre}</b><br /><span className="muted">{d.campeonato.estado} · {fd(d.campeonato.inicio)} → {fd(d.campeonato.fin)}</span></p> : <p className="muted">Sin campeonato abierto.</p>}
          {d.concentracion ? <p><b>{d.concentracion.titulo}</b><br /><span className="muted">{d.concentracion.estado} · {fd(d.concentracion.inicio)} → {fd(d.concentracion.fin)}</span></p> : <p className="muted">Sin concentración prevista.</p>}
          <div className="herr"><button onClick={() => ir('camp')}>Campeonatos</button><button onClick={() => ir('conc')}>Concentraciones</button></div></div>
        <div className="tarjeta"><h2>Convocatorias</h2>{d.convocatorias.length ? <ul className="lista">{d.convocatorias.map((c) => <li key={c.id}><b>{c.titulo}</b> <span className="chip">{c.tipo}</span> <span className="chip">{c.estado}</span> <span className="muted">{c.activos} jugadores</span></li>)}</ul> : <p className="muted">Sin convocatorias.</p>}<button onClick={() => ir('conv')}>Gestionar convocatorias</button></div>
        <div className="tarjeta"><h2>Seguimiento de jugadores</h2>{d.estados.length ? <div className="chips">{ESTADOS.map(([k, v]) => { const x = d.estados.find((e) => e.estado === k); return x ? <span key={k} className={'chip e-' + k}>{v} · {x.n}</span> : null })}</div> : <p className="muted">Sin estados de seguimiento visibles.</p>}
          <h3>Próximas revisiones</h3>{d.revisiones.length ? <ul className="lista">{d.revisiones.map((r, i) => <li key={i}>{r.jugador} <span className="muted">· {fd(r.fecha)}{new Date(r.fecha) < new Date() ? ' · vencida' : ''}</span></li>)}</ul> : <p className="muted">Ninguna programada.</p>}<button onClick={() => ir('base')}>Base nacional</button></div>
        <div className="tarjeta"><h2>Tareas pendientes</h2>{d.incidencias.length ? <ul className="lista">{d.incidencias.map((i, k) => <li key={k}>{i.descripcion} <span className="muted">· {i.origen} · {fd(i.fecha)}</span></li>)}</ul> : <p className="muted">Sin incidencias abiertas.</p>}</div>
        <div className="tarjeta"><h2>Últimas observaciones</h2>{d.observaciones.length ? <ul className="lista">{d.observaciones.map((o, i) => <li key={i}><b>{o.jugador}</b> <span className="muted">· {o.contexto} · {fd(o.fecha)}</span></li>)}</ul> : <p className="muted">Sin observaciones recientes.</p>}</div>
      </div>
    </>)
}

// ------------------------------------------------------------ Calendario general (lista y mes)
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export function CalendarioGeneral({ uid, sel, ir }) {
  const [ev, setEv] = useState(null)
  const [modo, setModo] = useState('mes')
  const [f, setF] = useState({ sel: '', tipo: '' })
  const hoy = new Date()
  const [m, setM] = useState({ a: hoy.getFullYear(), m: hoy.getMonth() })
  useEffect(() => { calendarioGeneral(uid).then(setEv).catch(() => setEv([])) }, [uid])
  const lista = useMemo(() => (ev || []).filter((e) => (!f.sel || e.sel === f.sel) && (!f.tipo || e.origen === f.tipo)), [ev, f])
  const ORIG = ['evento', 'concentración', 'campeonato', 'partido']
  const hoyISO = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`
  return (
    <>
      <h1>Calendario general</h1>
      <p className="sub">Eventos, concentraciones, campeonatos y partidos de todas las selecciones que puedes ver. Cada color es una selección.</p>
      <div className="herr">
        <button className={modo === 'mes' ? 'on' : ''} onClick={() => setModo('mes')}>Mes</button><button className={modo === 'lista' ? 'on' : ''} onClick={() => setModo('lista')}>Lista</button>
        <select value={f.sel} onChange={(e) => setF({ ...f, sel: e.target.value })} aria-label="Selección"><option value="">Todas las selecciones</option>{SELECCIONES.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>
        <select value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value })} aria-label="Tipo"><option value="">Todo</option>{ORIG.map((o) => <option key={o}>{o}</option>)}</select>
        {modo === 'mes' && <><span style={{ flex: 1 }} /><button onClick={() => setM(m.m === 0 ? { a: m.a - 1, m: 11 } : { a: m.a, m: m.m - 1 })}>‹</button><b style={{ minWidth: 130, textAlign: 'center' }}>{MESES[m.m]} {m.a}</b><button onClick={() => setM(m.m === 11 ? { a: m.a + 1, m: 0 } : { a: m.a, m: m.m + 1 })}>›</button></>}
      </div>
      {!ev ? <p className="muted">Cargando…</p> : modo === 'lista' ? (
        <div className="marco"><table><thead><tr><th>Inicio</th><th>Evento</th><th>Selección</th><th>Tipo</th></tr></thead><tbody>
          {lista.map((e) => <tr key={e.origen + e.id} style={{ cursor: 'default' }}><td>{fd(e.dia)}{e.fin && e.fin !== e.dia ? ' → ' + fd(e.fin) : ''}</td><td><b>{e.titulo}</b></td><td>{e.sel ? <span className="chip" style={{ background: COLOR[e.sel] + '22' }}>{SEL[e.sel]}</span> : <span className="chip">federativo</span>}</td><td>{e.origen}</td></tr>)}
          {!lista.length && <tr style={{ cursor: 'default' }}><td colSpan="4" className="muted">Sin eventos con esos filtros.</td></tr>}</tbody></table></div>
      ) : (
        <MesCalendario anio={m.a} mes={m.m} elementos={lista} colorDe={(e) => (e.sel ? COLOR[e.sel] : '#64748b')} hoy={hoyISO} />)}
      <p className="muted" style={{ marginTop: 10 }}>Para crear eventos de una selección usa su calendario (menú «Mi selección → Calendario»).</p>
    </>)
}

// ------------------------------------------------------------ Perfil y permisos
const TEXTO_PERMISO = { 'jugadores:editar': 'Editar jugadores y scouting', evaluar: 'Evaluar jugadores', 'evaluar:ver': 'Ver evaluaciones', 'calendario:editar': 'Calendario, concentraciones y campeonatos', convocar: 'Convocatorias', 'sesiones:editar': 'Sesiones y tareas', 'partidos:editar': 'Partidos, rivales y plan de partido', 'informes:editar': 'Informes', 'abp:editar': 'Proponer ABP', 'mdj:editar': 'Proponer opciones del modelo de juego' }
export function Perfil({ uid, usuario }) {
  const [d, setD] = useState(null)
  useEffect(() => { permisosUsuario(uid).then(setD).catch(() => setD(null)) }, [uid])
  return (
    <>
      <h1>Perfil y permisos</h1>
      <p className="sub">Quién eres en la plataforma y qué puedes hacer. Los permisos los hace cumplir la base de datos (en cada tabla), no la pantalla.</p>
      <div className="rejilla" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(320px,1fr))' }}>
        <div className="tarjeta"><h2>{usuario.nombre}</h2>
          {d?.perfil ? <ul className="lista" style={{ listStyle: 'none', paddingLeft: 0 }}>
            <li><b>Rol:</b> {usuario.rol}</li><li><b>Activo:</b> {d.perfil.activo ? 'sí' : 'no (sin acceso a datos)'}</li>
            <li><b>Administración:</b> {d.perfil.es_admin ? 'sí' : 'no'} · <b>Vista nacional:</b> {d.perfil.ve_global ? 'sí' : 'no'}</li>
            <li><b>Ramas:</b> {(d.perfil.ramas || []).join(', ')}</li>
            <li><b>Grupos de trabajo:</b> {d.grupos.length ? d.grupos.join(', ') : 'ninguno'}</li></ul> : <p className="muted">Sin perfil activo.</p>}
          <h3>Pertenencia a selecciones</h3>
          {d?.miembro.length ? <ul className="lista">{d.miembro.map((m, i) => <li key={i}><b>{SEL[m.seleccion_id] || m.seleccion_id}</b> · {m.rol_tecnico} <span className="muted">· {(m.permisos || []).length ? m.permisos.join(', ') : 'permisos de su función'}</span></li>)}</ul> : <p className="muted">No pertenece a ninguna selección (acceso nacional o sin acceso).</p>}
        </div>
        <div className="tarjeta"><h2>Catálogo de permisos</h2>
          <ul className="lista" style={{ listStyle: 'none', paddingLeft: 0 }}>{(d?.catalogo || []).map((p) => <li key={p}><code>{p}</code> <span className="muted">· {TEXTO_PERMISO[p] || ''}</span></li>)}</ul></div>
      </div>
      <div className="tarjeta" style={{ marginTop: 12 }}><h2>Permisos por función técnica</h2>
        <div className="marco"><table><thead><tr><th>Permiso</th>{(d?.roles || []).map(([r]) => <th key={r}>{r.replace('_', ' ')}</th>)}</tr></thead><tbody>
          {(d?.catalogo || []).map((p) => <tr key={p} style={{ cursor: 'default' }}><td>{TEXTO_PERMISO[p] || p}</td>{(d?.roles || []).map(([r, ps]) => <td key={r}>{(ps || []).includes(p) ? '✔' : '—'}</td>)}</tr>)}</tbody></table></div>
        <p className="muted">Además de la función, un permiso puede concederse a una persona concreta en su selección. El panel de administración para dar de alta profesionales y cambiar permisos está <b>pendiente</b>; hoy se hace por base de datos.</p></div>
    </>)
}

// Aviso antes de una concentración o un partido: principios, subprincipios y sistemas del modelo de juego que aún no tienen ninguna tarea enlazada.
// Solo avisa si hay un modelo (publicado o borrador) y un evento próximo; no hace suposiciones sobre qué hay que entrenar.
function AvisoModelo({ uid, sel, d, ir }) {
  const [m, setM] = useState(null)
  useEffect(() => {
    let vivo = true
    ;(async () => {
      try {
        const { filas } = await listarModelos(uid, sel)
        const mod = filas.find((x) => x.estado === 'publicado') || filas.find((x) => x.estado === 'borrador')
        if (!mod) { if (vivo) setM({ hay: false }); return }
        const x = await detalleModelo(uid, mod.id)
        const ent = x.elementos.filter((e) => ['principio', 'subprincipio', 'sistema'].includes(e.tipo))
        if (vivo) setM({ hay: true, total: ent.length, sin: ent.filter((e) => !(x.cobertura[e.id]?.tareas > 0)), estado: mod.estado })
      } catch (e) { if (vivo) setM({ hay: false }) }
    })()
    return () => { vivo = false }
  }, [uid, sel])
  const evento = d.concentracion ? { t: d.concentracion.titulo, f: d.concentracion.inicio } : (d.proximos.find((e) => e.tipo === 'partido' || e.tipo === 'concentracion') ? { t: d.proximos.find((e) => e.tipo === 'partido' || e.tipo === 'concentracion').titulo, f: d.proximos.find((e) => e.tipo === 'partido' || e.tipo === 'concentracion').inicio } : null)
  if (!m?.hay || !m.sin.length || !evento) return null
  const faltan = Math.ceil((new Date(evento.f) - new Date()) / 86400000)
  if (faltan < -1 || faltan > 30) return null
  return (
    <div className="aviso" role="note" style={{ borderLeftColor: 'var(--acento)' }}>
      <b>{m.sin.length} de {m.total} elementos del modelo de juego aún no tienen ninguna tarea enlazada</b> y «{evento.t}» es {faltan <= 0 ? 'hoy' : 'en ' + faltan + ' día(s)'}.
      <span className="muted"> {m.sin.slice(0, 4).map((e) => e.titulo).join(' · ')}{m.sin.length > 4 ? ' …' : ''}{m.estado === 'borrador' ? ' (modelo en borrador)' : ''}</span>
      <div className="herr" style={{ margin: '6px 0 0' }}><button onClick={() => ir('creador')}>Crear una tarea</button><button onClick={() => ir('mdj')}>Ver el modelo</button></div>
    </div>)
}
