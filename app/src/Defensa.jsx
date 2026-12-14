// Defender lo que se decide: motivo y evidencias de cada convocado, notas privadas del seleccionador y puntos ciegos del propio proceso.
// Solo hechos y recuentos: no hay puntuaciones, umbrales ni recomendaciones.
import { useCallback, useEffect, useState } from 'react'
import {
  motivosConvocatoria, observacionesDeJugador, guardarMotivo, notasPrivadas, crearNotaPrivada, cambiarNotaPrivada, borrarNotaPrivada, puntosCiegos,
} from './db.js'
import { msg } from './Staff.jsx'

const fd = (s) => (s ? String(s).slice(0, 10) : '—')
const FUENTE = { presencial: 'presencial', video: 'vídeo', otra: 'otra' }
const Aviso = ({ t }) => (t ? <div className="aviso" role="alert">{t}</div> : null)
function useAviso() {
  const [aviso, setAviso] = useState('')
  const ejecuta = async (fn, despues) => { try { await fn(); setAviso(''); if (despues) await despues() } catch (e) { setAviso(mensaje(e)) } }
  return [aviso, ejecuta]
}
function mensaje(e) {
  const m = String(e?.message || e)
  if (/row-level security/.test(m)) return 'Ya no se puede cambiar: si la convocatoria está publicada, el motivo queda fijado; si no, tu rol no lo permite en esta selección.'
  if (/no es de este jugador/.test(m)) return 'Una de las observaciones citadas no es de este jugador.'
  if (/máximo 10/.test(m)) return 'Se pueden citar como máximo 10 observaciones.'
  if (/check/i.test(m)) return 'El texto debe tener entre 3 y 600 caracteres (las notas privadas, hasta 1000).'
  return msg(e)
}

// ------------------------------------------------------------ Motivo y evidencias de cada convocado
export function MotivosConvocatoria({ uid, cid, estado, convocados }) {
  const [d, setD] = useState(null)
  const [aviso, ejecuta] = useAviso()
  const borrador = estado === 'borrador'
  const cargar = useCallback(async () => setD(await motivosConvocatoria(uid, cid)), [uid, cid])
  useEffect(() => { setD(null); cargar().catch((e) => { setD({ filas: [], obs: {} }); ejecuta(() => { throw e }) }) }, [cargar]) // eslint-disable-line
  const activos = convocados.filter((x) => !['baja', 'no_disponible', 'ausente'].includes(x.estado))
  const porJ = Object.fromEntries((d?.filas || []).map((f) => [f.jugador_id, f]))
  const conMotivo = activos.filter((x) => porJ[x.jugador_id]?.motivo).length
  return (
    <details className="tarjeta" style={{ marginTop: 8 }}>
      <summary><b>Motivo y evidencias de cada convocado</b> · <span className={'chip ' + (conMotivo === activos.length && activos.length ? 'e-convocado' : 'e-prioritario')}>{conMotivo} de {activos.length} con motivo</span></summary>
      <p className="muted">Para poder explicar la decisión más adelante. En borrador puedes escribir el motivo y citar las observaciones que tenías en cuenta (hasta 10). <b>Al publicar la lista queda fijado</b> y RedSala guarda además los hechos registrados en ese momento. No es una valoración ni una recomendación.</p>
      <Aviso t={aviso} />
      {!d ? <p className="muted">Cargando…</p> : activos.map((x) => (
        <FilaMotivo key={x.jugador_id} uid={uid} cid={cid} x={x} f={porJ[x.jugador_id]} obs={d.obs} borrador={borrador} recargar={cargar} ejecuta={ejecuta} />))}
      {d && !activos.length && <p className="muted">No hay convocados activos.</p>}
    </details>)
}

