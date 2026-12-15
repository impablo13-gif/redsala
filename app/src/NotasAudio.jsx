// Notas de voz: se transcriben en el propio equipo, salen propuestas y solo se guarda lo que marques. El audio no se guarda.
import { useEffect, useRef, useState } from 'react'
import { anadirObservacion, crearAcuerdo } from './db.js'
import { transcribir } from './transcribir.js'
import { proponer } from './extraer.js'
import { plantillaSel } from './Campo.jsx'
import { hoy } from './campo.js'
import { msg } from './Staff.jsx'

export function NotasAudio({ uid, sel, compacto = false }) {
  const [plantilla, setPlantilla] = useState([]), [texto, setTexto] = useState(''), [idioma, setIdioma] = useState('spanish'), [contexto, setContexto] = useState('Nota de voz')
  const [props, setProps] = useState(null), [estado, setEstado] = useState(''), [aviso, setAviso] = useState(''), [grabando, setGrabando] = useState(false)
  const grab = useRef(null)
  useEffect(() => { plantillaSel(uid, sel).then(setPlantilla).catch((e) => setAviso(msg(e))); setProps(null) }, [uid, sel])
  useEffect(() => () => { if (grab.current?.state === 'recording') { grab.current.onstop = null; grab.current.stop() } grab.current?.stream.getTracks().forEach((t) => t.stop()) }, [])

  const pasar = async (blob) => {
    setAviso(''); setEstado('Transcribiendo en este dispositivo… la primera vez tarda más.')
    try { const t = await transcribir(blob, idioma); setTexto((x) => (x ? x + '\n' : '') + t); setProps(null) } catch (e) { setAviso(msg(e)) }
    setEstado('')
  }
  const grabar = async () => {
    if (grabando) { grab.current.stop(); return }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const trozos = [], r = new MediaRecorder(stream)
      r.ondataavailable = (e) => trozos.push(e.data)
      r.onstop = () => { stream.getTracks().forEach((t) => t.stop()); setGrabando(false); pasar(new Blob(trozos, { type: r.mimeType })) }
      grab.current = r; r.start(); setGrabando(true)
    } catch { setAviso('No se pudo usar el micrófono. Sube un audio o escribe el texto.') }
  }
  const revisar = () => setProps(proponer(texto, plantilla).map((p) => { const destino = p.tipo === 'tarea' ? 'acuerdo' : 'observacion'; return { ...p, destino, marcada: compacto && (destino === 'acuerdo' || !!p.jugador) } }))
  const cambia = (i, c) => setProps(props.map((p, n) => (n === i ? { ...p, ...c } : p)))
  const listas = (props || []).filter((p) => p.marcada && p.texto.trim().length >= 3 && (p.destino === 'acuerdo' || p.jugador))
  const guardar = async () => {
    setAviso('')
    let n = 0
    try {
      for (const p of listas) {
        if (p.destino === 'acuerdo') await crearAcuerdo(uid, { seleccion: sel, titulo: p.texto.slice(0, 120), origen: 'Nota de voz', responsable_id: uid })
        else await anadirObservacion(uid, p.jugador, hoy(), contexto, null, p.texto)
        n++; setProps((l) => l.filter((x) => x.i !== p.i))   // lo guardado sale de la lista: un fallo a mitad no lo duplica
      }
      setEstado(`Guardado: ${n}.`)
    } catch (e) { setAviso(`${msg(e)} (guardado ${n} de ${listas.length})`) }
  }

  return (
    <>
      {!compacto && <><h1>Notas de voz</h1>
      <p className="sub">Graba, sube un audio o escribe. La transcripción se hace <b>en este dispositivo</b>, el audio no se guarda ni sale de él. Puede fallar palabras: revisa antes de guardar.</p></>}
      {aviso && <div className="aviso" role="alert">{aviso}</div>}{estado && <div className="aviso" role="status">{estado}</div>}
      <div className="herr">
        <button className={grabando ? 'on' : 'p'} onClick={grabar}>{grabando ? '■ Parar' : '● Grabar'}</button>
        <label>Audio<input type="file" accept="audio/*" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) pasar(f) }} /></label>
        <label>Idioma<select value={idioma} onChange={(e) => setIdioma(e.target.value)}><option value="spanish">Castellano</option><option value="galician">Galego</option></select></label>
      </div>
      <div className="form">
        <label>Texto<textarea rows={5} maxLength={4000} value={texto} onChange={(e) => { setTexto(e.target.value); setProps(null) }} /></label>
        <label>Contexto de las observaciones<input required minLength={3} maxLength={160} value={contexto} onChange={(e) => setContexto(e.target.value)} /></label>
        <button type="button" disabled={!texto.trim()} onClick={revisar}>Proponer anotaciones</button>
      </div>
      {props?.map((p, i) => <div key={p.i} className="tarjeta form" style={{ marginTop: 8 }}>
        <label className="chk"><input type="checkbox" checked={p.marcada} onChange={(e) => cambia(i, { marcada: e.target.checked })} /> Guardar esta</label>
        <input aria-label="Texto de la anotación" value={p.texto} maxLength={500} onChange={(e) => cambia(i, { texto: e.target.value })} />
        <div className="dos"><label>Como<select value={p.destino} onChange={(e) => cambia(i, { destino: e.target.value })}><option value="observacion">Observación de un jugador</option><option value="acuerdo">Tarea o acuerdo del cuerpo técnico</option></select></label>
          {p.destino === 'observacion' && <label>Jugador<select value={p.jugador || ''} onChange={(e) => cambia(i, { jugador: e.target.value || null })}><option value="">{p.candidatos.length > 1 ? 'Hay varios: elige' : 'Elige…'}</option>{plantilla.map((j) => <option key={j.id} value={j.id}>{j.dorsal != null ? j.dorsal + ' · ' : ''}{j.nombre} {j.apellidos}</option>)}</select></label>}</div>
      </div>)}
      {props && <button className="p" style={{ marginTop: 10 }} disabled={!listas.length} onClick={guardar}>Guardar {listas.length} marcadas</button>}
    </>)
}
