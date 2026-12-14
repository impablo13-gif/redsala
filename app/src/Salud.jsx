// Salud y lesiones (sql/43): autorización firmada obligatoria, cuerpo SVG interactivo, seguimiento y disponibilidad.
// La pantalla NO decide permisos: los decide la base de datos. Aquí solo se muestran sus respuestas.
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  cargarBase, zonasAnatomicas, leerAutorizacionesSalud, registrarAutorizacionSalud, revocarAutorizacionSalud, leerLesiones, leerSeguimientoLesion,
  registrarLesion, seguimientoLesion, disponibilidadJugador,
} from './db.js'
import { resumirSalud } from './ia.js'
import { msg } from './Staff.jsx'

export const ESTADOS = [['activa', 'Activa', '!'], ['seguimiento', 'En seguimiento', 'S'], ['recuperacion', 'Recuperación', 'R'], ['reincorporacion', 'Reincorporación progresiva', 'P'], ['alta', 'Alta deportiva', '✓']]
const COLOR = { activa: '#C7352B', seguimiento: '#D99A00', recuperacion: '#8a6bd1', reincorporacion: '#2F6FDE', alta: '#2E9E6B', ninguna: '#dfe3ea' }
const RESTRICCIONES = [['ninguna', 'Sin restricción'], ['parcial', 'Entrena con limitaciones'], ['sin_entrenar', 'No entrena'], ['baja_competicion', 'Baja para competir']]
const TIPOS = [['muscular', 'Muscular'], ['articular_ligamentosa', 'Articular o ligamentosa'], ['osea', 'Ósea'], ['contusion', 'Contusión'], ['sobrecarga', 'Sobrecarga'], ['otra', 'Otra']]
const ROT = Object.fromEntries([...ESTADOS, ...RESTRICCIONES, ...TIPOS].map(([k, v]) => [k, v]))
const hoy = () => new Date().toISOString().slice(0, 10)

// Geometría del lado DERECHO del jugador tal y como se dibuja a la izquierda del espectador en la vista frontal (viewBox 200×370).
// El lado izquierdo es el espejo. En la vista posterior los lados se invierten (la derecha del jugador queda a la derecha del espectador).
const E = (cx, cy, rx, ry) => ({ t: 'e', cx, cy, rx, ry })
const R = (x, y, w, h) => ({ t: 'r', x, y, w, h })
export const GEO = {
  cabeza_cuello: E(100, 28, 20, 26), torax: R(72, 62, 56, 66), lumbar: R(76, 90, 48, 44), pelvis: R(84, 134, 32, 26),
  hombro: E(62, 72, 12, 10), brazo: R(41, 84, 18, 44), codo: E(50, 135, 10, 9), antebrazo: R(41, 144, 17, 38), muneca_mano: E(49, 196, 10, 13),
  cadera: R(68, 134, 16, 30), muslo_ant: R(70, 168, 28, 72), muslo_post: R(70, 168, 28, 72), rodilla: E(84, 248, 12, 10),
  pierna_ant: R(73, 260, 22, 62), gemelo: R(73, 260, 22, 62), tobillo: E(84, 331, 10, 9), pie: E(81, 352, 14, 9),
}
const espejo = (g) => (g.t === 'e' ? { ...g, cx: 200 - g.cx } : { ...g, x: 200 - g.x - g.w })
const centro = (g) => (g.t === 'e' ? [g.cx, g.cy] : [g.x + g.w / 2, g.y + g.h / 2])
const peor = (lista) => PRIO_ORDEN.find((e) => lista.some((l) => l.estado === e)) || null
const PRIO_ORDEN = ESTADOS.map((e) => e[0])

