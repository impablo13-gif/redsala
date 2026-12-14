// El entrenamiento en una sola pantalla: asistencia, RPE y tareas de la sesión. Los permisos los decide la base de datos.
import { useCallback, useEffect, useState } from 'react'
import { cargarBase, listarSesiones, leerAsistencia, marcarAsistencia, anotarMotivo, rpeSesion, registrarRpe } from './db.js'
import { RegistroSesion, msg } from './Staff.jsx'
import { AccionesSesion } from './Campo.jsx'

const ESTADOS = [['presente', '✔ Vino'], ['tarde', '◐ Tarde'], ['ausente', '✖ Faltó']]
const MOTIVOS = ['Lesión', 'Enfermedad', 'Molestias', 'Estudios', 'Club', 'Transporte', 'Personal']
const FRANJA = { manana: 'mañana', tarde: 'tarde', unica: 'única' }
const hoy = () => new Date().toISOString().slice(0, 10)
const dia = (s) => s.fecha || s.inicio?.slice(0, 10) || ''
const etiqueta = (s) => `${dia(s) || 'sin fecha'}${s.franja ? ' · ' + FRANJA[s.franja] : ''} · ${s.objetivo_principal}`

export function Entreno({ uid, sel, ir }) {
  const [lista, setLista] = useState(null), [sid, setSid] = useState('')
  const [jugs, setJugs] = useState([]), [asis, setAsis] = useState({}), [rpe, setRpe] = useState(null)   // rpe null: este rol no ve cargas
  const [minutos, setMinutos] = useState(''), [aviso, setAviso] = useState('')
  const s = lista?.find((x) => x.id === sid)

  useEffect(() => {
    listarSesiones(uid, sel).then((l) => { setLista(l); const lejos = (x) => (dia(x) ? Math.abs(Date.parse(dia(x)) - Date.parse(hoy())) : Infinity); setSid([...l].sort((a, b) => lejos(a) - lejos(b))[0]?.id || '') }).catch((e) => { setLista([]); setAviso(msg(e)) })
    cargarBase(uid).then((b) => setJugs(b.jugadores.filter((j) => j.seleccion === sel))).catch((e) => setAviso(msg(e)))
  }, [uid, sel])

  const cargar = useCallback(async () => {
    if (!sid) return
    setAsis(Object.fromEntries((await leerAsistencia(uid, sid)).map((a) => [a.jugador_id, a])))
    setRpe(await rpeSesion(uid, sid).then((f) => Object.fromEntries(f.map((x) => [x.jugador_id, x]))).catch(() => null))
  }, [uid, sid])
  useEffect(() => { setAsis({}); setRpe(null); setMinutos(''); cargar().catch((e) => setAviso(msg(e))) }, [cargar])

  const ejecuta = async (fn) => { setAviso(''); try { await fn(); await cargar() } catch (e) { setAviso(msg(e)) } }
  const marca = (ids, estado) => ejecuta(() => marcarAsistencia(uid, sid, ids, estado))
  const anota = (jid, valor) => {
    const antes = rpe[jid]
    if (valor === '' || Number(valor) === antes?.rpe) return
    const min = minutos || antes?.minutos || s.duracion_min
    if (!min) { setAviso('Indica los minutos de la sesión arriba para guardar el RPE.'); return }
    ejecuta(() => registrarRpe(uid, sid, jid, valor, min))
  }

  if (!lista) return <p className="muted">Cargando…</p>
  if (!lista.length) return (
    <div className="tarjeta"><h1 style={{ marginTop: 0 }}>Entrenamiento</h1>{aviso && <div className="aviso" role="alert">{aviso}</div>}
      <p className="muted">Todavía no hay sesiones en esta selección.</p><button className="p" onClick={() => ir('micro')}>Programar una sesión</button></div>)

  const vinieron = jugs.filter((j) => asis[j.id] && asis[j.id].estado !== 'ausente').length
  return (
    <div>
      <h1>Entrenamiento</h1>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      <div className="tarjeta">
        <label>Sesión <select value={sid} onChange={(e) => setSid(e.target.value)} style={{ maxWidth: '100%' }}>{lista.map((x) => <option key={x.id} value={x.id}>{etiqueta(x)}</option>)}</select></label>
        {rpe && <label> Minutos <input type="number" min="1" max="300" style={{ width: 72 }} value={minutos} placeholder={s?.duracion_min ?? ''} onChange={(e) => setMinutos(e.target.value)} /></label>}
      </div>

      {s && <AccionesSesion key={'a' + s.id} uid={uid} sel={sel} selNombre={sel.toUpperCase()} sesion={s} />}

      <div className="tarjeta" style={{ marginTop: 10 }} role="region" aria-label="Asistencia y RPE">
        <h2 style={{ marginTop: 0 }}>Asistencia{rpe ? ' y RPE' : ''} <span className="muted">· {vinieron} de {jugs.length}</span></h2>
        <button onClick={() => marca(jugs.filter((j) => !asis[j.id]).map((j) => j.id), 'presente')}>Marcar el resto como presentes</button>
        <datalist id="motivos">{MOTIVOS.map((m) => <option key={m} value={m} />)}</datalist>
        <ul className="lista">{jugs.map((j) => {
          const nombre = `${j.nombre} ${j.apellidos}`, marcado = asis[j.id]?.estado, motivo = asis[j.id]?.motivo || ''
          return (
            <li key={j.id} style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
              <b style={{ flex: '1 1 160px' }}>{nombre}</b>
              <span role="group" aria-label={`Asistencia de ${nombre}`} style={{ display: 'flex', gap: 4 }}>
                {ESTADOS.map(([k, t]) => <button key={k} className={marcado === k ? 'on' : ''} aria-pressed={marcado === k} style={{ padding: '6px 8px' }} onClick={() => marca([j.id], marcado === k ? null : k)}>{t}</button>)}</span>
              {rpe && <input key={'r' + sid + (rpe[j.id]?.rpe ?? '')} type="number" inputMode="numeric" min="1" max="10" placeholder="RPE" aria-label={`RPE de ${nombre}`} style={{ width: 58 }}
                defaultValue={rpe[j.id]?.rpe ?? ''} disabled={marcado === 'ausente'} onBlur={(e) => anota(j.id, e.target.value)} />}
              {marcado && marcado !== 'presente' && <input key={'m' + sid + motivo} list="motivos" maxLength={200} aria-label={`Motivo de ${nombre}`} placeholder="Falta el motivo" style={{ flex: '1 1 100%' }}
                defaultValue={motivo} onBlur={(e) => e.target.value.trim() !== motivo && ejecuta(() => anotarMotivo(uid, sid, j.id, e.target.value))} />}
            </li>)
        })}</ul>
      </div>

      {sid && <RegistroSesion key={sid} uid={uid} sid={sid} />}
    </div>)
}
