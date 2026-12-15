// Organización (administración) y Centro de posibilidades (todos): configuración de identidad, módulos y títulos; sugerencias por reglas;
// espacio personal (inicio y favoritos) y catálogo de lo que se puede hacer según el rol. Sin IA: las sugerencias son reglas sobre datos que el usuario ya ve.
import { useCallback, useEffect, useState } from 'react'
import { parametrosProcesos, guardarParametrosProcesos, configOrganizacion, guardarConfigOrganizacion, preferencias, guardarPreferencias, sugerencias, descartarSugerencia, posponerSugerencia, restaurarSugerencia } from './db.js'
import { RUTAS, NAV, PIE } from './rutas.jsx'
import { contrasteBlanco, esHex, DEFECTO, TIPOGRAFIAS } from './tema.js'
import { CamposAdmin } from './Campos.jsx'
import { msg } from './Staff.jsx'
import { ConfigIA } from './AsistenteIA.jsx'

const PROTEGIDAS = ['perfil', 'posib', 'organiza', 'hoy', 'resumen']
const Aviso = ({ t }) => (t ? <div className="aviso" role="alert">{t}</div> : null)
const mensaje = (e) => { const m = String(e?.message || e); return /solo administración/.test(m) ? 'Solo administración puede cambiar la configuración.' : /poco contraste/.test(m) ? 'El color principal tiene poco contraste con el texto blanco de la cabecera. Elige uno más oscuro.' : msg(e) }

