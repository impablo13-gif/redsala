import { useCallback, useEffect, useState } from 'react'
import { TIPOS_INFORME, listarInformes, crearInforme, actualizarInforme, cerrarInforme, borrarInforme } from './db.js'
import { descargar as bajar } from './util.js'
const descargar = (texto, nombre) => bajar(texto, nombre, 'text/markdown;charset=utf-8')

const TIPO = Object.fromEntries(TIPOS_INFORME)
const VACIO = { id: null, tipo: 'scouting', titulo: '', contexto: '', fuente: '', evidencias: '', observaciones: '', conclusiones: '', reemplaza: null }
const fecha = (s) => (s ? String(s).slice(0, 16).replace('T', ' ') : '—')

function mensaje(e) {
  const m = String(e?.message || e)
  if (/row-level security|permission denied|sin permiso/.test(m)) return 'Tu rol no permite esta acción. Lo decide la base de datos, no la pantalla.'
  if (/datos de salud/.test(m)) return 'El texto parece contener datos de salud: RedSala no los almacena. Reformúlalo sin ellos.'
  if (/necesita observaciones/.test(m)) return 'Para cerrar el informe añade observaciones o conclusiones.'
  if (/versión nueva de un informe cerrado/.test(m)) return 'Solo se puede crear una versión nueva de un informe cerrado.'
  if (/duplicate|unique/.test(m)) return 'Ese informe ya tiene una versión posterior.'
  if (/check/i.test(m)) return 'Algún campo no es válido (título de 3 a 120 caracteres; textos de hasta 4000).'
  return m
}
const markdown = (i) => `# ${i.titulo}\n\n- Tipo: ${TIPO[i.tipo]}\n- Versión: ${i.version} (${i.estado})\n- Autor: ${i.autor || '—'}\n- Fecha: ${fecha(i.cerrado_en || i.creado_en)}\n- Temporada: ${i.temporada_id}\n- Contexto: ${i.contexto || '—'}\n- Fuente: ${i.fuente || '—'}\n\n## Datos medidos y hechos comprobables\n${i.evidencias || '—'}\n\n## Apreciación del observador (subjetiva)\n${i.observaciones || '—'}\n\n## Conclusiones\n${i.conclusiones || '—'}\n\n_Valoración del profesional que firma el informe; no es una clasificación automática._\n`

