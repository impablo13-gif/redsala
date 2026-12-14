// Traspaso de cargo entre seleccionadores y medición de uso agregada.
// El traspaso es un texto escrito y entregado a propósito: las notas privadas no pasan solas.
import { useCallback, useEffect, useState } from 'react'
import { traspasos, traspasoNotas, crearTraspaso, anadirNotaTraspaso, borrarNotaTraspaso, borrarTraspaso, entregarTraspaso, jugadoresParaTraspaso, resumenUso, hechosTraspaso, hechosGuardados, estadoTraspasos } from './db.js'
import { RUTAS } from './rutas.jsx'
import { msg } from './Staff.jsx'

const fd = (s) => (s ? String(s).slice(0, 10) : '—')
const Aviso = ({ t }) => (t ? <div className="aviso" role="alert">{t}</div> : null)
function mensaje(e) {
  const m = String(e?.message || e)
  if (/row-level security/.test(m)) return 'No se puede: un traspaso entregado queda fijado, y solo su autor lo cambia mientras es borrador.'
  if (/sin notas/.test(m)) return 'Añade al menos una nota antes de entregarlo.'
  if (/ya está entregado/.test(m)) return 'Este traspaso ya estaba entregado.'
  if (/check/i.test(m)) return 'El título debe tener entre 3 y 120 caracteres y cada nota entre 1 y 1000.'
  return msg(e)
}
function useAviso() {
  const [aviso, setAviso] = useState('')
  const ejecuta = async (fn, despues) => { try { await fn(); setAviso(''); if (despues) await despues() } catch (e) { setAviso(mensaje(e)) } }
  return [aviso, ejecuta]
}

export function Traspaso({ uid, sel }) {
  const [lista, setLista] = useState(null)
  const [abierto, setAbierto] = useState(null)
  const [titulo, setTitulo] = useState('')
  const [aviso, ejecuta] = useAviso()
  const cargar = useCallback(async () => setLista(await traspasos(uid, sel)), [uid, sel])
  useEffect(() => { cargar().catch((e) => setLista({ error: mensaje(e) })) }, [cargar])
  if (!lista) return <p>Cargando…</p>
  if (lista.error) return <Aviso t={lista.error} />
  return (
    <div>
      <h1>Traspaso de cargo</h1>
      <p className="sub">Lo que quien sale quiere que quien entra sepa de esta selección. Se escribe y se entrega a propósito: <b>las notas privadas no se traspasan solas</b>, solo lo que se copia aquí.</p>
      <div className="aviso">Mientras es borrador solo lo ve su autor. Al entregarlo queda fijado y lo ve el personal con permiso de convocar de esta selección, también quien llegue después. <b>Quien deja de ser miembro de la selección pierde el acceso</b>: hay que entregarlo antes. Administración y coordinación no lo leen.</div>
      {!lista.some((t) => t.es_mio && t.estado === 'entregado') && <div className="aviso" role="status">Todavía no has entregado ningún traspaso de esta selección. Si vas a dejar el cargo, entrégalo antes: al salir pierdes el acceso.</div>}
      <Aviso t={aviso} />
      <form className="form" onSubmit={(e) => { e.preventDefault(); ejecuta(async () => { const id = await crearTraspaso(uid, sel, titulo); setTitulo(''); setAbierto(id) }, cargar) }}>
        <label>Título del nuevo traspaso<input value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Traspaso de cargo de la selección" /></label>
        <button className="btn" disabled={titulo.trim().length < 3}>Crear traspaso</button>
      </form>
      {lista.length === 0 ? <p>Todavía no hay traspasos de esta selección.</p> : (
        <table className="tabla"><thead><tr><th>Título</th><th>Estado</th><th>Autor</th><th>Notas</th><th /></tr></thead>
          <tbody>{lista.map((t) => (
            <tr key={t.id}><td>{t.titulo}</td><td>{t.estado === 'entregado' ? `entregado ${fd(t.entregado_en)}` : 'borrador'}</td><td>{t.autor}</td><td>{t.notas}</td>
              <td><button className="btn" onClick={() => setAbierto(abierto === t.id ? null : t.id)}>{abierto === t.id ? 'Cerrar' : 'Abrir'}</button></td></tr>))}</tbody></table>)}
      {abierto && <Detalle key={abierto} uid={uid} sel={sel} t={lista.find((x) => x.id === abierto)} recargar={cargar} cerrar={() => setAbierto(null)} />}
    </div>)
}