// ------------------------------------------------------------ Organización
export function Organizacion({ uid, usuario, alCambiar }) {
  const [c, setC] = useState(null)
  const [aviso, setAviso] = useState('')
  const [ok, setOk] = useState('')
  useEffect(() => { configOrganizacion(uid).then(setC).catch((e) => setAviso(mensaje(e))) }, [uid])
  if (usuario.rol !== 'Administración') return <><h1>Organización</h1><div className="aviso">Solo administración configura la organización. La configuración vigente se aplica a todos.</div></>
  if (!c) return <>{aviso ? <Aviso t={aviso} /> : <p>Cargando…</p>}</>
  const cr = contrasteBlanco(c.color_principal)
  const invalido = !esHex(c.color_principal) || !esHex(c.color_acento) || cr < 4.5 || c.nombre.trim().length < 2
  const cambia = (p) => { setOk(''); setC({ ...c, ...p }) }
  const guardar = async (e) => {
    e.preventDefault()
    try { await guardarConfigOrganizacion(uid, c); setAviso(''); setOk('Guardado. Se aplica a todos los usuarios.'); alCambiar?.() } catch (er) { setAviso(mensaje(er)) }
  }
  const secciones = [...NAV.flatMap(([g, es]) => es.flatMap(([, , ids]) => ids.filter((id) => !RUTAS[id].externa).map((id) => [g, id]))), ['Gestión', PIE]]
  return (
    <>
      <h1>Organización</h1>
      <p className="sub">Identidad, secciones visibles y nombres de las secciones. Es <b>una sola organización</b>: no hay datos separados por organización (decisión tomada; se reabre solo si aparece una segunda real).</p>
      <Aviso t={aviso} />{ok && <div className="aviso" role="status">{ok}</div>}
      <form className="form" onSubmit={guardar}>
        <div className="dos">
          <label>Nombre de la organización<input value={c.nombre} onChange={(e) => cambia({ nombre: e.target.value })} maxLength={60} /></label>
          <label>Lema (opcional)<input value={c.lema || ''} onChange={(e) => cambia({ lema: e.target.value })} maxLength={100} /></label>
          <label>Color principal<span style={{ display: 'flex', gap: 8 }}><input type="color" aria-label="Selector de color principal" value={esHex(c.color_principal) ? c.color_principal : '#C8102E'} onChange={(e) => cambia({ color_principal: e.target.value.toUpperCase() })} /><input aria-label="Color principal (hex)" value={c.color_principal} onChange={(e) => cambia({ color_principal: e.target.value })} maxLength={7} /></span></label>
          <label>Color de acento<span style={{ display: 'flex', gap: 8 }}><input type="color" aria-label="Selector de color de acento" value={esHex(c.color_acento) ? c.color_acento : '#FFC400'} onChange={(e) => cambia({ color_acento: e.target.value.toUpperCase() })} /><input aria-label="Color de acento (hex)" value={c.color_acento} onChange={(e) => cambia({ color_acento: e.target.value })} maxLength={7} /></span></label>
        </div>
        <div className="dos">
          <label>Logotipo (PNG, JPEG o WebP, máx. 150 KB)<input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Subir logotipo" onChange={(e) => {
            const f = e.target.files?.[0]; e.target.value = ''
            if (!f) return
            if (!/^image\/(png|jpeg|webp)$/.test(f.type)) { setAviso('El logotipo debe ser PNG, JPEG o WebP (no SVG).'); return }
            if (f.size > 150000) { setAviso('El logotipo pesa demasiado (máximo unos 150 KB).'); return }
            const r = new FileReader(); r.onload = () => { setAviso(''); cambia({ logo: String(r.result) }) }; r.readAsDataURL(f)
          }} /></label>
          <label>Tipografía<select value={c.tipografia} onChange={(e) => cambia({ tipografia: e.target.value })}>{Object.entries(TIPOGRAFIAS).map(([k, [t]]) => <option key={k} value={k}>{t}</option>)}</select></label>
        </div>
        {c.logo && <p><img src={c.logo} alt="Logotipo actual" style={{ height: 40, background: '#fff', padding: 2, borderRadius: 4 }} /> <button type="button" onClick={() => cambia({ logo: null })}>Quitar logotipo</button></p>}
        <p className={cr >= 4.5 ? 'muted' : 'aviso rojo'} role="status">Contraste del color principal con el texto blanco: <b>{cr}:1</b> {cr >= 4.5 ? '(suficiente, mínimo 4,5:1)' : '(insuficiente: mínimo 4,5:1)'}</p>
        <div style={{ background: `linear-gradient(100deg, ${esHex(c.color_principal) ? c.color_principal : '#888'}, ${esHex(c.color_principal) ? c.color_principal : '#888'})`, borderBottom: `4px solid ${esHex(c.color_acento) ? c.color_acento : '#ccc'}`, color: '#fff', padding: '10px 16px', borderRadius: 8 }}>{c.logo && <img src={c.logo} alt="" style={{ height: 24, marginRight: 8, verticalAlign: 'middle', background: '#fff', borderRadius: 3 }} />}<b style={{ fontFamily: (TIPOGRAFIAS[c.tipografia] || TIPOGRAFIAS.sistema)[1] }}>{c.nombre || '—'}</b> {c.lema ? '· ' + c.lema : ''} <span style={{ opacity: .8 }}>(vista previa de la cabecera)</span></div>
        <details style={{ marginTop: 12 }}><summary><b>Secciones visibles</b> ({secciones.length - c.modulos_ocultos.length} de {secciones.length} activas)</summary>
          <p className="muted">Ocultar una sección la quita del menú; los datos no se borran. Perfil, Hoy, Resumen, Centro de posibilidades y Organización no se pueden ocultar.</p>
          <div className="rejilla">{secciones.map(([g, id]) => (
            <label key={id} className="chk"><input type="checkbox" disabled={PROTEGIDAS.includes(id)} checked={!c.modulos_ocultos.includes(id)}
              onChange={(e) => cambia({ modulos_ocultos: e.target.checked ? c.modulos_ocultos.filter((x) => x !== id) : [...c.modulos_ocultos, id] })} /> {c.titulos[id] || RUTAS[id].titulo} <span className="muted">({g})</span></label>))}</div></details>
        <details style={{ marginTop: 8 }}><summary><b>Nombres de las secciones</b> ({Object.keys(c.titulos).length} personalizados)</summary>
          <p className="muted">Deja vacío para usar el nombre original. Solo cambia el nombre en menú y migas; no cambia los textos dentro de cada pantalla.</p>
          <div className="rejilla">{secciones.map(([, id]) => (
            <label key={id}>{RUTAS[id].titulo}<input value={c.titulos[id] || ''} maxLength={40} placeholder={RUTAS[id].titulo}
              onChange={(e) => { const t = { ...c.titulos }; if (e.target.value.trim()) t[id] = e.target.value; else delete t[id]; cambia({ titulos: t }) }} /></label>))}</div></details>
        <p style={{ marginTop: 12 }}>
          <button className="p" disabled={invalido}>Guardar configuración</button>{' '}
          <button type="button" onClick={() => cambia({ nombre: DEFECTO.nombre, lema: null, color_principal: DEFECTO.color_principal, color_acento: DEFECTO.color_acento, modulos_ocultos: [], titulos: {}, logo: null, tipografia: 'sistema' })}>Volver a los valores originales</button>
        </p>
        <p className="muted">No incluido todavía: procesos configurables y varias organizaciones. El logotipo y la tipografía (del sistema, sin descargas) se guardan con el resto.</p>
      </form>
      <ParametrosProcesos uid={uid} />
      <CamposAdmin uid={uid} />
      <ConfigIA uid={uid} />
    </>)
}