function FilaMotivo({ uid, cid, x, f, obs, borrador, recargar, ejecuta }) {
  const [motivo, setMotivo] = useState(f?.motivo || '')
  const [citadas, setCitadas] = useState(f?.observaciones || [])
  const [posibles, setPosibles] = useState(null)
  useEffect(() => { setMotivo(f?.motivo || ''); setCitadas(f?.observaciones || []) }, [f])
  useEffect(() => { if (borrador) observacionesDeJugador(uid, x.jugador_id).then(setPosibles).catch(() => setPosibles([])) }, [uid, x.jugador_id, borrador])
  const i = f?.instantanea
  const cambiado = motivo.trim() !== (f?.motivo || '') || citadas.join() !== (f?.observaciones || []).join()
  const alterna = (id) => setCitadas((c) => (c.includes(id) ? c.filter((y) => y !== id) : [...c, id]))
  return (
    <div style={{ borderTop: '1px solid var(--linea, #ddd)', padding: '8px 0' }}>
      <b>{x.nombre} {x.apellidos}</b>
      {borrador ? (
        <>
          <label style={{ display: 'block', marginTop: 4 }}>Motivo
            <textarea maxLength={600} rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Por qué se le convoca" /></label>
          {posibles && (posibles.length ? <fieldset style={{ border: 'none', padding: 0, margin: '4px 0' }}><legend className="muted">Observaciones que tenías en cuenta</legend>
            {posibles.map((o) => <label key={o.id} style={{ display: 'block' }}><input type="checkbox" checked={citadas.includes(o.id)} onChange={() => alterna(o.id)} /> {fd(o.fecha)} · {o.contexto}{o.fuente ? ` · ${FUENTE[o.fuente] || o.fuente}` : ''}</label>)}
          </fieldset> : <p className="muted" style={{ margin: '4px 0' }}>Este jugador no tiene observaciones registradas.</p>)}
          <button className="s" disabled={!cambiado} onClick={() => ejecuta(() => guardarMotivo(uid, cid, x.jugador_id, motivo, citadas), recargar)}>Guardar motivo</button>
        </>
      ) : (
        <>
          <p style={{ margin: '4px 0' }}>{f?.motivo ? f.motivo : <span className="muted">Sin motivo registrado antes de publicar.</span>}</p>
          {(f?.observaciones || []).length > 0 && <ul className="lista" style={{ margin: 0 }}>{f.observaciones.map((id) => <li key={id}>{obs[id] ? `${fd(obs[id].fecha)} · ${obs[id].contexto}${obs[id].fuente ? ` · ${FUENTE[obs[id].fuente] || obs[id].fuente}` : ''}` : 'observación no visible'}</li>)}</ul>}
        </>)}
      {i && <p className="muted" style={{ margin: '4px 0 0' }}>Hechos al publicar: {i.n_observaciones} {i.n_observaciones === 1 ? 'observación' : 'observaciones'}{i.n_observaciones ? ` (última ${fd(i.ultima_observacion)}, ${i.n_observadores} observador${i.n_observadores === 1 ? '' : 'es'}${(i.fuentes || []).length ? ', ' + i.fuentes.map((k) => FUENTE[k] || k).join(' y ') : ''})` : ''} · {i.convocatorias_previas} {i.convocatorias_previas === 1 ? 'convocatoria previa' : 'convocatorias previas'}</p>}
    </div>)
}