export default function Informes({ uid, j }) {
  const [lista, setLista] = useState([])
  const [ed, setEd] = useState(null)
  const [ver, setVer] = useState(null)
  const [aviso, setAviso] = useState('')
  const cargar = useCallback(async () => { try { setLista(await listarInformes(uid, j.id)); setAviso('') } catch (e) { setAviso(mensaje(e)) } }, [uid, j.id])
  useEffect(() => { cargar() }, [cargar])
  const ejecuta = async (fn) => { try { await fn(); setAviso(''); await cargar() } catch (e) { setAviso(mensaje(e)) } }
  const tiene = (id) => lista.some((x) => x.reemplaza === id)
  const campo = (k, etq, area) => (area
    ? <label>{etq}<textarea maxLength={4000} value={ed[k] ?? ''} onChange={(e) => setEd({ ...ed, [k]: e.target.value })} /></label>
    : <label>{etq}<input maxLength={k === 'titulo' ? 120 : 400} value={ed[k] ?? ''} onChange={(e) => setEd({ ...ed, [k]: e.target.value })} /></label>)
  const guardar = (ev) => {
    ev.preventDefault()
    ejecuta(async () => {
      if (ed.id) await actualizarInforme(uid, ed.id, ed)
      else await crearInforme(uid, { ...ed, jugador_id: j.id, seleccion_id: j.seleccion })
      setEd(null)
    })
  }
  const porTipo = TIPOS_INFORME.map(([t]) => [t, lista.filter((x) => x.tipo === t)]).filter(([, a]) => a.length)

  return (
    <div className="form">
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      {!ed && <button className="p" onClick={() => setEd({ ...VACIO })}>+ Nuevo informe</button>}
      {ed && (
        <form className="form" onSubmit={guardar}>
          <h3 style={{ margin: 0 }}>{ed.id ? 'Editar borrador' : ed.reemplaza ? 'Nueva versión (borrador)' : 'Nuevo informe (borrador)'}</h3>
          <div className="dos">
            <label>Tipo<select value={ed.tipo} disabled={!!ed.id || !!ed.reemplaza} onChange={(e) => setEd({ ...ed, tipo: e.target.value })}>{TIPOS_INFORME.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
            {campo('titulo', 'Título')}
          </div>
          {campo('contexto', 'Contexto (partido, torneo, sesión…)')}{campo('fuente', 'Fuente')}
          {campo('evidencias', 'Datos medidos y hechos comprobables (cifras, vídeo, acciones contadas)', true)}
          {campo('observaciones', 'Apreciación del observador (valoración subjetiva)', true)}
          <div className="herr" style={{ margin: 0 }}><button type="button" onClick={() => setEd({ ...ed, observaciones: (ed.observaciones ? ed.observaciones + '\n\n' : '') + 'Técnica con balón (control, pase, conducción, 1c1, finalización; ambos perfiles): \n\nAtaque (sistema 3-1 / 4-0, juego de pívot, dualidades, bloqueos, permutas, ocupación de espacios): \n\nDefensa (individual / zonal / mixta, ayudas, coberturas): \n\nTransiciones (ofensiva y defensiva, balance): \n\nBalón parado y portero-jugador / superioridad e inferioridad: \n\nContexto (nivel de competición, rol y función en el equipo, sistema de juego, minutos observados): ' })}>Insertar apartados de fútbol sala</button><span className="muted">Solo guía: no hay escalas ni puntuaciones; el contenido es tuyo.</span></div>
          {campo('conclusiones', 'Conclusiones: fortalezas, debilidades, necesidad de seguimiento', true)}
          <div className="herr"><button className="p" type="submit" disabled={ed.titulo.trim().length < 3}>Guardar borrador</button><button type="button" onClick={() => setEd(null)}>Cancelar</button></div>
          <p className="muted">Un informe cerrado no se modifica: la corrección es una versión nueva y la anterior se conserva.</p>
        </form>)}
      {!lista.length && !ed && <p className="muted">Este expediente aún no tiene informes visibles para ti. Los borradores solo los ve su autor.</p>}
      {porTipo.map(([t, arr]) => (
        <div key={t}>
          <h3>{TIPO[t]}</h3>
          <ol className="lista" style={{ listStyle: 'none', paddingLeft: 0 }}>{arr.map((i) => (
            <li key={i.id} className="tarjeta" style={{ padding: '10px 12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <b>{i.titulo}</b><span><span className="chip">v{i.version}</span> <span className={'chip ' + (i.estado === 'cerrado' ? 'e-convocado' : 'e-prioritario')}>{i.estado}</span></span></div>
              <div className="muted" style={{ fontSize: 12.5 }}>{i.autor || '—'} · {fecha(i.cerrado_en || i.creado_en)} · {i.contexto || 'sin contexto'}</div>
              <div className="herr" style={{ marginBottom: 0 }}>
                <button onClick={() => setVer(ver === i.id ? null : i.id)}>{ver === i.id ? 'Ocultar' : 'Ver'}</button>
                {i.estado === 'borrador' && <><button onClick={() => setEd({ ...VACIO, ...i })}>Editar</button><button className="s" onClick={() => ejecuta(() => cerrarInforme(uid, i.id))}>Cerrar</button><button onClick={() => window.confirm('¿Eliminar este borrador?') && ejecuta(() => borrarInforme(uid, i.id))}>Eliminar</button></>}
                {i.estado === 'cerrado' && !tiene(i.id) && <button onClick={() => setEd({ ...VACIO, tipo: i.tipo, titulo: i.titulo, contexto: i.contexto, fuente: i.fuente, evidencias: i.evidencias, observaciones: i.observaciones, conclusiones: i.conclusiones, reemplaza: i.id })}>Nueva versión</button>}
                <button onClick={() => descargar(markdown(i), `informe_${i.tipo}_v${i.version}.md`)}>Descargar</button>
              </div>
              {ver === i.id && <div style={{ marginTop: 8 }}>{[['Fuente', i.fuente], ['Datos medidos', i.evidencias], ['Apreciación del observador', i.observaciones], ['Conclusiones', i.conclusiones]].map(([t2, v]) => <p key={t2} style={{ margin: '4px 0', whiteSpace: 'pre-wrap' }}><b>{t2}:</b> {v || '—'}</p>)}
                {i.reemplaza && (() => { const p = lista.find((x) => x.id === i.reemplaza); return p ? <details><summary className="muted">Versión anterior (v{p.version})</summary><p style={{ whiteSpace: 'pre-wrap' }}><b>Observaciones:</b> {p.observaciones || '—'}{'\n'}<b>Conclusiones:</b> {p.conclusiones || '—'}</p></details> : null })()}</div>}
            </li>))}</ol>
        </div>))}
    </div>)
}
