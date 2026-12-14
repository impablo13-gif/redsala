// Creador de tareas y sesiones dentro de RedSala: parte de lo que se quiere entrenar (el modelo de juego de la selección),
// crea la tarea, la enlaza con ese elemento, permite dibujarla en la pizarra y la añade a una sesión. Todo con las funciones de siempre:
// los permisos y las reglas (sin datos de salud, visibilidad…) los sigue decidiendo la base de datos.
import { useCallback, useEffect, useState } from 'react'
import { SELECCIONES, TIPOS_TAREA, OPOSICION, listarModelos, detalleModelo, crearTarea, vincularTareaModelo, listarSesiones, crearSesion, anadirTareaSesion } from './db.js'

const SEL = Object.fromEntries(SELECCIONES)
const VACIA = { nombre: '', tipo: 'integrada', objetivo: '', n_jugadores: '', espacio: '', material: '', duracion_min: '', desarrollo: '', consignas: '', normas_provocacion: '', variantes: '', progresiones: '', errores_previstos: '', correcciones: '', oposicion: 'activa', visibilidad: 'seleccion' }

function mensaje(e) {
  const m = String(e?.message || e)
  if (/datos de salud/.test(m)) return 'El texto parece contener datos de salud: RedSala no los almacena. Reformúlalo sin ellos.'
  if (/row-level security|permission denied/.test(m)) return 'Tu rol no permite esta acción. Lo decide la base de datos, no la pantalla.'
  if (/check/i.test(m)) return 'Algún valor no es válido (revisa duración y longitudes).'
  return m
}

