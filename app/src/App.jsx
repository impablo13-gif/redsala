import { useEffect, useMemo, useRef, useState } from 'react'
import { USUARIOS, SELECCIONES, registrarUso, configOrganizacion, preferencias, guardarPreferencias, sugerencias } from './db.js'
import { aplicarTema, DEFECTO } from './tema.js'
import { NAV, PIE, RUTAS } from './rutas.jsx'
import { BuscadorGlobal } from './Busqueda.jsx'
import ApunteRapido from './ApunteRapido.jsx'

const COLOR = { u15: '#8b5cf6', u17: '#0ea5a4', u18: '#f2542d', u19: '#d99a00', u21: '#2f6fde', u23: '#5b2a86' }
const rutaDeHash = () => { const h = window.location.hash.replace(/^#\/?/, ''); return RUTAS[h]?.comp ? h : 'hoy' }

export default function App() {
  const [uid, setUid] = useState(USUARIOS[3].id)
  const usuario = USUARIOS.find((u) => u.id === uid)
  const [sel, setSel] = useState(usuario.sel || 'u18')
  const [ruta, setRuta] = useState(rutaDeHash())
  const [menu, setMenu] = useState(false)
  const [enLinea, setEnLinea] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  useEffect(() => { const a = () => setEnLinea(true), b = () => setEnLinea(false); window.addEventListener('online', a); window.addEventListener('offline', b); return () => { window.removeEventListener('online', a); window.removeEventListener('offline', b) } }, [])
  const [obsRapida, setObsRapida] = useState(false)
  const [cfg, setCfg] = useState(DEFECTO)
  const [prefs, setPrefs] = useState({ inicio: null, favoritos: [] })
  const [version, setVersion] = useState(0)          // se incrementa al guardar configuración o preferencias
  const nacional = usuario.rol === 'Administración' || usuario.rol === 'Coordinación'
  const [pabellon, setPabellon] = useState(() => { try { return localStorage.getItem('redsala.pabellon') === '1' } catch { return false } })
  useEffect(() => {
    document.documentElement.classList.toggle('pabellon', pabellon)
    try { localStorage.setItem('redsala.pabellon', pabellon ? '1' : '0') } catch { /* sin almacenamiento */ }
  }, [pabellon])

  useEffect(() => { const f = () => { setRuta(rutaDeHash()); setMenu(false); window.scrollTo(0, 0) }; window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f) }, [])
  useEffect(() => { let vivo = true; configOrganizacion(uid).then((c) => { if (vivo) setCfg(aplicarTema(c)) }).catch(() => {}); preferencias(uid).then((p) => { if (vivo) setPrefs(p) }).catch(() => {}); return () => { vivo = false } }, [uid, version])
  const [nSug, setNSug] = useState(0)
  useEffect(() => { let vivo = true; sugerencias(uid, sel).then((s) => { if (vivo) setNSug(s.length) }).catch(() => { if (vivo) setNSug(0) }); return () => { vivo = false } }, [uid, sel, ruta, version])
  const inicial = useRef(true)
  useEffect(() => { if (inicial.current && prefs.inicio && !window.location.hash && RUTAS[prefs.inicio]) { inicial.current = false; window.location.hash = '/' + prefs.inicio } }, [prefs])
  useEffect(() => { registrarUso(uid, ruta) }, [uid, ruta])   // solo la sección y el día; ver sql/35
  const ir = (r) => { window.location.hash = '/' + r }
  const cambiarUsuario = (id) => { setUid(id); const u = USUARIOS.find((x) => x.id === id); if (u.sel) setSel(u.sel); const r = RUTAS[ruta]; if (r?.ambito === 'nacional' && !(u.rol === 'Administración' || u.rol === 'Coordinación')) ir('hoy') }
  const def = RUTAS[ruta]
  const titulo = (id) => cfg.titulos?.[id] || RUTAS[id]?.titulo
  const oculta = cfg.modulos_ocultos.includes(ruta)
  const esFav = prefs.favoritos.includes(ruta)
  const alternarFav = async () => { const favoritos = esFav ? prefs.favoritos.filter((f) => f !== ruta) : [...prefs.favoritos, ruta].slice(0, 8); await guardarPreferencias(uid, { ...prefs, favoritos }); setVersion((v) => v + 1) }
  const Pantalla = def.comp
  const visible = (id) => !!RUTAS[id] && (RUTAS[id].ambito !== 'nacional' || nacional) && !cfg.modulos_ocultos.includes(id)
  // Entradas con al menos una sección visible; la entrada abre la primera visible que no sea un enlace externo.
  const grupos = useMemo(() => NAV.map(([g, es]) => [g, es.map(([etiqueta, Icono, ids]) => ({ etiqueta: cfg.titulos?.[ids[0]] || etiqueta, Icono, todas: ids, ids: ids.filter(visible) })).filter((e) => e.ids.some((id) => !RUTAS[id].externa))]).filter(([, es]) => es.length), [nacional, cfg])
  const grupoActivo = NAV.find(([, es]) => es.some(([, , ids]) => ids.includes(ruta)))
  const entrada = grupos.flatMap(([, es]) => es).find((e) => e.todas.includes(ruta))
  const favoritos = prefs.favoritos.filter(visible)
  const enlace = (id, contenido, extra) => RUTAS[id].externa
    ? <a key={id} href={RUTAS[id].externa} target="_blank" rel="noopener noreferrer" title="Se abre en otra pestaña">{contenido} ↗</a>
    : <a key={id} href={'#/' + id} className={ruta === id ? 'on' : ''} aria-current={ruta === id ? 'page' : undefined} {...extra}>{contenido}</a>

  return (
    <div className={'app' + (menu ? ' abierto' : '')}>
      <a className="saltar" href="#contenido" onClick={(e) => { e.preventDefault(); document.getElementById('contenido')?.focus() }}>Saltar al contenido</a>
      <header className="barra-movil">
        <button className="hamb" onClick={() => setMenu(!menu)} aria-label="Menú" aria-expanded={menu}>☰</button>
        <span className="nombre">{cfg.nombre}</span>
        <button className="sel-corta" onClick={() => setMenu(true)} title="Cambiar de selección"><span className="punto" style={{ background: COLOR[sel] }} />{sel.toUpperCase()}</button>
      </header>
      <aside className="lateral" aria-label="Navegación principal">
        <a className="marca" href="#/hoy" aria-label={cfg.nombre + ', ir al inicio'}>
          {cfg.logo ? <img className="logo-org" src={cfg.logo} alt="" /> : <svg viewBox="0 0 64 64" role="img" aria-label="RedSala"><circle cx="32" cy="32" r="17" fill="none" stroke="#F6F3EE" strokeWidth="3" /><g fill="#FFC400"><circle cx="32" cy="12" r="5" /><circle cx="51" cy="26" r="5" /><circle cx="44" cy="49" r="5" /><circle cx="20" cy="49" r="5" /><circle cx="13" cy="26" r="5" /></g></svg>}
          <div title={cfg.lema || ''}>{cfg.nombre}<small>Prototipo · datos sintéticos</small></div>
        </a>
        <label className="sel-activa"><span className="punto" style={{ background: COLOR[sel] }} />Selección activa
          <select value={sel} onChange={(e) => setSel(e.target.value)} aria-label="Selección activa">{SELECCIONES.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
        <BuscadorGlobal uid={uid} ir={ir} />
        <div className="menu">
          {favoritos.length > 0 && <div><div className="grp">Favoritos</div>{favoritos.map((id) => enlace(id, <><span className="ico">★</span>{titulo(id)}</>))}</div>}
          {grupos.map(([g, es]) => (
            <div key={g}>
              <div className="grp">{g}</div>
              {es.map(({ etiqueta, Icono, ids, todas }) => <a key={todas[0]} href={'#/' + ids.find((id) => !RUTAS[id].externa)} className={todas.includes(ruta) ? 'on' : ''}><Icono className="ico" size={17} aria-hidden="true" />{etiqueta}</a>)}
            </div>))}
        </div>
        <div className="pie-lateral">
          <label>Ver como <select value={uid} onChange={(e) => cambiarUsuario(e.target.value)} aria-label="Usuario de prueba">{USUARIOS.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select></label>
          <div className="pie-botones">
            <button className="obs-rapida" onClick={() => setObsRapida(true)} title="Apuntar al momento una observación, una tarea o una nota de voz">＋ Apuntar</button>
            <button aria-pressed={pabellon} onClick={() => setPabellon(!pabellon)} title="Letra y botones grandes, para usar con prisa o de pie en el pabellón">▣ Pabellón{pabellon ? ' (activo)' : ''}</button>
            {nSug > 0 && <a href="#/posib" aria-label={`Sugerencias pendientes: ${nSug}`} title="Sugerencias pendientes (solo dentro de la aplicación)">🔔 {nSug}</a>}
          </div>
          <div className="pie-estado">{enlace(PIE, titulo(PIE))}<span className="tag">{usuario.rol}</span><span className={'red ' + (enLinea ? 'on' : 'off')} role="status">{enLinea ? '● En línea' : '○ Sin conexión · tus datos están en este dispositivo'}</span></div>
        </div>
      </aside>
      <div className="velo" onClick={() => setMenu(false)} />
      <div className="columna">
        <main className="pagina" id="contenido" tabIndex={-1}>
          {entrada && entrada.ids.length > 1 && <nav className="secciones" aria-label={'Secciones de ' + entrada.etiqueta}>{entrada.ids.map((id) => enlace(id, titulo(id)))}</nav>}
          <nav className="migas" aria-label="Migas de pan"><span>{grupoActivo?.[0] || 'RedSala'}</span><span aria-hidden="true"> › </span><span aria-current="page">{titulo(ruta)}</span>{!def.externa && <button className="obs-rapida" style={{ marginLeft: 12 }} aria-pressed={esFav} onClick={alternarFav} title="Añadir o quitar de favoritos (máximo 8)">{esFav ? '★ Favorito' : '☆ Favorito'}</button>}</nav>
          <div className="aviso rojo" title="La base de datos (mismo esquema y permisos que sql/) vive solo en este navegador; los permisos los comprueba la base de datos, no la pantalla."><b>Entorno de pruebas:</b> datos <b>inventados</b>, solo en este navegador; nada es información oficial. No introduzcas datos de personas reales.</div>
          {oculta && !['perfil', 'posib', 'organiza', 'hoy', 'resumen'].includes(ruta)
            ? <div className="aviso">Esta sección está oculta por la configuración de la organización. Los datos no se han borrado.</div>
            : <Pantalla key={ruta + sel + uid} uid={uid} usuario={usuario} sel={sel} setSel={setSel} ir={ir} ocultas={cfg.modulos_ocultos} titulo={titulo} alCambiar={() => setVersion((v) => v + 1)} alCambiarPrefs={() => setVersion((v) => v + 1)} />}
        </main>
      </div>
      <nav className="inferior" aria-label="Accesos rápidos">
        {(['Fisioterapeuta', 'Médico'].includes(usuario.rol) ? ['panel', 'salud', 'hoy'] : nacional ? ['panel', 'resumen', 'cumpl'] : ['hoy', 'entreno', 'micro', 'panel'])
          .filter((id) => RUTAS[id] && !cfg.modulos_ocultos.includes(id)).map((id) => (
            <a key={id} href={'#/' + id} className={ruta === id ? 'on' : ''} aria-current={ruta === id ? 'page' : undefined}>
              <span className="ico" aria-hidden="true">{RUTAS[id].icono}</span><span>{{ panel: 'Panel', hoy: 'Hoy', micro: 'Semana', entreno: 'Entreno', salud: 'Salud', inf: 'Informes', resumen: 'Inicio', cumpl: 'Cumplim.' }[id] || titulo(id)}</span></a>))}
        <button onClick={() => setMenu(!menu)} aria-label="Más secciones" aria-expanded={menu}><span className="ico" aria-hidden="true">☰</span><span>Más</span></button>
      </nav>
      {obsRapida && <ApunteRapido uid={uid} sel={sel} cerrar={() => setObsRapida(false)} />}
    </div>)
}