// ------------------------------------------------------------ Notas privadas (pestaña del expediente)
export function NotasPrivadas({ uid, j }) {
  const [lista, setLista] = useState(null)
  const [texto, setTexto] = useState('')
  const [edita, setEdita] = useState(null)
  const [aviso, ejecuta] = useAviso()
  const cargar = useCallback(async () => setLista(await notasPrivadas(uid, j.id)), [uid, j.id])
  useEffect(() => { cargar().catch((e) => { setLista([]); ejecuta(() => { throw e }) }) }, [cargar]) // eslint-disable-line
  return (
    <div className="form">
      <p className="muted" style={{ margin: 0 }}>Notas <b>solo para ti</b>: no las ve nadie más del cuerpo técnico ni administración, y no quedan en el registro de auditoría. Si el titular ejerce su derecho de acceso, estas notas deben incluirse en lo que se le entregue; y se borran si se suprime al jugador.</p>
      <Aviso t={aviso} />
      <form className="form tarjeta" onSubmit={(e) => { e.preventDefault(); ejecuta(async () => { await crearNotaPrivada(uid, j.id, texto); setTexto('') }, cargar) }}>
        <label>Nueva nota privada<textarea required maxLength={1000} rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} /></label>
        <button className="p" type="submit">Guardar nota</button>
      </form>
      {(lista || []).map((n) => (
        <div key={n.id} className="tarjeta" style={{ marginTop: 8 }}>
          {edita?.id === n.id
            ? <><textarea maxLength={1000} rows={3} value={edita.texto} onChange={(e) => setEdita({ ...edita, texto: e.target.value })} aria-label="Editar nota" />
              <div className="herr"><button className="s" onClick={() => ejecuta(async () => { await cambiarNotaPrivada(uid, n.id, edita.texto); setEdita(null) }, cargar)}>Guardar cambios</button><button onClick={() => setEdita(null)}>Cancelar</button></div></>
            : <><p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{n.texto}</p>
              <div className="herr" style={{ marginTop: 6 }}><span className="muted">{fd(n.creada_en)}{n.actualizada_en !== n.creada_en ? ` · editada ${fd(n.actualizada_en)}` : ''}</span>
                <button onClick={() => setEdita({ id: n.id, texto: n.texto })}>Editar</button>
                <button onClick={() => window.confirm('¿Borrar esta nota?') && ejecuta(() => borrarNotaPrivada(uid, n.id), cargar)}>Borrar</button></div></>}
        </div>))}
      {lista && !lista.length && <p className="muted">Sin notas privadas sobre este jugador.</p>}
    </div>)
}

// ------------------------------------------------------------ Puntos ciegos (recuentos)
const TRIM = { T1: 'T1 · enero–marzo', T2: 'T2 · abril–junio', T3: 'T3 · julio–septiembre', T4: 'T4 · octubre–diciembre' }
export function PuntosCiegos({ uid, sel }) {
  const [filas, setFilas] = useState(null)
  const [aviso, ejecuta] = useAviso()
  useEffect(() => { setFilas(null); puntosCiegos(uid, sel).then(setFilas).catch((e) => { setFilas([]); ejecuta(() => { throw e }) }) }, [uid, sel]) // eslint-disable-line
  const de = (dim) => (filas || []).filter((r) => r.dimension === dim)
  const total = de('total')[0]
  const tabla = (titulo, dim, etiqueta = (c) => c) => (
    <div className="marco" style={{ marginBottom: 8 }}><table><thead><tr><th>{titulo}</th><th>En plantilla</th><th>Convocados</th></tr></thead><tbody>
      {de(dim).map((r) => <tr key={r.categoria} style={{ cursor: 'default' }}><td>{etiqueta(r.categoria)}</td><td>{r.en_plantilla}</td><td>{r.convocados}</td></tr>)}</tbody></table></div>)
  return (
    <details className="tarjeta" style={{ marginBottom: 8 }}>
      <summary><b>Puntos ciegos de las convocatorias (recuentos)</b></summary>
      <p className="muted">Cuántos jugadores hay en la plantilla y cuántos han estado en alguna lista publicada o cerrada de la temporada (sin contar las bajas). Son recuentos: no indican por sí solos que haya un sesgo. Los estudios sobre la edad relativa en fútbol sala dan resultados dispares según el nivel y el país, así que la lectura es tuya.</p>
      <Aviso t={aviso} />
      {!filas ? <p className="muted">Cargando…</p> : !total ? <p className="muted">Sin jugadores visibles en la plantilla.</p> : (
        <>
          {!total.convocados && <p className="muted">Todavía no hay listas publicadas esta temporada: la columna «Convocados» está a cero.</p>}
          <p><b>{total.en_plantilla}</b> en plantilla · <b>{total.convocados}</b> convocados alguna vez esta temporada.</p>
          {tabla('Trimestre de nacimiento', 'trimestre_nacimiento', (c) => TRIM[c] || c)}
          {tabla('Comunidad autónoma', 'comunidad')}
          {de('sin_observacion_previa')[0] && <p>Sin ninguna observación registrada: <b>{de('sin_observacion_previa')[0].en_plantilla}</b> en plantilla, <b>{de('sin_observacion_previa')[0].convocados}</b> de ellos convocados.</p>}
        </>)}
    </details>)
}