function Detalle({ uid, sel, t, recargar, cerrar }) {
  const [notas, setNotas] = useState(null)
  const [jugs, setJugs] = useState([])
  const [jug, setJug] = useState('')
  const [texto, setTexto] = useState('')
  const [aviso, ejecuta] = useAviso()
  const borrador = t?.estado === 'borrador' && t?.es_mio
  const cargar = useCallback(async () => { setNotas(await traspasoNotas(uid, sel, t.id)); await recargar() }, [uid, sel, t?.id, recargar])
  useEffect(() => { if (t) { cargar(); jugadoresParaTraspaso(uid, sel).then(setJugs) } }, [t?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!t) return null
  return (
    <section aria-label="Detalle del traspaso">
      <h2>{t.titulo}</h2>
      <p>{t.estado === 'entregado' ? `Entregado el ${fd(t.entregado_en)} por ${t.autor}. Queda fijado.` : t.es_mio ? 'Borrador: solo tú lo ves.' : ''}</p>
      <Aviso t={aviso} />
      <Hechos uid={uid} sel={sel} t={t} />
      {notas && (notas.length === 0 ? <p>Sin notas todavía.</p> : (
        <ul>{notas.map((n) => (
          <li key={n.id}><b>{n.jugador || 'General de la selección'}:</b> {n.texto}
            {borrador && <> <button className="btn" onClick={() => ejecuta(() => borrarNotaTraspaso(uid, n.id), cargar)}>Quitar</button></>}</li>))}</ul>))}
      {borrador && (
        <form className="form" onSubmit={(e) => { e.preventDefault(); ejecuta(async () => { await anadirNotaTraspaso(uid, t.id, jug, texto); setTexto('') }, cargar) }}>
          <label>Sobre<select value={jug} onChange={(e) => setJug(e.target.value)}><option value="">General de la selección</option>{jugs.map((j) => <option key={j.id} value={j.id}>{j.n}</option>)}</select></label>
          <label>Nota para quien entra<textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={3} maxLength={1000} /></label>
          <button className="btn" disabled={!texto.trim()}>Añadir nota</button>
        </form>)}
      {borrador && (
        <p>
          <button className="btn" onClick={() => { if (window.confirm('Al entregar, el traspaso queda fijado y lo verá quien tenga permiso de convocar en esta selección. ¿Entregar?')) ejecuta(() => entregarTraspaso(uid, t.id), cargar) }}>Entregar traspaso</button>{' '}
          <button className="btn" onClick={() => ejecuta(async () => { await borrarTraspaso(uid, t.id); cerrar() }, recargar)}>Borrar borrador</button>
        </p>)}
    </section>)
}

const ETQ = [['jugadores_en_plantilla', 'jugadores en plantilla'], ['convocatorias_publicadas', 'convocatorias publicadas'], ['convocatorias_cerradas', 'cerradas'], ['convocatorias_en_borrador', 'en borrador'],
  ['concentraciones_pendientes', 'concentraciones pendientes'], ['acuerdos_pendientes', 'acuerdos pendientes'], ['observaciones_pendientes_agenda', 'observaciones pendientes en la agenda']]
// Recuentos automáticos de la selección: en borrador son los de ahora; al entregar se fijan los de ese momento.
function Hechos({ uid, sel, t }) {
  const [h, setH] = useState(null)
  useEffect(() => { (t.estado === 'entregado' ? hechosGuardados(uid, t.id) : hechosTraspaso(uid, sel)).then(setH).catch(() => setH(null)) }, [uid, sel, t.id, t.estado])
  if (!h) return null
  return <details open><summary>{t.estado === 'entregado' ? `Hechos de la selección al entregar (${fd(h.calculado_en)})` : 'Hechos de la selección ahora (se fijarán al entregar)'}</summary>
    <ul>{ETQ.map(([k, e]) => <li key={k}>{h[k]} {e}</li>)}</ul><p className="sub">Solo recuentos automáticos, sin nombres ni valoraciones.</p></details>
}

// Administración y coordinación: quién ha entregado su traspaso (nunca el contenido).
export function EstadoTraspasos({ uid }) {
  const [filas, setFilas] = useState(null)
  const [aviso, ejecuta] = useAviso()
  useEffect(() => { ejecuta(async () => setFilas(await estadoTraspasos(uid))) }, [uid]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div>
      <h1>Entrega de traspasos</h1>
      <p className="sub">Antes de dar de baja a alguien del cuerpo técnico, comprueba aquí si ha dejado su traspaso. Solo se ve el estado: el contenido no.</p>
      <Aviso t={aviso} />
      {!filas ? <p>Cargando…</p> : filas.length === 0 ? <p>No hay personal con permiso de convocar.</p> : (
        <table className="tabla"><thead><tr><th>Selección</th><th>Persona</th><th>Rol</th><th>Traspaso</th></tr></thead>
          <tbody>{filas.map((f, i) => <tr key={i}><td>{f.seleccion_id.toUpperCase()}</td><td>{f.usuario}</td><td>{f.rol_tecnico}</td><td>{f.estado}</td></tr>)}</tbody></table>)}
    </div>)
}

// ------------------------------------------------------------ Medición de uso (administración y coordinación)
export function Uso({ uid }) {
  const [dias, setDias] = useState(30)
  const [filas, setFilas] = useState(null)
  const [aviso, ejecuta] = useAviso()
  useEffect(() => { ejecuta(async () => setFilas(await resumenUso(uid, dias))) }, [uid, dias]) // eslint-disable-line react-hooks/exhaustive-deps
  const conocidas = Object.keys(RUTAS).filter((k) => !RUTAS[k].externa)
  const sinUso = filas ? conocidas.filter((k) => !filas.some((f) => f.seccion === k)) : []
  return (
    <div>
      <h1>Uso de RedSala</h1>
      <p className="sub">Cuántas veces se abre cada sección. <b>No se guarda quién</b>, ni qué jugador, ni contenido: sirve para ver qué se usa y qué no, no para evaluar a nadie.</p>
      <div className="aviso">Límites: no distingue personas distintas de una misma persona repitiendo, y el cliente podría inflar el contador. Es una medida de adopción, no de seguridad. Con datos de demostración las cifras no significan nada.</div>
      <Aviso t={aviso} />
      <label>Periodo<select value={dias} onChange={(e) => setDias(Number(e.target.value))}><option value={7}>Últimos 7 días</option><option value={30}>Últimos 30 días</option><option value={90}>Últimos 90 días</option></select></label>
      {!filas ? <p>Cargando…</p> : filas.length === 0 ? <p>Sin aperturas registradas en este periodo.</p> : (
        <table className="tabla"><thead><tr><th>Sección</th><th>Días con uso</th><th>Aperturas</th></tr></thead>
          <tbody>{filas.map((f) => <tr key={f.seccion}><td>{RUTAS[f.seccion]?.titulo || f.seccion}</td><td>{f.dias_con_uso}</td><td>{f.aperturas}</td></tr>)}</tbody></table>)}
      {filas && sinUso.length > 0 && <details><summary>Secciones sin ninguna apertura en el periodo ({sinUso.length})</summary><p>{sinUso.map((k) => RUTAS[k].titulo).join(' · ')}</p></details>}
    </div>)
}