// ------------------------------------------------------------ Centro de posibilidades
// Peticiones reales por rol: cada una abre la pantalla donde se hace. No es un asistente en lenguaje natural.
const CATALOGO = [
  { roles: ['Seleccionador'], t: 'Revisar qué jugadores no se han observado en los últimos meses', r: 'agenda' },
  { roles: ['Seleccionador'], t: 'Preparar una convocatoria con el motivo y las observaciones de cada convocado', r: 'conv' },
  { roles: ['Seleccionador'], t: 'Ver la cobertura por puestos de la plantilla', r: 'puestos' },
  { roles: ['Seleccionador'], t: 'Comprobar los puntos ciegos de la red: trimestre de nacimiento y comunidad', r: 'red' },
  { roles: ['Seleccionador'], t: 'Dejar un traspaso de cargo para quien entre después', r: 'traspaso' },
  { roles: ['Seleccionador', 'Analista'], t: 'Buscar en el contenido de los documentos propios y de fuentes externas', r: 'docs' },
  { roles: ['Analista'], t: 'Revisar la agenda de observación pendiente', r: 'agenda' },
  { roles: ['Analista'], t: 'Ver rivales y fichas de scouting', r: 'riv' },
  { roles: ['Analista'], t: 'Consultar los quintetos y sus resultados', r: 'quint' },
  { roles: ['Coordinación', 'Administración'], t: 'Ver el cumplimiento por selección', r: 'cumpl' },
  { roles: ['Coordinación', 'Administración'], t: 'Ver conflictos de calendario entre selecciones', r: 'confl' },
  { roles: ['Coordinación', 'Administración'], t: 'Comprobar quién ha entregado su traspaso', r: 'entregas' },
  { roles: ['Coordinación', 'Administración'], t: 'Ver qué secciones se usan y cuáles no', r: 'uso' },
  { roles: ['Administración'], t: 'Cambiar la identidad, las secciones y los nombres de la plataforma', r: 'organiza' },
  { roles: ['Administración', 'Coordinación'], t: 'Consultar las webs oficiales de las federaciones y su fecha de comprobación', r: 'fuentes' },
  { roles: ['*'], t: 'Subir documentos, un ZIP o una carpeta y compararlos entre versiones', r: 'docs' },
]
const SEL_POR_DEFECTO = 'u18'

