// Pantallas de la capa de IA: preguntar a los documentos aptos, resumir y configurar (administración). Diseño: docs/06_Diseno_capa_de_IA.md
import { useEffect, useState } from 'react'
import { preguntar, resumir, estadoIA } from './ia.js'
import { configIA, guardarConfigIA, guardarConfigGemini, resumenIA } from './db.js'
import { msg } from './Staff.jsx'

const AVISO = 'Generado por IA a partir de documentos marcados como aptos. Compruébalo siempre en el documento original; no es normativa oficial ni una decisión.'
const mensaje = (e) => { const m = String(e?.message || e); return /límite diario/.test(m) ? 'Se alcanzó el límite diario de consultas de IA.' : /no está activada/.test(m) ? 'La IA no está activada.' : msg(e) }

export function Resultado({ r }) {
  if (!r) return null
  if (r.estado === 'sin_proveedor') return <div className="aviso" role="status">No hay proveedor de IA activado. Administración puede configurarlo en Organización. La búsqueda de texto completo sigue funcionando sin IA.</div>
  if (r.estado === 'sin_informacion') return <div className="aviso" role="status"><b>No hay información suficiente</b> en los documentos marcados como aptos para IA que puedes ver. No se ha consultado al modelo ni se ha inventado nada.</div>
  if (r.estado === 'error') return <div className="aviso rojo" role="alert">{r.motivo}</div>
  return (
    <div>
      <p className="muted">{AVISO} (modelo local: {r.modelo})</p>
      <h3>Confirmado en la fuente</h3>
      {r.confirmadas.length === 0 ? <p className="muted">Ninguna afirmación del modelo pudo comprobarse contra el texto.</p> : (
        <ul>{r.confirmadas.map((a, i) => (
          <li key={i}><b>{a.texto}</b>
            {a.citas.map((c, j) => (
              <div key={j} className="muted" style={{ fontSize: 13 }}>«{c.cita}» — {c.doc.nombre} v{c.doc.version}{c.doc.entidad_emisora ? ', ' + c.doc.entidad_emisora : ''}{c.doc.fecha_documento ? ', ' + c.doc.fecha_documento : ''} · vigencia: {String(c.doc.vigencia).replace('_', ' ')}
                {c.doc.origen === 'fuente_externa' && <> · fuente externa consultada el {c.doc.fecha_consulta}: <a href={c.doc.url_origen} target="_blank" rel="noopener noreferrer">enlace</a></>}</div>))}</li>))}</ul>)}
      {r.noVerificadas.length > 0 && <details><summary>No verificado ({r.noVerificadas.length}): el modelo lo afirmó pero su cita no está en el documento</summary>
        <ul>{r.noVerificadas.map((a, i) => <li key={i}>{a.texto} <span className="muted">— {a.motivo}</span></li>)}</ul></details>}
    </div>)
}

export function PanelIA({ uid }) {
  const [estado, setEstado] = useState(null)
  const [p, setP] = useState('')
  const [r, setR] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [aviso, setAviso] = useState('')
  useEffect(() => { estadoIA(uid).then(setEstado).catch(() => setEstado({ activa: false })) }, [uid])
  const lanzar = async (e) => {
    e.preventDefault(); setOcupado(true); setR(null); setAviso('')
    try { setR(await preguntar(uid, p)) } catch (er) { setAviso(mensaje(er)) } finally { setOcupado(false) }
  }
  return (
    <section aria-label="Preguntar a los documentos">
      <h2 style={{ marginTop: 22 }}>Preguntar a los documentos (IA)</h2>
      {estado && !estado.activa ? <p className="muted">La IA está desactivada. No se envía nada a ningún modelo. Cuando administración la active, solo leerá documentos que una persona haya marcado como «aptos» (sin datos personales).</p> : (
        <>
          <p className="muted">Solo usa documentos marcados como aptos que puedes ver; nunca fichas ni datos de jugadores. Cada respuesta se comprueba contra el texto: lo que no se pueda citar literalmente aparece como «no verificado».</p>
          <form className="herr" onSubmit={lanzar}>
            <input value={p} onChange={(e) => setP(e.target.value)} placeholder="Pregunta sobre la normativa o los documentos" aria-label="Pregunta para la IA" style={{ flex: 1, minWidth: 260 }} />
            <button className="p" disabled={ocupado || p.trim().length < 4}>{ocupado ? 'Consultando…' : 'Preguntar'}</button>
          </form>
          {estado && estado.activa && !estado.disponible && <p className="aviso">El servidor local de IA no responde ahora. Comprueba que está en marcha.</p>}
        </>)}
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      <Resultado r={r} />
    </section>)
}

