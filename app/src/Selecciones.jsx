import Decision from './Decision.jsx'
import { MotivosConvocatoria } from './Defensa.jsx'
import { useCallback, useEffect, useState } from 'react'
import {
  SELECCIONES, TIPOS_EVENTO, TIPOS_CONVOCATORIA, ESTADOS_CONVOCADO, panelSeleccion, crearEvento, detalleConvocatoria, crearConvocatoria, anadirConvocado, estadoConvocado,
  quitarConvocado, notaConvocado, publicarConvocatoria, cerrarConvocatoria, derivarConvocatoria, dorsalesSeleccion, asignarDorsal,
} from './db.js'

const TEV = Object.fromEntries(TIPOS_EVENTO), TCO = Object.fromEntries(TIPOS_CONVOCATORIA), ECO = Object.fromEntries(ESTADOS_CONVOCADO)
const ROL = { seleccionador: 'Seleccionador', ayudante: 'Ayudante', preparador_fisico: 'Preparador físico', analista: 'Analista', colaborador: 'Colaborador' }
const fh = (s) => (s ? String(s).slice(0, 16).replace('T', ' ') : '—')
const SEL = Object.fromEntries(SELECCIONES)
const fd = (s) => (s ? String(s).slice(0, 10) : '—')
const edad = (nac) => Math.floor((Date.now() - new Date(nac)) / 31557600000)

function mensaje(e) {
  const m = String(e?.message || e)
  if (/row-level security|permission denied|sin permiso/.test(m)) return 'Tu rol no permite esta acción en esta selección. Lo decide la base de datos, no la pantalla.'
  if (/datos de salud/.test(m)) return 'El texto parece contener datos de salud: RedSala no los almacena. Reformúlalo sin ellos.'
  if (/pertenencia vigente/.test(m)) return 'El jugador no tiene pertenencia vigente en esa selección.'
  if (/al menos un jugador/.test(m)) return 'Una convocatoria publicada necesita al menos un jugador.'
  if (/cerrada no se modifica/.test(m)) return 'La convocatoria está cerrada y no se modifica.'
  if (/no se elimina a nadie/.test(m)) return 'En una convocatoria publicada no se elimina a nadie: cambia su estado a «baja».'
  if (/dorsal/i.test(m) && /duplicate|unique|único/i.test(m)) return 'Ese dorsal ya lo lleva otro jugador de la selección.'
  if (/duplicate|primary/.test(m)) return 'Ese jugador ya está en la lista.'
  if (/check/i.test(m)) return 'Algún valor no es válido (título de 3 a 120 caracteres).'
  return m
}
const TABS = [['panel', 'Panel'], ['conv', 'Convocatorias'], ['cal', 'Calendario'], ['equipo', 'Cuerpo técnico'], ['jug', 'Jugadores']]