export function Posibilidades({ uid, usuario, sel, ir, ocultas = [], titulo = (id) => RUTAS[id]?.titulo, alCambiarPrefs }) {
  const [sug, setSug] = useState(null)
  const [todas, setTodas] = useState([])
  const [pref, setPref] = useState(null)
  const [aviso, setAviso] = useState('')
  const nacional = usuario.rol === 'Administración' || usuario.rol === 'Coordinación'
  const cargar = useCallback(async () => {
    try { setSug(await sugerencias(uid, sel || SEL_POR_DEFECTO)); setTodas((await sugerencias(uid, sel || SEL_POR_DEFECTO, true)).filter((s) => s.oculta)); setPref(await preferencias(uid)); setAviso('') }
    catch (e) { setAviso(mensaje(e)) }
  }, [uid, sel])
  useEffect(() => { cargar() }, [cargar])
  const act = (fn) => async () => { try { await fn(); await cargar() } catch (e) { setAviso(mensaje(e)) } }
  const guardarPref = async (p) => { try { await guardarPreferencias(uid, { ...pref, ...p }); alCambiarPrefs?.(); await cargar() } catch (e) { setAviso(mensaje(e)) } }
  const visible = (r) => RUTAS[r] && !ocultas.includes(r) && (RUTAS[r].ambito !== 'nacional' || nacional)
  const lista = CATALOGO.filter((x) => (x.roles.includes('*') || x.roles.includes(usuario.rol)) && visible(x.r))
  const opciones = Object.keys(RUTAS).filter((r) => !RUTAS[r].externa && visible(r))
  return (
    <>
      <h1>Centro de posibilidades</h1>
      <p className="sub">Qué conviene mirar ahora y qué se puede hacer con la plataforma. Las sugerencias son <b>reglas fijas sobre datos que ya puedes ver</b> (recuentos, nunca nombres de jugadores): no hay IA, no puntúan a nadie y no deciden nada. Pueden estar equivocadas si faltan datos.</p>
      <Aviso t={aviso} />
      <h2>Sugerencias para {sel ? sel.toUpperCase() : '—'}</h2>
      {!sug ? <p>Cargando…</p> : sug.length === 0 ? <p className="muted">Nada pendiente según las reglas actuales.</p> : (
        <ul style={{ listStyle: 'none', padding: 0 }}>{sug.map((s) => (
          <li key={s.clave} className="tarjeta" style={{ marginBottom: 8 }}>
            <b>{s.titulo}</b> — {s.detalle}
            <div className="herr" style={{ marginTop: 6 }}>
              <button className="p" onClick={() => ir(s.ruta)} aria-label={`Abrir ${s.titulo}`}>Abrir</button>
              <button onClick={act(() => posponerSugerencia(uid, s.clave, 7))}>Posponer 7 días</button>
              <button onClick={act(() => descartarSugerencia(uid, s.clave))}>No es relevante</button>
              <button onClick={act(() => guardarPreferencias(uid, { ...pref, sugerencias_desactivadas: [...new Set([...(pref?.sugerencias_desactivadas || []), s.tipo])] }))}>No mostrar este tipo</button>
            </div></li>))}</ul>)}
      {todas.length > 0 && <details><summary>Ocultas ({todas.length})</summary><ul>{todas.map((s) => (
        <li key={s.clave}>{s.titulo} <span className="muted">({s.oculta})</span> <button onClick={act(async () => { await restaurarSugerencia(uid, s.clave); if (s.oculta === 'desactivada') await guardarPreferencias(uid, { ...pref, sugerencias_desactivadas: (pref?.sugerencias_desactivadas || []).filter((t) => t !== s.tipo) }) })}>Volver a mostrar</button></li>))}</ul></details>}

      <h2 style={{ marginTop: 22 }}>Mi espacio</h2>
      {pref && (
        <div className="form">
          <label>Pantalla de inicio<select value={pref.inicio || ''} onChange={(e) => guardarPref({ inicio: e.target.value || null })}><option value="">La de siempre</option>{opciones.map((r) => <option key={r} value={r}>{titulo(r)}</option>)}</select></label>
          <fieldset style={{ border: 0, padding: 0, margin: '6px 0' }}><legend>Tarjetas en la pantalla «Hoy»</legend>
            {[['sugerencias', 'Sugerencias pendientes'], ['favoritos', 'Mis favoritos']].map(([k, t]) => (
              <label key={k} className="chk"><input type="checkbox" checked={(pref.widgets || []).includes(k)} onChange={(e) => guardarPref({ widgets: e.target.checked ? [...(pref.widgets || []), k] : (pref.widgets || []).filter((w) => w !== k) })} /> {t}</label>))}</fieldset>
          <p className="muted" style={{ margin: '6px 0' }}>Favoritos ({pref.favoritos.length} de 8): {pref.favoritos.length ? pref.favoritos.map((f) => <span key={f} className="chip" style={{ marginRight: 6 }}>{titulo(f)} <button aria-label={`Quitar ${titulo(f)} de favoritos`} onClick={() => guardarPref({ favoritos: pref.favoritos.filter((x) => x !== f) })} style={{ border: 0, background: 'none', cursor: 'pointer' }}>×</button></span>) : 'ninguno. Usa «☆ Favorito» en cada pantalla.'}</p>
        </div>)}

      <h2 style={{ marginTop: 22 }}>Qué puedes hacer según tu rol ({usuario.rol})</h2>
      <p className="muted">Cada punto abre la pantalla donde se hace; no se ejecuta nada desde aquí. Solo aparece lo que tu rol puede abrir y que esté activo.</p>
      <ul>{lista.map((x) => <li key={x.t}><a href={'#/' + x.r} onClick={(e) => { e.preventDefault(); ir(x.r) }}>{x.t}</a> <span className="muted">· {titulo(x.r)}</span></li>)}{!lista.length && <li className="muted">Sin propuestas para este rol.</li>}</ul>
    </>)
}