export default function Creador({ uid, sel, ir }) {
  const [elementos, setElementos] = useState(null)
  const [elem, setElem] = useState('')
  const [t, setT] = useState(VACIA)
  const [creada, setCreada] = useState(null)       // { id, nombre, enlazada }
  const [sesiones, setSesiones] = useState([])
  const [sesion, setSesion] = useState('')
  const [nuevaSes, setNuevaSes] = useState({ objetivo: '', duracion: '' })
  const [aviso, setAviso] = useState('')
  const [ok, setOk] = useState('')
  const [modo, setModo] = useState('mano')

  const cargar = useCallback(async () => {
    try {
      const { filas } = await listarModelos(uid, sel)
      const m = filas.find((x) => x.estado === 'publicado') || filas.find((x) => x.estado === 'borrador')
      if (m) { const d = await detalleModelo(uid, m.id); setElementos(d.elementos.filter((e) => ['principio', 'subprincipio', 'sistema'].includes(e.tipo)).map((e) => ({ ...e, tareas: d.cobertura[e.id]?.tareas || 0 })).sort((a, b) => a.tareas - b.tareas)) } else setElementos([])
      setSesiones(await listarSesiones(uid, sel))
    } catch (e) { setElementos([]); setAviso(mensaje(e)) }
  }, [uid, sel])
  useEffect(() => { cargar() }, [cargar])

  const elegir = (id) => {
    setElem(id)
    const e = elementos.find((x) => x.id === id)
    if (e && !t.objetivo) setT({ ...t, objetivo: `Trabajar: ${e.titulo}` })
  }
  const set = (k) => (ev) => setT({ ...t, [k]: ev.target.value })
  const crear = async (ev) => {
    ev.preventDefault(); setAviso(''); setOk('')
    try {
      const id = await crearTarea(uid, { ...t, seleccion_id: sel }, [])
      let enlazada = false
      if (elem) { try { await vincularTareaModelo(uid, elem, id); enlazada = true } catch (e) { setAviso('La tarea se creó, pero no se pudo enlazar con el modelo: ' + mensaje(e)) } }
      setCreada({ id, nombre: t.nombre, enlazada }); setSesion('')
      await cargar()
    } catch (e) { setAviso(mensaje(e)) }
  }
  const aSesion = async () => {
    setAviso(''); setOk('')
    try {
      let sid = sesion
      if (sesion === 'nueva') sid = await crearSesion(uid, { seleccion: sel, objetivo: nuevaSes.objetivo, duracion: nuevaSes.duracion })
      if (!sid) return
      await anadirTareaSesion(uid, sid, creada.id, null)
      setOk('Tarea añadida a la sesión.'); await cargar()
    } catch (e) { setAviso(mensaje(e)) }
  }
  const dibujar = () => { try { sessionStorage.setItem('redsala.pizarra', JSON.stringify({ doc: 'Tarea · ' + creada.nombre })) } catch (e) { /* sin petición */ } ir('pizarras') }
  const otra = () => { setCreada(null); setT(VACIA); setElem(''); setOk(''); setAviso('') }

  if (!elementos) return <p className="muted">Cargando…</p>
  return (
    <>
      <h1>Creador de tareas y sesiones · {SEL[sel]}</h1>
      <p className="sub">Crea una tarea partiendo de lo que quieres entrenar, dibújala en la pizarra y añádela a una sesión. Sin salir de RedSala.</p>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      {ok && <div className="aviso" role="status" style={{ borderLeftColor: 'var(--ok)' }}>{ok}</div>}

      <div className="herr" role="tablist" aria-label="Cómo quieres crear la tarea">
        <button role="tab" aria-selected={modo === 'mano'} className={modo === 'mano' ? 'on' : ''} onClick={() => setModo('mano')}>Crear a mano</button>
        <button role="tab" aria-selected={modo === 'prompt'} className={modo === 'prompt' ? 'on' : ''} onClick={() => setModo('prompt')}>Preparar un prompt para una IA externa</button>
      </div>
      {modo === 'prompt' ? <PromptIA sel={sel} elementos={elementos} /> : !creada ? (
        <form className="tarjeta form" onSubmit={crear}>
          <h2>1. Qué se entrena</h2>
          {elementos.length ? (
            <label>Elemento del modelo de juego (opcional; aparecen primero los que aún no se entrenan)
              <select value={elem} onChange={(e) => elegir(e.target.value)}><option value="">Sin vincular al modelo</option>
                {elementos.map((e) => <option key={e.id} value={e.id}>{e.tareas === 0 ? '● ' : ''}{e.titulo} — {e.tareas} tarea(s)</option>)}</select></label>
          ) : <p className="muted" style={{ margin: 0 }}>Esta selección aún no tiene modelo de juego (o no hay principios). Puedes crear la tarea igualmente; para enlazarla, construye antes el modelo en «Modelo de juego».</p>}

          <h2 style={{ marginTop: 14 }}>2. La tarea</h2>
          <div className="dos">
            <label>Nombre<input required minLength={2} maxLength={120} value={t.nombre} onChange={set('nombre')} /></label>
            <label>Tipo<select value={t.tipo} onChange={set('tipo')}>{TIPOS_TAREA.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          </div>
          <label>Objetivo<input required maxLength={300} value={t.objetivo} onChange={set('objetivo')} /></label>
          <div className="dos">
            <label>Oposición<select value={t.oposicion} onChange={set('oposicion')}>{OPOSICION.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>Duración (min)<input type="number" min="1" max="180" value={t.duracion_min} onChange={set('duracion_min')} /></label>
          </div>
          <div className="dos">
            <label>Nº de jugadores<input maxLength={60} value={t.n_jugadores} onChange={set('n_jugadores')} placeholder="Ej.: 3c3 + porteros" /></label>
            <label>Espacio<input maxLength={120} value={t.espacio} onChange={set('espacio')} placeholder="Ej.: media pista" /></label>
          </div>
          <label>Material<input maxLength={200} value={t.material} onChange={set('material')} /></label>
          <label>Desarrollo<textarea rows={3} maxLength={2000} value={t.desarrollo} onChange={set('desarrollo')} /></label>
          <label>Consignas<textarea rows={2} maxLength={1000} value={t.consignas} onChange={set('consignas')} /></label>
          <label>Normas o provocaciones<textarea rows={2} maxLength={1000} value={t.normas_provocacion} onChange={set('normas_provocacion')} /></label>
          <div className="dos">
            <label>Errores previstos<textarea rows={2} maxLength={1000} value={t.errores_previstos} onChange={set('errores_previstos')} /></label>
            <label>Correcciones<textarea rows={2} maxLength={1000} value={t.correcciones} onChange={set('correcciones')} /></label>
          </div>
          <div className="dos">
            <label>Variantes<textarea rows={2} maxLength={1000} value={t.variantes} onChange={set('variantes')} /></label>
            <label>Progresiones<textarea rows={2} maxLength={1000} value={t.progresiones} onChange={set('progresiones')} /></label>
          </div>
          <p className="muted" style={{ margin: 0 }}>La tarea se guarda visible para tu selección. Sin nombres de jugadores ni datos de salud.</p>
          <div className="herr"><button className="p" type="submit">Crear tarea</button></div>
        </form>
      ) : (
        <section className="tarjeta" style={{ display: 'grid', gap: 12 }}>
          <h2 style={{ margin: 0 }}>Tarea creada: {creada.nombre}</h2>
          <p style={{ margin: 0 }}>{creada.enlazada ? 'Queda enlazada con el elemento del modelo de juego y cuenta ya en su cobertura.' : 'No está enlazada con el modelo de juego.'}</p>
          <div>
            <h3 style={{ margin: '0 0 6px' }}>3. Dibujarla</h3>
            <button onClick={dibujar}>Abrir la pizarra 2D para esta tarea</button>
            <p className="muted" style={{ margin: '6px 0 0' }}>Se abre un documento de pizarras llamado «Tarea · {creada.nombre}». Los dibujos se guardan solo en este navegador (no en la base de datos): usa Exportar para conservarlos o compartirlos.</p>
          </div>
          <div>
            <h3 style={{ margin: '0 0 6px' }}>4. Añadirla a una sesión</h3>
            <div className="herr" style={{ margin: 0 }}>
              <select aria-label="Sesión" value={sesion} onChange={(e) => setSesion(e.target.value)}><option value="">Elige una sesión…</option>{sesiones.map((s) => <option key={s.id} value={s.id}>{(s.objetivo_principal || 'Sesión sin objetivo')}{s.inicio ? ' · ' + String(s.inicio).slice(0, 10) : ''}</option>)}<option value="nueva">+ Crear una sesión nueva</option></select>
              {sesion === 'nueva' && <><input aria-label="Objetivo de la sesión" placeholder="Objetivo de la sesión" maxLength={200} value={nuevaSes.objetivo} onChange={(e) => setNuevaSes({ ...nuevaSes, objetivo: e.target.value })} />
                <input aria-label="Duración de la sesión" type="number" min="1" max="240" placeholder="Min" style={{ width: 80 }} value={nuevaSes.duracion} onChange={(e) => setNuevaSes({ ...nuevaSes, duracion: e.target.value })} /></>}
              <button className="p" disabled={!sesion || (sesion === 'nueva' && !nuevaSes.objetivo.trim())} onClick={aSesion}>Añadir a la sesión</button>
            </div>
          </div>
          <div className="herr" style={{ margin: 0 }}><button onClick={otra}>Crear otra tarea</button><button onClick={() => ir('bib')}>Ver la biblioteca de tareas</button><button onClick={() => ir('ses')}>Ver las sesiones</button></div>
        </section>)}
    </>)
}

// ---------------------------------------------------------------- Prompt para una IA externa (RedSala no lo envía a ningún sitio)
const SALUD = /lesi|enferm|diagn|medic|asma|alerg|tdah|psicol|discapac/i
const ESPACIOS = [['pista completa (40×20 m)', 'Pista completa'], ['media pista (20×20 m)', 'Media pista'], ['zona reducida (aprox. 10×20 m)', 'Zona reducida']]
function PromptIA({ sel, elementos }) {
  const [p, setP] = useState({ elem: '', libre: '', nivel: 'intermedio', jug: 8, port: 2, esp: ESPACIOS[1][0], dur: 15, opos: 'activa', ctx: '', sesion: false })
  const [copiado, setCopiado] = useState(false)
  const set = (k) => (ev) => setP({ ...p, [k]: ev.target.type === 'checkbox' ? ev.target.checked : ev.target.value })
  const e = elementos.find((x) => x.id === p.elem)
  const contenido = e ? e.titulo + (e.descripcion ? ' — ' + e.descripcion : '') : p.libre
  const texto = [
    'Eres un entrenador especialista en fútbol sala de formación y selecciones. Diseña ' + (p.sesion ? 'UNA SESIÓN completa' : 'UNA TAREA') + ' para la selección ' + SEL[sel] + ' (nivel del grupo: ' + p.nivel + ').',
    'Contenido a trabajar: ' + (contenido || '(indícalo)') + '.',
    'Condiciones: ' + p.jug + ' jugadores de campo y ' + p.port + ' porteros; espacio: ' + p.esp + '; duración: ' + p.dur + ' minutos; oposición: ' + (OPOSICION.find(([k]) => k === p.opos)?.[1] || p.opos).toLowerCase() + '.',
    p.ctx ? 'Contexto adicional: ' + p.ctx : '',
    'Usa la terminología propia del fútbol sala (portero, cierre, ala, pívot; sistemas 3-1, 4-0; dualidades, bloqueos, permutas). No traslades conceptos del fútbol 11.',
    'Entrega: nombre, objetivo, organización y espacio, desarrollo paso a paso, reglas y reglas de provocación, errores previstos y correcciones, puntos de coaching, variantes y progresiones. No inventes datos de jugadores ni estadísticas.',
  ].filter(Boolean).join('\n\n')
  const copiar = async () => { try { await navigator.clipboard.writeText(texto); setCopiado(true); setTimeout(() => setCopiado(false), 2000) } catch (x) { /* sin portapapeles */ } }
  return (
    <section className="tarjeta form">
      <div className="aviso rojo"><b>Privacidad.</b> El prompt lo pegas tú en un servicio externo. Incluye solo datos del grupo (categoría, número, nivel). Nunca nombres, fotos, datos de salud ni nada identificable de jugadores. RedSala no envía nada ni guarda el resultado.</div>
      <label>Elemento del modelo de juego a trabajar
        <select value={p.elem} onChange={set('elem')}><option value="">Otro (lo escribo yo)</option>{elementos.map((x) => <option key={x.id} value={x.id}>{x.tareas === 0 ? '● ' : ''}{x.titulo}</option>)}</select></label>
      {!p.elem && <label>Contenido<input maxLength={200} value={p.libre} onChange={set('libre')} placeholder="Ej.: salida de presión con el portero" /></label>}
      <div className="dos">
        <label>Nivel del grupo<select value={p.nivel} onChange={set('nivel')}>{['iniciación', 'intermedio', 'alto rendimiento', 'grupo mixto'].map((v) => <option key={v}>{v}</option>)}</select></label>
        <label>Espacio<select value={p.esp} onChange={set('esp')}>{ESPACIOS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      </div>
      <div className="dos">
        <label>Jugadores de campo<input type="number" min="4" max="20" value={p.jug} onChange={set('jug')} /></label>
        <label>Porteros<input type="number" min="0" max="4" value={p.port} onChange={set('port')} /></label>
      </div>
      <div className="dos">
        <label>Duración (min)<input type="number" min="5" max="120" value={p.dur} onChange={set('dur')} /></label>
        <label>Oposición<select value={p.opos} onChange={set('opos')}>{OPOSICION.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      </div>
      <label className="chk"><input type="checkbox" checked={p.sesion} onChange={set('sesion')} /> Quiero una sesión completa, no una sola tarea</label>
      <label>Contexto opcional (sin nombres ni datos de salud)<textarea maxLength={600} rows={2} value={p.ctx} onChange={set('ctx')} /></label>
      {SALUD.test(p.ctx + ' ' + p.libre) && <div className="aviso" role="alert">Tu texto parece mencionar salud u otros datos personales. No los incluyas: el prompt se pega en un servicio externo.</div>}
      <label>Tu prompt<textarea readOnly rows={9} value={texto} onFocus={(ev) => ev.target.select()} /></label>
      <div className="herr"><button className="p" onClick={copiar}>{copiado ? 'Copiado' : 'Copiar prompt'}</button><span className="muted">Pégalo en el chatbot que uses y, con el resultado, vuelve a «Crear a mano» para guardarlo como tarea.</span></div>
    </section>)
}