export function ResumenDocumento({ uid, doc, cerrar }) {
  const [r, setR] = useState(null)
  const [aviso, setAviso] = useState('')
  useEffect(() => { resumir(uid, doc.id).then(setR).catch((e) => setAviso(mensaje(e))) }, [uid, doc.id])
  return (
    <div className="tarjeta" role="region" aria-label={'Resumen de ' + doc.nombre} style={{ marginTop: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}><b>Resumen de {doc.nombre}</b><button onClick={cerrar}>Cerrar</button></div>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      {!r && !aviso ? <p>Consultando…</p> : <Resultado r={r} />}
    </div>)
}

// Configuración (administración): solo proveedores locales.
export function ConfigIA({ uid }) {
  const [c, setC] = useState(null)
  const [uso, setUso] = useState([])
  const [ok, setOk] = useState('')
  const [aviso, setAviso] = useState('')
  const cargar = async () => { try { setC(await configIA(uid)); setUso(await resumenIA(uid, 30)) } catch (e) { setAviso(mensaje(e)) } }
  useEffect(() => { cargar() }, [uid]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!c) return aviso ? <div className="aviso" role="alert">{aviso}</div> : null
  const set = (p) => { setOk(''); setC({ ...c, ...p }) }
  const guardar = async (e) => { e.preventDefault(); try { await (c.proveedor === 'gemini' ? guardarConfigGemini(uid, c) : guardarConfigIA(uid, c)); setAviso(''); setOk('Configuración de IA guardada.'); await cargar() } catch (er) { setAviso(mensaje(er)) } }
  const probar = async () => { const s = await estadoIA(uid); setOk(c.proveedor === 'gemini' ? (s.disponible ? 'El proxy de Gemini responde y tiene la clave configurada (no se ha enviado nada a Google).' : 'El proxy no responde, no tiene GEMINI_API_KEY, o la IA no está activada. Guarda la configuración y arranca el proxy.') : (s.disponible ? 'El servidor local responde.' : 'El servidor local no responde (o la IA no está activada).')) }
  return (
    <section aria-label="Configuración de IA" style={{ marginTop: 22 }}>
      <h2>Inteligencia artificial</h2>
      <p className="muted">Desactivada por defecto. Con <b>Ollama</b> todo ocurre en este equipo. Con <b>Gemini</b> el texto sale hacia un servicio externo a través de tu proxy: elígelo solo si lo has decidido. La IA lee documentos marcados como aptos y, para el personal sanitario, un resumen seudonimizado de lesiones si la autorización firmada del jugador lo permite expresamente. Diseño: <code>docs/06_Diseno_capa_de_IA.md</code> y <code>docs/10</code>.</p>
      {c.proveedor === 'gemini' && (
        <div className="aviso rojo" role="note">
          <b>Servicio externo.</b> La clave de Gemini <b>no se escribe aquí</b>: vive solo en el proxy, que arrancas tú. Según las condiciones de Google, el nivel gratuito puede usar los datos para mejorar sus productos y desaconseja enviar datos personales; para usuarios en el EEE exigen servicios de pago. Comprueba las condiciones vigentes antes de enviar datos reales de menores. Solo salen datos de salud de los jugadores cuya autorización firmada marca «IA externa».
          <br />Arranque del proxy (PowerShell): <code>$env:GEMINI_API_KEY = '&lt;tu clave&gt;'; node app/scripts/proxy-gemini.mjs</code>
        </div>)}
      {aviso && <div className="aviso" role="alert">{aviso}</div>}{ok && <div className="aviso" role="status">{ok}</div>}
      <form className="form" onSubmit={guardar}>
        <label className="chk" style={{ display: 'flex' }}><input type="checkbox" checked={c.activa} onChange={(e) => set({ activa: e.target.checked })} /> Activar la IA</label>
        <div className="dos">
          <label>Proveedor<select value={c.proveedor} onChange={(e) => set({ proveedor: e.target.value })}><option value="ninguno">Ninguno</option><option value="ollama">Ollama (servidor local)</option><option value="gemini">Gemini (servicio externo, mediante tu proxy)</option></select></label>
          <label>Modelo<input value={c.modelo || ''} onChange={(e) => set({ modelo: e.target.value })} placeholder="nombre del modelo instalado" /></label>
          {c.proveedor === 'gemini'
            ? <label>Dirección del proxy de Gemini<input value={c.url_proxy || ''} onChange={(e) => set({ url_proxy: e.target.value })} placeholder="http://127.0.0.1:8787" /></label>
            : <label>Dirección del servidor local<input value={c.url_local || ''} onChange={(e) => set({ url_local: e.target.value })} placeholder="http://localhost:11434" /></label>}
          <label>Límite diario por usuario<input type="number" min="1" max="5000" value={c.limite_diario} onChange={(e) => set({ limite_diario: e.target.value })} /></label>
        </div>
        <p><button className="p">Guardar configuración de IA</button> <button type="button" onClick={probar}>Probar conexión</button></p>
        {c.proveedor !== 'gemini' && <p className="muted">Ollama exige permitir el origen de esta aplicación (variable <code>OLLAMA_ORIGINS</code> con el origen exacto; no uses «*»). La calidad en español con documentos federativos <b>no está medida</b>: haz la prueba del apartado 7 del diseño antes de fiarte.</p>}
      </form>
      {uso.length > 0 && <details><summary>Uso reciente (solo recuentos)</summary><table><thead><tr><th>Día</th><th>Operaciones</th><th>Usuarios</th><th>Con error</th></tr></thead><tbody>{uso.map((u) => <tr key={u.dia}><td>{u.dia}</td><td>{u.operaciones}</td><td>{u.usuarios}</td><td>{u.con_error}</td></tr>)}</tbody></table></details>}
    </section>)
}
