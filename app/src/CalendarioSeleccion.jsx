// Calendario de la selección: mes operable (pulsar un día para ver, crear, editar o quitar) y la tabla de siempre como vista Lista.
import { useEffect, useMemo, useState } from 'react'
import { TIPOS_EVENTO, calendarioGeneral, crearEvento, actualizarEvento, eliminarEvento, resumenSemana } from './db.js'
import { elementosDelDia, diasConSolape, generarIcs, acuerdosComoElementos } from './calendario.js'
import { descargar } from './util.js'
import MesCalendario from './MesCalendario.jsx'

const TEV = Object.fromEntries(TIPOS_EVENTO)
const COLOR_TIPO = { concentracion: '#C8102E', entrenamiento: '#2f6fde', partido: '#d99a00', campeonato: '#5b2a86', viaje: '#0ea5a4', reunion: '#64748b', entrega: '#f2542d', otro: '#8b8f99' }
const RUTA = { 'concentración': 'conc', campeonato: 'camp', partido: 'part' }
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const fh = (s) => (s ? String(s).slice(0, 16).replace('T', ' ') : '—')
const local = (ts) => (ts ? String(ts).slice(0, 16).replace(' ', 'T') : '')
const hoyLocal = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)
const textoDia = (iso) => { const t = new Date(iso + 'T12:00:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }); return t[0].toUpperCase() + t.slice(1) }
const color = (e) => COLOR_TIPO[e.tipo] || COLOR_TIPO.otro
const enlazado = (e) => (/foreign key|viola|referenc/i.test(String(e?.message || e)) ? new Error('Este evento está enlazado a una convocatoria o concentración; quítalo desde allí.') : e)

export default function CalendarioSeleccion({ uid, sel, d, ejecuta, ir }) {
  const hoy = hoyLocal()
  const [m, setM] = useState({ a: Number(hoy.slice(0, 4)), m: Number(hoy.slice(5, 7)) - 1 })
  const [vista, setVista] = useState('mes')
  const [dia, setDia] = useState(hoy)
  const [todos, setTodos] = useState(null)
  const [nuevo, setNuevo] = useState({ tipo: 'entrenamiento', titulo: '', inicio: hoy + 'T18:00', fin: '', lugar: '' })
  const [edita, setEdita] = useState(null)
  useEffect(() => { calendarioGeneral(uid).then(setTodos).catch(() => setTodos([])) }, [uid, d])
  const els = useMemo(() => (todos || []).filter((e) => e.sel === sel || !e.sel), [todos, sel])
  const solapes = useMemo(() => diasConSolape(els), [els])
  const del = elementosDelDia(els, dia)
  const elige = (iso) => { setDia(iso); setEdita(null); setNuevo((n) => ({ ...n, inicio: iso + 'T' + (n.inicio.slice(11) || '18:00') })) }
  const mueve = (n) => setM(({ a, m: mm }) => { const t = mm + n; return { a: a + Math.floor(t / 12), m: ((t % 12) + 12) % 12 } })
  const exporta = async () => {
    const ini = `${m.a}-${String(m.m + 1).padStart(2, '0')}-01`, fin = new Date(Date.UTC(m.a, m.m + 1, 0)).toISOString().slice(0, 10)
    const tareas = acuerdosComoElementos((await resumenSemana(uid, sel).catch(() => null))?.acuerdos || [])   // sin permiso o sin datos: se exporta solo el calendario
    descargar(generarIcs([...els, ...tareas].filter((e) => e.dia <= fin && (e.fin || e.dia) >= ini), sel.toUpperCase()), `calendario-${sel}-${ini.slice(0, 7)}.ics`, 'text/calendar;charset=utf-8')
  }
  const crear = (ev) => { ev.preventDefault(); ejecuta(async () => { await crearEvento(uid, { ...nuevo, seleccion: sel }); setNuevo({ ...nuevo, titulo: '', lugar: '' }) }) }
  const guarda = (ev) => { ev.preventDefault(); ejecuta(async () => { await actualizarEvento(uid, edita.id, edita); setEdita(null) }) }
  const quita = (e) => ejecuta(async () => { try { await eliminarEvento(uid, e.id) } catch (x) { throw enlazado(x) } })
  const aEditar = (e) => setEdita({ id: e.id, tipo: e.tipo, titulo: e.titulo, inicio: local(e.inicio), fin: local(e.fin_ts), lugar: e.lugar || '' })

  return (
    <>
      <div className="herr">
        <button className={vista === 'mes' ? 'on' : ''} onClick={() => setVista('mes')}>Mes</button>
        <button className={vista === 'lista' ? 'on' : ''} onClick={() => setVista('lista')}>Lista</button>
        {vista === 'mes' && <><button onClick={() => mueve(-1)} aria-label="Mes anterior">‹</button><b style={{ minWidth: 130, textAlign: 'center' }}>{MESES[m.m]} {m.a}</b><button onClick={() => mueve(1)} aria-label="Mes siguiente">›</button>
          <button onClick={() => { setM({ a: Number(hoy.slice(0, 4)), m: Number(hoy.slice(5, 7)) - 1 }); elige(hoy) }}>Hoy</button></>}
        <span style={{ flex: 1 }} />
        <button onClick={() => { setVista('mes'); elige(hoy) }}>＋ Evento</button>
        <button onClick={exporta} disabled={!els.length}>Exportar .ics</button>
      </div>
      {vista === 'lista' ? (
        <div className="marco"><table><thead><tr><th>Inicio</th><th>Evento</th><th>Tipo</th><th>Lugar</th></tr></thead><tbody>
          {d.eventos.map((v) => <tr key={v.id} style={{ cursor: 'default' }}><td>{fh(v.inicio)}</td><td><b>{v.titulo}</b>{!v.seleccion_id && <span className="chip"> federativo</span>}</td><td>{TEV[v.tipo]}</td><td>{v.lugar || '—'}</td></tr>)}
          {!d.eventos.length && <tr style={{ cursor: 'default' }}><td colSpan="4" className="muted">Sin eventos.</td></tr>}</tbody></table></div>
      ) : (
        <>
          <div className="leyenda" aria-label="Leyenda">{TIPOS_EVENTO.map(([k, v]) => <span key={k}><i style={{ background: COLOR_TIPO[k] }} />{v}</span>)}</div>
          {!todos ? <p className="muted">Cargando…</p> : <MesCalendario anio={m.a} mes={m.m} elementos={els} colorDe={color} hoy={hoy} seleccionado={dia} onDia={elige} solapes={solapes} />}
          <section className="tarjeta panel-dia" aria-label="Día seleccionado">
            <h2 style={{ marginTop: 0 }}>{textoDia(dia)}</h2>
            {solapes.has(dia) && <div className="aviso" role="note">⚠ Se pisan: {solapes.get(dia).map(([a, b]) => `«${a}» y «${b}»`).join('; ')}.</div>}
            {del.length ? <ul className="pend">{del.map((e) => (
              <li key={e.origen + e.id}>
                <span className="punto-tipo" style={{ background: color(e) }} />
                {e.origen === 'evento' && <span className="muted">{String(e.inicio).slice(11, 16)}</span>}
                <b>{e.titulo}</b> <span className="chip">{e.origen === 'evento' ? TEV[e.tipo] : e.origen}</span>
                {e.lugar && <span className="muted">· {e.lugar}</span>}
                <span style={{ flex: 1 }} />
                {e.origen === 'evento' ? <><button onClick={() => aEditar(e)}>Editar</button><button onClick={() => quita(e)} aria-label={'Quitar ' + e.titulo}>Quitar</button></>
                  : RUTA[e.origen] && <button onClick={() => ir(RUTA[e.origen])}>Ver →</button>}
              </li>))}</ul> : <p className="muted">Nada este día.</p>}
            {edita ? (
              <form className="form" onSubmit={guarda} aria-label="Editar evento" style={{ marginTop: 12 }}>
                <h3 style={{ margin: 0 }}>Editar evento</h3>
                <div className="dos"><label>Tipo<select value={edita.tipo} onChange={(x) => setEdita({ ...edita, tipo: x.target.value })}>{TIPOS_EVENTO.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                  <label>Título<input required minLength={3} value={edita.titulo} onChange={(x) => setEdita({ ...edita, titulo: x.target.value })} /></label></div>
                <div className="dos"><label>Inicio<input type="datetime-local" required value={edita.inicio} onChange={(x) => setEdita({ ...edita, inicio: x.target.value })} /></label>
                  <label>Fin<input type="datetime-local" value={edita.fin} onChange={(x) => setEdita({ ...edita, fin: x.target.value })} /></label></div>
                <label>Lugar<input value={edita.lugar} onChange={(x) => setEdita({ ...edita, lugar: x.target.value })} /></label>
                <div className="herr"><button className="p" type="submit">Guardar cambios</button><button type="button" onClick={() => setEdita(null)}>Cancelar</button></div>
              </form>
            ) : (
              <form className="form" onSubmit={crear} aria-label="Nuevo evento" style={{ marginTop: 12 }}>
                <h3 style={{ margin: 0 }}>Nuevo evento</h3>
                <div className="dos"><label>Tipo<select value={nuevo.tipo} onChange={(x) => setNuevo({ ...nuevo, tipo: x.target.value })}>{TIPOS_EVENTO.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                  <label>Título<input required minLength={3} value={nuevo.titulo} onChange={(x) => setNuevo({ ...nuevo, titulo: x.target.value })} /></label></div>
                <div className="dos"><label>Inicio<input type="datetime-local" required value={nuevo.inicio} onChange={(x) => setNuevo({ ...nuevo, inicio: x.target.value })} /></label>
                  <label>Fin<input type="datetime-local" value={nuevo.fin} onChange={(x) => setNuevo({ ...nuevo, fin: x.target.value })} /></label></div>
                <label>Lugar<input value={nuevo.lugar} onChange={(x) => setNuevo({ ...nuevo, lugar: x.target.value })} /></label>
                <button className="p" type="submit">Añadir al calendario</button>
              </form>)}
          </section>
        </>)}
    </>)
}