// Cuerpo interactivo. Cada región es un botón (ratón, táctil y teclado) con texto, letra y color: el color nunca es el único indicador.
export function CuerpoSVG({ zonas, lesiones, vista, seleccionada, onSelect }) {
  const estado = (id) => peor(lesiones.filter((l) => l.zona_id === id))
  return (
    <svg viewBox="0 0 200 370" role="group" aria-label={`Cuerpo, vista ${vista}`} style={{ width: '100%', maxWidth: 300, height: 'auto' }}>
      <text x="4" y="12" fontSize="12" fontWeight="700" fill="currentColor" aria-hidden="true">{vista === 'frontal' ? 'D' : 'I'}</text>
      <text x="196" y="12" fontSize="12" fontWeight="700" textAnchor="end" fill="currentColor" aria-hidden="true">{vista === 'frontal' ? 'I' : 'D'}</text>
      {zonas.filter((z) => z.vistas.includes(vista) && GEO[z.region]).map((z) => {
        const reflejar = z.lado === 'izq' ? vista === 'frontal' : z.lado === 'der' ? vista === 'posterior' : false
        const g = reflejar ? espejo(GEO[z.region]) : GEO[z.region]
        const st = estado(z.id), [cx, cy] = centro(g), n = lesiones.filter((l) => l.zona_id === z.id).length
        const props = { fill: COLOR[st || 'ninguna'], stroke: seleccionada === z.id ? 'var(--foco, #1a56db)' : '#7b8494', strokeWidth: seleccionada === z.id ? 3 : 1 }
        return (
          <g key={z.id} role="button" tabIndex={0} aria-pressed={seleccionada === z.id} style={{ cursor: 'pointer' }} onClick={() => onSelect(z.id)}
             onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(z.id) } }}
             aria-label={`${z.nombre}: ${st ? `${n} registro(s), ${ROT[st]}` : 'sin registros'}`}>
            <title>{z.nombre}</title>
            {g.t === 'e' ? <ellipse cx={g.cx} cy={g.cy} rx={g.rx} ry={g.ry} {...props} /> : <rect x={g.x} y={g.y} width={g.w} height={g.h} rx="8" {...props} />}
            {st && <text x={cx} y={cy + 4} fontSize="11" fontWeight="700" textAnchor="middle" fill="#fff" aria-hidden="true">{ESTADOS.find((e) => e[0] === st)[2]}</text>}
          </g>
        )
      })}
    </svg>
  )
}

// SHA-256 del PDF firmado, calculado en el navegador (el archivo no sale del equipo; se guarda en el Centro de documentos como confidencial).
async function huella(archivo) {
  const b = await crypto.subtle.digest('SHA-256', await archivo.arrayBuffer())
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
}

const DISP = { disponible: 'Disponible', limitado: 'Limitado', no_disponible: 'No disponible', sin_datos: 'Sin datos (sin autorización de disponibilidad)' }