export default function Selecciones({ uid, usuario, sel, tab: tabInicial = 'panel', titulo, subtitulo }) {
  const [tab, setTab] = useState(tabInicial)
  const [d, setD] = useState(null)
  const [aviso, setAviso] = useState('')
  const [abierta, setAbierta] = useState(null)
  const cargar = useCallback(async () => { try { setD(await panelSeleccion(uid, sel)); setAviso('') } catch (e) { setD({ equipo: [], jugadores: [], eventos: [], convocatorias: [] }); setAviso(mensaje(e)) } }, [uid, sel])
  useEffect(() => { setD(null); setAbierta(null); cargar() }, [cargar])
  const ejecuta = async (fn) => { try { await fn(); setAviso(''); await cargar() } catch (e) { setAviso(mensaje(e)) } }
  const prox = (d?.eventos || []).filter((e) => new Date(e.inicio) >= new Date()).slice(0, 4)

  return (
    <>
      <h1>{titulo || 'Selecciones'}</h1>
      <p className="sub">{subtitulo || 'Cada selección tiene su espacio de trabajo: panel, convocatorias, calendario, cuerpo técnico y jugadores, conectados con la base nacional.'}</p>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      {!titulo && <div className="pestanas">{TABS.map(([k, t]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{t}</button>)}</div>}
      {!d ? <p className="muted">Cargando…</p> : (
        <>
          {tab === 'panel' && (
            <div className="rejilla">
              <div className="tarjeta"><h2>{SELECCIONES.find((s) => s[0] === sel)[1]}</h2>
                <div className="resumen" style={{ marginBottom: 0 }}><div className="cifra"><b>{d.jugadores.length}</b><span>jugadores visibles</span></div><div className="cifra"><b>{d.equipo.length}</b><span>en el cuerpo técnico</span></div><div className="cifra"><b>{d.convocatorias.length}</b><span>convocatorias</span></div></div>
                {!d.jugadores.length && <p className="muted">Este usuario no ve jugadores de esta selección.</p>}</div>
              <div className="tarjeta"><h2>Próximos eventos</h2>{prox.length ? <ul className="lista">{prox.map((e) => <li key={e.id}><b>{e.titulo}</b><div className="muted">{TEV[e.tipo]} · {fh(e.inicio)} · {e.lugar || 'sin lugar'}</div></li>)}</ul> : <p className="muted">Sin eventos próximos.</p>}</div>
              <div className="tarjeta"><h2>Últimas convocatorias</h2>{d.convocatorias.length ? <ul className="lista">{d.convocatorias.slice(0, 3).map((c) => <li key={c.id}><a style={{ cursor: 'pointer', textDecoration: 'underline' }} onClick={() => { setTab('conv'); setAbierta(c.id) }}>{c.titulo}</a><div className="muted">{TCO[c.tipo]} · {c.estado} · {c.activos} jugadores</div></li>)}</ul> : <p className="muted">Sin convocatorias.</p>}</div>
            </div>)}
          {tab === 'conv' && <Convocatorias uid={uid} sel={sel} d={d} abierta={abierta} setAbierta={setAbierta} ejecuta={ejecuta} setAviso={setAviso} />}
          {tab === 'cal' && <Calendario uid={uid} sel={sel} d={d} ejecuta={ejecuta} />}
          {tab === 'equipo' && (
            <div className="marco"><table><thead><tr><th>Profesional</th><th>Función</th><th>Permisos</th></tr></thead><tbody>
              {d.equipo.map((m) => <tr key={m.usuario_id} style={{ cursor: 'default' }}><td><b>{m.nombre}</b></td><td>{ROL[m.rol_tecnico] || m.rol_tecnico}</td><td className="muted" style={{ whiteSpace: 'normal' }}>{(m.permisos || []).length ? m.permisos.join(', ') : 'por defecto de su función'}</td></tr>)}
              {!d.equipo.length && <tr style={{ cursor: 'default' }}><td colSpan="3" className="muted">Sin cuerpo técnico visible para este usuario.</td></tr>}</tbody></table>
              <p className="muted" style={{ padding: '0 12px' }}>El alta, la baja y el cambio de permisos de profesionales se hará desde el panel de administración (pendiente).</p></div>)}
          {tab === 'jug' && <Plantilla uid={uid} sel={sel} d={d} ejecuta={ejecuta} />}
        </>)}
    </>)
}

function Calendario({ uid, sel, d, ejecuta }) {
  const [e, setE] = useState({ tipo: 'concentracion', titulo: '', inicio: '', fin: '', lugar: '' })
  return (
    <>
      <form className="tarjeta form" onSubmit={(ev) => { ev.preventDefault(); ejecuta(async () => { await crearEvento(uid, { ...e, seleccion: sel }); setE({ ...e, titulo: '', lugar: '' }) }) }}>
        <h2>Nuevo evento</h2>
        <div className="dos"><label>Tipo<select value={e.tipo} onChange={(x) => setE({ ...e, tipo: x.target.value })}>{TIPOS_EVENTO.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label><label>Título<input required minLength={3} value={e.titulo} onChange={(x) => setE({ ...e, titulo: x.target.value })} /></label></div>
        <div className="dos"><label>Inicio<input type="datetime-local" required value={e.inicio} onChange={(x) => setE({ ...e, inicio: x.target.value })} /></label><label>Fin<input type="datetime-local" value={e.fin} onChange={(x) => setE({ ...e, fin: x.target.value })} /></label></div>
        <label>Lugar<input value={e.lugar} onChange={(x) => setE({ ...e, lugar: x.target.value })} /></label>
        <button className="p" type="submit">Añadir al calendario</button>
      </form>
      <div className="marco" style={{ marginTop: 12 }}><table><thead><tr><th>Inicio</th><th>Evento</th><th>Tipo</th><th>Lugar</th></tr></thead><tbody>
        {d.eventos.map((v) => <tr key={v.id} style={{ cursor: 'default' }}><td>{fh(v.inicio)}</td><td><b>{v.titulo}</b>{!v.seleccion_id && <span className="chip"> federativo</span>}</td><td>{TEV[v.tipo]}</td><td>{v.lugar || '—'}</td></tr>)}
        {!d.eventos.length && <tr style={{ cursor: 'default' }}><td colSpan="4" className="muted">Sin eventos.</td></tr>}</tbody></table></div>
    </>)
}

function Convocatorias({ uid, sel, d, abierta, setAbierta, ejecuta, setAviso }) {
  const [n, setN] = useState({ titulo: '', tipo: 'preseleccion', evento_id: '', notas: '' })
  const [det, setDet] = useState({ convocados: [], cambios: [] })
  const [nuevoJ, setNuevoJ] = useState('')
  const c = d.convocatorias.find((x) => x.id === abierta)
  const recargaDet = useCallback(async () => { if (abierta) { try { setDet(await detalleConvocatoria(uid, abierta)) } catch (e) { setAviso(mensaje(e)) } } else setDet({ convocados: [], cambios: [] }) }, [uid, abierta, setAviso])
  useEffect(() => { recargaDet() }, [recargaDet, d])
  const editable = c && c.estado !== 'cerrada'
  const libres = d.jugadores.filter((j) => !det.convocados.some((x) => x.jugador_id === j.id))
  const accion = (fn) => ejecuta(fn)
  // Texto para enviar la convocatoria por el canal que use el cuerpo técnico (RedSala no envía nada). Solo los convocados (no las bajas).
  const comunicar = async () => {
    const lista = det.convocados.filter((x) => !['baja', 'no_disponible', 'ausente'].includes(x.estado))
    if (!lista.length) { setAviso('No hay jugadores convocados que incluir.'); return }
    if (!window.confirm('Vas a copiar al portapapeles los nombres de ' + lista.length + ' jugador(es), que pueden ser menores, para enviarlos FUERA de RedSala. Hazlo solo por canales autorizados por la federación y con el consentimiento que corresponda. RedSala no controla ni registra adónde se envía. ¿Copiar?')) return
    const txt = ['CONVOCATORIA · ' + (SEL[sel] || sel) + ' · ' + c.titulo, c.evento ? 'Evento: ' + c.evento + (c.inicio ? ' (' + fd(c.inicio) + ')' : '') : '', '', 'Convocados (' + lista.length + '):', ...lista.map((x) => '- ' + x.apellidos + ', ' + x.nombre + (x.demarcacion_principal ? ' (' + x.demarcacion_principal + ')' : '')), c.notas ? '\n' + c.notas : ''].filter((l, i) => l !== '' || i > 0).join('\n')
    try { await navigator.clipboard.writeText(txt); setAviso('Texto copiado. Pégalo en el canal autorizado.') } catch (e) { setAviso('No se pudo copiar automáticamente: ' + e.message) }
  }

  return (
    <>
      <form className="tarjeta form" onSubmit={(ev) => { ev.preventDefault(); ejecuta(async () => { const id = await crearConvocatoria(uid, { ...n, seleccion: sel }); setAbierta(id); setN({ ...n, titulo: '', notas: '' }) }) }}>
        <h2>Nueva convocatoria</h2>
        <div className="dos"><label>Título<input required minLength={3} maxLength={120} value={n.titulo} onChange={(e) => setN({ ...n, titulo: e.target.value })} /></label><label>Tipo de lista<select value={n.tipo} onChange={(e) => setN({ ...n, tipo: e.target.value })}>{TIPOS_CONVOCATORIA.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label></div>
        <label>Evento asociado (opcional)<select value={n.evento_id} onChange={(e) => setN({ ...n, evento_id: e.target.value })}><option value="">Ninguno</option>{d.eventos.map((v) => <option key={v.id} value={v.id}>{v.titulo} · {fd(v.inicio)}</option>)}</select></label>
        <label>Observaciones<textarea maxLength={600} value={n.notas} onChange={(e) => setN({ ...n, notas: e.target.value })} /></label>
        <button className="p" type="submit">Crear como borrador</button>
      </form>

      <div className="marco" style={{ marginTop: 12 }}><table><thead><tr><th>Convocatoria</th><th>Tipo</th><th>Estado</th><th>Evento</th><th>Jugadores</th></tr></thead><tbody>
        {d.convocatorias.map((x) => <tr key={x.id} className={x.id === abierta ? 'activa' : ''} onClick={() => setAbierta(x.id === abierta ? null : x.id)}><td><b>{x.titulo}</b></td><td>{TCO[x.tipo]}</td>
          <td><span className={'chip ' + (x.estado === 'publicada' ? 'e-convocado' : x.estado === 'cerrada' ? 'p-baja' : 'e-prioritario')}>{x.estado}</span></td><td>{x.evento || '—'}</td><td>{x.activos}{x.total !== x.activos ? ` (+${x.total - x.activos} bajas)` : ''}</td></tr>)}
        {!d.convocatorias.length && <tr style={{ cursor: 'default' }}><td colSpan="5" className="muted">Sin convocatorias visibles.</td></tr>}</tbody></table></div>

      {c && (
        <div className="tarjeta" style={{ marginTop: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}><h2>{c.titulo} <span className="chip">{TCO[c.tipo]}</span> <span className="chip">{c.estado}</span></h2>
            <div className="herr" style={{ margin: 0 }}>
              {c.estado !== 'borrador' && <button onClick={comunicar}>Copiar texto para comunicar</button>}
              {c.estado === 'borrador' && <button className="s" onClick={() => accion(() => publicarConvocatoria(uid, c.id))}>Publicar</button>}
              {c.estado === 'publicada' && <button className="s" onClick={() => window.confirm('Al cerrar, la convocatoria no se podrá modificar. ¿Cerrar?') && accion(() => cerrarConvocatoria(uid, c.id))}>Cerrar</button>}
              {c.estado !== 'borrador' && c.tipo === 'preseleccion' && <button onClick={() => accion(async () => setAbierta(await derivarConvocatoria(uid, c.id, 'ampliada')))}>Derivar lista ampliada</button>}
              {c.estado !== 'borrador' && c.tipo !== 'definitiva' && <button onClick={() => accion(async () => setAbierta(await derivarConvocatoria(uid, c.id, 'definitiva')))}>Derivar lista definitiva</button>}
            </div></div>
          {c.notas && <p className="muted">{c.notas}</p>}
          {editable && (
            <div className="herr"><select value={nuevoJ} onChange={(e) => setNuevoJ(e.target.value)} aria-label="Añadir jugador"><option value="">Añadir jugador…</option>{libres.map((j) => <option key={j.id} value={j.id}>{j.nombre} {j.apellidos} · {j.demarcacion_principal}</option>)}</select>
              <button disabled={!nuevoJ} onClick={() => accion(async () => { await anadirConvocado(uid, c.id, nuevoJ); setNuevoJ('') })}>Añadir</button></div>)}
          <Decision uid={uid} sel={sel} convocados={det.convocados} editable={editable} cid={c.id} accion={accion} />
          <MotivosConvocatoria key={c.id + c.estado} uid={uid} cid={c.id} estado={c.estado} convocados={det.convocados} />
          <div className="marco"><table><thead><tr><th>Jugador</th><th>Posición</th><th>Estado</th><th>Justificación</th><th></th></tr></thead><tbody>
            {det.convocados.map((x) => <FilaConvocado key={x.jugador_id} x={x} editable={editable} borrador={c.estado === 'borrador'} cid={c.id} uid={uid} accion={accion} />)}
            {!det.convocados.length && <tr style={{ cursor: 'default' }}><td colSpan="5" className="muted">Lista vacía.</td></tr>}</tbody></table></div>
          <h3>Historial de cambios</h3>
          {det.cambios.length ? <ol className="lista">{det.cambios.map((h, i) => <li key={i}><b>{h.jugador || 'jugador'}</b>: {h.accion === 'alta' ? `alta como ${ECO[h.estado_nuevo]}` : h.accion === 'quitado' ? 'quitado de la lista' : `${ECO[h.estado_anterior]} → ${ECO[h.estado_nuevo]}`} <small className="muted">· {h.quien || '—'} · {fh(h.en)}</small></li>)}</ol> : <p className="muted">Sin cambios registrados.</p>}
          <p className="muted">La decisión deportiva es del cuerpo técnico; la plataforma solo registra. Una convocatoria cerrada no se modifica.</p>
        </div>)}
    </>)
}

function FilaConvocado({ x, editable, borrador, cid, uid, accion }) {
  const [nota, setNota] = useState(x.nota || '')
  return (
    <tr style={{ cursor: 'default' }}><td><b>{x.nombre} {x.apellidos}</b></td><td>{x.demarcacion_principal || '—'}</td>
      <td>{editable ? <select value={x.estado} onChange={(e) => accion(() => estadoConvocado(uid, cid, x.jugador_id, e.target.value))}>{ESTADOS_CONVOCADO.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select> : ECO[x.estado]}</td>
      <td>{editable ? <input value={nota} maxLength={300} onChange={(e) => setNota(e.target.value)} onBlur={() => nota !== (x.nota || '') && accion(() => notaConvocado(uid, cid, x.jugador_id, nota))} placeholder="Opcional" /> : (x.nota || '—')}</td>
      <td>{editable && borrador && <button onClick={() => accion(() => quitarConvocado(uid, cid, x.jugador_id))}>Quitar</button>}</td></tr>)
}

function Plantilla({ uid, sel, d, ejecuta }) {
  const [dors, setDors] = useState({})
  const [edit, setEdit] = useState({})
  useEffect(() => { dorsalesSeleccion(uid, sel).then((r) => setDors(Object.fromEntries(r.map((x) => [x.jugador_id, x.dorsal])))).catch(() => setDors({})) }, [uid, sel, d])
  const guardar = (j, v) => ejecuta(async () => { await asignarDorsal(uid, sel, j, v); setEdit((e) => { const n = { ...e }; delete n[j]; return n }) })
  return (
    <div className="marco"><table><thead><tr><th>Dorsal</th><th>Jugador</th><th>Edad</th><th>Posición</th><th>Club</th><th>Comunidad</th></tr></thead><tbody>
      {d.jugadores.map((j) => <tr key={j.id} style={{ cursor: 'default' }}>
        <td><input type="number" min="0" max="99" style={{ width: 64 }} aria-label={'Dorsal de ' + j.nombre} value={edit[j.id] ?? dors[j.id] ?? ''} onChange={(e) => setEdit({ ...edit, [j.id]: e.target.value })} onBlur={() => edit[j.id] !== undefined && String(edit[j.id]) !== String(dors[j.id] ?? '') && guardar(j.id, edit[j.id])} /></td>
        <td><b>{j.nombre} {j.apellidos}</b></td><td>{edad(j.nacimiento)}</td><td>{j.demarcacion_principal || '—'}</td><td>{j.club_actual || '—'}</td><td>{j.comunidad_autonoma || '—'}</td></tr>)}
      {!d.jugadores.length && <tr style={{ cursor: 'default' }}><td colSpan="6" className="muted">Sin jugadores visibles para este usuario.</td></tr>}</tbody></table>
      <p className="muted" style={{ padding: '0 12px' }}>El dorsal es de la temporada y la selección; un dorsal no puede repetirse. Sirve para vincular las estadísticas importadas de «Estadísticas Partido» con cada jugador.</p></div>)
}