// Parámetros de los procesos (administración): los umbrales que usan las sugerencias. Antes eran supuestos fijos.
function ParametrosProcesos({ uid }) {
  const [v, setV] = useState(null)
  const [ok, setOk] = useState('')
  const [aviso, setAviso] = useState('')
  useEffect(() => { parametrosProcesos(uid).then(setV).catch((e) => setAviso(mensaje(e))) }, [uid])
  if (!v) return null
  const guardar = async (e) => { e.preventDefault(); try { await guardarParametrosProcesos(uid, v.dias_sin_observar, v.dias_fuentes); setAviso(''); setOk('Parámetros guardados. Las sugerencias los usan desde ahora.') } catch (er) { setOk(''); setAviso(/check/i.test(String(er?.message)) ? 'Valores fuera de rango (observación 7–365 días; fuentes 30–730).' : mensaje(er)) } }
  return (
    <section aria-label="Parámetros de procesos" style={{ marginTop: 22 }}>
      <h2>Parámetros de procesos</h2>
      <p className="muted">Umbrales de las sugerencias. No son criterios de ninguna federación: los fija la organización. Los flujos de estados (seguimiento, convocatoria, revisión) no son configurables.</p>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}{ok && <div className="aviso" role="status">{ok}</div>}
      <form className="form" onSubmit={guardar}>
        <div className="dos">
          <label>Días sin observar a un jugador (7–365)<input type="number" min="7" max="365" value={v.dias_sin_observar} onChange={(e) => { setOk(''); setV({ ...v, dias_sin_observar: e.target.value }) }} /></label>
          <label>Días para volver a comprobar una fuente oficial (30–730)<input type="number" min="30" max="730" value={v.dias_fuentes} onChange={(e) => { setOk(''); setV({ ...v, dias_fuentes: e.target.value }) }} /></label>
        </div>
        <button className="p">Guardar parámetros</button>
      </form>
    </section>)
}

// Tarjetas personales para la pantalla «Hoy»: solo las que el usuario ha elegido.
export function PanelPersonal({ uid, sel, ir, titulo = (id) => RUTAS[id]?.titulo }) {
  const [pref, setPref] = useState(null)
  const [sug, setSug] = useState([])
  useEffect(() => { preferencias(uid).then(async (p) => { setPref(p); if ((p.widgets || []).includes('sugerencias')) setSug(await sugerencias(uid, sel)) }).catch(() => setPref(null)) }, [uid, sel])
  if (!pref || !(pref.widgets || []).length) return null
  return (
    <section aria-label="Mi panel" className="tarjeta" style={{ marginBottom: 12 }}>
      <h2 style={{ marginTop: 0 }}>Mi panel</h2>
      {pref.widgets.includes('sugerencias') && <div><b>Sugerencias pendientes</b>{sug.length === 0 ? <span className="muted"> — nada pendiente según las reglas actuales.</span> : <ul>{sug.map((s) => <li key={s.clave}><a href={'#/' + s.ruta} onClick={(e) => { e.preventDefault(); ir(s.ruta) }}>{s.titulo}</a> <span className="muted">— {s.detalle}</span></li>)}</ul>}</div>}
      {pref.widgets.includes('favoritos') && <div><b>Mis favoritos</b>{pref.favoritos.length === 0 ? <span className="muted"> — ninguno todavía.</span> : <div>{pref.favoritos.filter((f) => RUTAS[f]).map((f) => <a key={f} className="chip" style={{ marginRight: 6 }} href={'#/' + f} onClick={(e) => { e.preventDefault(); ir(f) }}>{titulo(f)}</a>)}</div>}</div>}
      <p className="muted" style={{ margin: '6px 0 0' }}>Las tarjetas se eligen en el Centro de posibilidades.</p>
    </section>)
}