export function Salud({ uid, sel }) {
  const [jugs, setJugs] = useState([]), [jid, setJid] = useState(''), [zonas, setZonas] = useState([]), [vista, setVista] = useState('frontal')
  const [auts, setAuts] = useState(null), [les, setLes] = useState([]), [disp, setDisp] = useState(null), [aviso, setAviso] = useState(''), [zona, setZona] = useState(null)
  const [aut, setAut] = useState({ firmante: '', relacion: 'madre_padre_tutor', disponibilidad: false, ia_externa: false, firmada: hoy(), hasta: '', sha256: '', archivo: '' })
  const [nl, setNl] = useState({ fecha: hoy(), tipo: 'muscular', restriccion: 'parcial', nota: '' }), [sg, setSg] = useState({ estado: 'seguimiento', restriccion: 'parcial', nota: '' })
  const [hist, setHist] = useState({}), [resumen, setResumen] = useState(null), [ocupado, setOcupado] = useState(false)

  const ejecuta = async (fn, despues) => { setAviso(''); try { await fn(); if (despues) await despues() } catch (e) { setAviso(msg(e)) } }
  useEffect(() => { zonasAnatomicas(uid).then(setZonas).catch(() => {}); cargarBase(uid).then((b) => setJugs(b.jugadores.filter((j) => j.seleccion === sel))).catch(() => {}) }, [uid, sel])

  const cargar = useCallback(async () => {
    setLes([]); setAuts(null); setDisp(null); setResumen(null); setHist({})
    if (!jid) return
    try { setDisp(await disponibilidadJugador(uid, jid)) } catch { /* sin acceso al jugador */ }
    try { setAuts(await leerAutorizacionesSalud(uid, jid)) } catch { setAuts(false); return }                // false = este usuario no es personal sanitario del jugador
    try { setLes(await leerLesiones(uid, jid)) } catch { /* sin autorización vigente: bloqueado */ }
  }, [uid, jid])
  useEffect(() => { cargar() }, [cargar])
  useEffect(() => { setZona(null) }, [jid])   // la zona solo se reinicia al cambiar de jugador, no al recargar tras guardar

  const vigente = auts && auts.some((a) => a.vigente)
  const delZona = useMemo(() => les.filter((l) => l.zona_id === zona), [les, zona])
  const zonaNombre = zonas.find((z) => z.id === zona)?.nombre
  const firmar = () => ejecuta(() => registrarAutorizacionSalud(uid, jid, aut), cargar)
  const ver = async (id) => setHist({ ...hist, [id]: hist[id] ? null : await leerSeguimientoLesion(uid, id) })

  return (
    <div className="tarjeta">
      <h2 style={{ marginTop: 0 }}>Salud y lesiones</h2>
      <p className="muted">Solo se registran lesiones con una autorización firmada vigente. Cada lectura queda anotada en el registro de accesos. El color no es una valoración clínica ni un diagnóstico.</p>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      <label>Jugador <select value={jid} onChange={(e) => setJid(e.target.value)}><option value="">Elige un jugador de {sel.toUpperCase()}</option>{jugs.map((j) => <option key={j.id} value={j.id}>{j.nombre} {j.apellidos}</option>)}</select></label>
      {jid && disp && <p><strong>Disponibilidad:</strong> {DISP[disp]}</p>}
      {jid && auts === false && <div className="aviso">Solo el personal sanitario de la selección accede al detalle de salud. Aquí solo ves la disponibilidad, si el titular la ha autorizado.</div>}
      {jid && auts && (
        <>
          {!vigente && (
            <fieldset className="tarjeta"><legend>Autorización firmada (obligatoria)</legend>
              <p className="muted">Sin ella no se puede registrar ni leer ninguna lesión de este jugador. Guarda el PDF firmado en el Centro de documentos (confidencial); aquí se registra su huella para poder comprobarlo.</p>
              <label>Firmante <input value={aut.firmante} onChange={(e) => setAut({ ...aut, firmante: e.target.value })} /></label>
              <label>Relación <select value={aut.relacion} onChange={(e) => setAut({ ...aut, relacion: e.target.value })}><option value="madre_padre_tutor">Madre, padre o tutor legal</option><option value="jugador_mayor">El propio jugador (mayor de edad)</option></select></label>
              <label>Fecha de firma <input type="date" value={aut.firmada} onChange={(e) => setAut({ ...aut, firmada: e.target.value })} /></label>
              <label>Vigente hasta (opcional) <input type="date" value={aut.hasta} onChange={(e) => setAut({ ...aut, hasta: e.target.value })} /></label>
              <label><input type="checkbox" checked={aut.disponibilidad} onChange={(e) => setAut({ ...aut, disponibilidad: e.target.checked })} /> Autoriza que el cuerpo técnico vea solo «disponible / limitado / no disponible»</label>
              <label><input type="checkbox" checked={aut.ia_externa} onChange={(e) => setAut({ ...aut, ia_externa: e.target.checked })} /> Autoriza enviar datos seudonimizados a un proveedor de IA externo (Gemini)</label>
              <label>PDF firmado <input type="file" accept="application/pdf" onChange={async (e) => { const f = e.target.files[0]; if (f) setAut({ ...aut, sha256: await huella(f), archivo: f.name }) }} /></label>
              {aut.sha256 && <p className="muted">Huella SHA-256 de «{aut.archivo}»: {aut.sha256.slice(0, 16)}…</p>}
              <button disabled={!aut.firmante.trim() || !aut.sha256} onClick={firmar}>Registrar autorización firmada</button>
            </fieldset>
          )}
          {vigente && (
            <>
              <p className="muted">Autorización vigente. <button onClick={() => window.confirm('¿Revocar la autorización? Se bloquea el acceso a los datos de salud de este jugador.') && ejecuta(() => revocarAutorizacionSalud(uid, jid), cargar)}>Revocar</button></p>
              <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 240px' }}>
                  <div role="tablist" aria-label="Vista del cuerpo">{['frontal', 'posterior'].map((v) => <button key={v} role="tab" aria-selected={vista === v} onClick={() => setVista(v)}>{v === 'frontal' ? 'Frontal' : 'Posterior'}</button>)}</div>
                  <CuerpoSVG zonas={zonas} lesiones={les} vista={vista} seleccionada={zona} onSelect={setZona} />
                  <p className="muted" style={{ fontSize: 12 }}>D = derecha e I = izquierda <strong>del jugador</strong>: en la vista frontal su derecha queda a la izquierda de la imagen; en la posterior, al revés.</p>
                  <ul style={{ listStyle: 'none', padding: 0, fontSize: 13 }}>{ESTADOS.map(([k, n, l]) => <li key={k}><span aria-hidden="true" style={{ display: 'inline-block', width: 14, height: 14, background: COLOR[k], borderRadius: 3, marginRight: 6 }} />{l} · {n}</li>)}</ul>
                </div>
                <div style={{ flex: '2 1 300px' }}>
                  <h3>{zonaNombre || 'Elige una zona del cuerpo'}</h3>
                  {zona && (<>
                    {delZona.length === 0 && <p className="muted">Sin registros en esta zona.</p>}
                    {delZona.map((l) => (
                      <div key={l.id} className="tarjeta" style={{ marginBottom: 8 }}>
                        <strong>{ROT[l.tipo]}</strong> · {l.fecha} · {ROT[l.estado]} · {ROT[l.restriccion]}{l.nota && <div>{l.nota}</div>}
                        <div><button onClick={() => ver(l.id)}>{hist[l.id] ? 'Ocultar historial' : `Historial (${l.seguimientos})`}</button></div>
                        {hist[l.id] && <ol>{hist[l.id].map((h, i) => <li key={i}>{h.fecha} · {ROT[h.estado]} · {ROT[h.restriccion]}{h.nota ? ` · ${h.nota}` : ''}</li>)}</ol>}
                        {l.estado !== 'alta' && (
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'end' }}>
                            <label>Estado <select value={sg.estado} onChange={(e) => setSg({ ...sg, estado: e.target.value })}>{ESTADOS.slice(1).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
                            <label>Restricción <select value={sg.restriccion} onChange={(e) => setSg({ ...sg, restriccion: e.target.value })}>{RESTRICCIONES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
                            <label>Nota (máx. 300) <input maxLength={300} value={sg.nota} onChange={(e) => setSg({ ...sg, nota: e.target.value })} /></label>
                            <button onClick={() => ejecuta(() => seguimientoLesion(uid, l.id, sg).then(() => setSg({ ...sg, nota: '' })), cargar)}>Añadir seguimiento</button>
                          </div>
                        )}
                      </div>
                    ))}
                    <fieldset className="tarjeta"><legend>Nuevo registro en {zonaNombre}</legend>
                      <label>Fecha <input type="date" value={nl.fecha} onChange={(e) => setNl({ ...nl, fecha: e.target.value })} /></label>
                      <label>Tipo <select value={nl.tipo} onChange={(e) => setNl({ ...nl, tipo: e.target.value })}>{TIPOS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
                      <label>Restricción <select value={nl.restriccion} onChange={(e) => setNl({ ...nl, restriccion: e.target.value })}>{RESTRICCIONES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
                      <label>Nota (máx. 300) <input maxLength={300} value={nl.nota} onChange={(e) => setNl({ ...nl, nota: e.target.value })} /></label>
                      <button onClick={() => ejecuta(() => registrarLesion(uid, jid, { ...nl, zona }).then(() => setNl({ ...nl, nota: '' })), cargar)}>Registrar</button>
                    </fieldset>
                  </>)}
                </div>
              </div>
              <div style={{ marginTop: 12 }}>
                <button disabled={ocupado} onClick={async () => { setOcupado(true); setResumen(await resumirSalud(uid, jid)); setOcupado(false) }}>Resumen con IA (borrador)</button>
                {resumen && <div className="aviso" role="status">
                  {resumen.estado === 'ok' ? <><p>{resumen.texto}</p><p className="muted">Generado por IA ({resumen.proveedor === 'gemini' ? 'proveedor externo, datos seudonimizados' : 'en este equipo'}). No es un diagnóstico: lo valida un profesional.</p></>
                    : <p>{resumen.estado === 'sin_proveedor' ? 'No hay proveedor de IA activado.' : resumen.estado === 'sin_informacion' ? 'No hay registros que resumir.' : resumen.motivo}</p>}
                </div>}
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}
