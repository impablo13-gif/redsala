// Campos personalizados del jugador: los define administración (Organización) y los rellena quien puede editar al jugador (expediente).
// Tipos fijos (texto, lista, fecha, número, sí/no): no se puede romper el esquema. Nunca datos de salud.
import { useCallback, useEffect, useState } from 'react'
import { listarCampos, crearCampo, cambiarCampo, valoresCampos, guardarValorCampo } from './db.js'
import { msg } from './Staff.jsx'

const TIPOS = { texto: 'Texto corto', lista: 'Lista de opciones', fecha: 'Fecha', numero: 'Número', si_no: 'Sí / no' }
const mensaje = (e) => {
  const m = String(e?.message || e)
  if (/datos de salud/.test(m)) return 'El texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos.'
  if (/row-level security/.test(m)) return 'Tu rol no permite editar este jugador.'
  if (/número|fecha|sí o no|opciones|desactivado/.test(m)) return m.replace(/^.*?(el valor|el campo)/i, (x, y) => y.charAt(0).toUpperCase() + y.slice(1))
  if (/check|opción/i.test(m)) return 'Revisa los datos: una lista necesita entre 2 y 20 opciones; los demás tipos, ninguna.'
  return msg(e)
}

// Administración: crear, renombrar y desactivar campos.
export function CamposAdmin({ uid }) {
  const [campos, setCampos] = useState(null)
  const [n, setN] = useState({ etiqueta: '', tipo: 'texto', opciones: '' })
  const [aviso, setAviso] = useState('')
  const cargar = useCallback(async () => { try { setCampos(await listarCampos(uid)) } catch (e) { setAviso(mensaje(e)) } }, [uid])
  useEffect(() => { cargar() }, [cargar])
  const act = (fn) => async () => { try { await fn(); setAviso(''); await cargar() } catch (e) { setAviso(mensaje(e)) } }
  return (
    <section aria-label="Campos personalizados" style={{ marginTop: 22 }}>
      <h2>Campos personalizados del jugador</h2>
      <p className="muted">Datos propios de la organización que aparecen en el expediente (por ejemplo, un criterio de evaluación propio). Tipos fijos; el tipo no se cambia después. Los valores se incluyen en la exportación del titular y se suprimen con el jugador. Se pueden desactivar, no borrar.</p>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      <form className="form" onSubmit={(e) => { e.preventDefault(); act(async () => { await crearCampo(uid, n.etiqueta, n.tipo, n.tipo === 'lista' ? n.opciones.split(',').map((x) => x.trim()).filter(Boolean) : []); setN({ etiqueta: '', tipo: 'texto', opciones: '' }) })() }}>
        <div className="dos">
          <label>Nombre del campo<input value={n.etiqueta} onChange={(e) => setN({ ...n, etiqueta: e.target.value })} maxLength={60} /></label>
          <label>Tipo<select value={n.tipo} onChange={(e) => setN({ ...n, tipo: e.target.value })}>{Object.entries(TIPOS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
          {n.tipo === 'lista' && <label>Opciones (separadas por comas)<input value={n.opciones} onChange={(e) => setN({ ...n, opciones: e.target.value })} placeholder="Pívot, Ala, Cierre" /></label>}
        </div>
        <button className="p" disabled={n.etiqueta.trim().length < 2}>Crear campo</button>
      </form>
      {campos && (campos.length === 0 ? <p className="muted">Todavía no hay campos personalizados.</p> : (
        <table><thead><tr><th>Campo</th><th>Tipo</th><th>Estado</th><th /></tr></thead>
          <tbody>{campos.map((c) => (
            <tr key={c.id}><td>{c.etiqueta}{c.tipo === 'lista' && <div className="muted" style={{ fontSize: 12 }}>{c.opciones.join(' · ')}</div>}</td><td>{TIPOS[c.tipo]}</td><td>{c.activo ? 'activo' : 'desactivado'}</td>
              <td><button onClick={act(() => cambiarCampo(uid, c.id, null, null, !c.activo))}>{c.activo ? 'Desactivar' : 'Activar'}</button></td></tr>))}</tbody></table>))}
    </section>)
}

// Expediente: muestra y edita los valores del jugador (si no hay campos activos, no se muestra nada).
export function CamposJugador({ uid, j }) {
  const [campos, setCampos] = useState(null)
  const [vals, setVals] = useState({})
  const [orig, setOrig] = useState({})
  const [aviso, setAviso] = useState('')
  const [ok, setOk] = useState('')
  const cargar = useCallback(async () => {
    try { const [c, v] = await Promise.all([listarCampos(uid), valoresCampos(uid, j.id)]); setCampos(c.filter((x) => x.activo)); setVals(v); setOrig(v) } catch (e) { setAviso(mensaje(e)) }
  }, [uid, j.id])
  useEffect(() => { cargar() }, [cargar])
  if (!campos || campos.length === 0) return aviso ? <div className="aviso" role="alert">{aviso}</div> : null
  const guardar = async (e) => {
    e.preventDefault()
    try { for (const c of campos) if ((vals[c.id] || '') !== (orig[c.id] || '')) await guardarValorCampo(uid, c.id, j.id, vals[c.id]); setAviso(''); setOk('Campos personalizados guardados.'); await cargar() } catch (er) { setOk(''); setAviso(mensaje(er)) }
  }
  const set = (id, v) => { setOk(''); setVals({ ...vals, [id]: v }) }
  return (
    <form className="form" onSubmit={guardar} aria-label="Campos personalizados" style={{ marginTop: 12 }}>
      <h3 style={{ margin: '4px 0' }}>Campos de la organización</h3>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}{ok && <div className="aviso" role="status">{ok}</div>}
      <div className="dos">{campos.map((c) => (
        <label key={c.id}>{c.etiqueta}
          {c.tipo === 'lista' ? <select value={vals[c.id] || ''} onChange={(e) => set(c.id, e.target.value)}><option value="">—</option>{c.opciones.map((o) => <option key={o}>{o}</option>)}</select>
            : c.tipo === 'si_no' ? <select value={vals[c.id] || ''} onChange={(e) => set(c.id, e.target.value)}><option value="">—</option><option value="si">Sí</option><option value="no">No</option></select>
            : <input type={c.tipo === 'fecha' ? 'date' : 'text'} inputMode={c.tipo === 'numero' ? 'decimal' : undefined} maxLength={200} value={vals[c.id] || ''} onChange={(e) => set(c.id, e.target.value)} />}
        </label>))}</div>
      <button>Guardar campos</button>
      <p className="muted" style={{ margin: '4px 0 0' }}>Solo los edita quien puede editar al jugador.</p>
    </form>)
}
