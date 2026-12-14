import { useEffect, useMemo, useRef, useState } from 'react'
import { USUARIOS, SELECCIONES, registrarUso, configOrganizacion, preferencias, guardarPreferencias, sugerencias } from './db.js'
import { aplicarTema, DEFECTO } from './tema.js'
import { NAV, RUTAS } from './rutas.jsx'
import { BuscadorGlobal, ObservacionRapida } from './Busqueda.jsx'

const COLOR = { u15: '#8b5cf6', u17: '#0ea5a4', u18: '#f2542d', u19: '#d99a00', u21: '#2f6fde', u23: '#5b2a86' }
const rutaDeHash = () => { const h = window.location.hash.replace(/^#\/?/, ''); return RUTAS[h] ? h : 'hoy' }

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
  const grupos = useMemo(() => NAV.map(([g, ids]) => [g, ids.filter((id) => (RUTAS[id].ambito !== 'nacional' || nacional) && !cfg.modulos_ocultos.includes(id))]).filter(([, ids]) => ids.length), [nacional, cfg])

  return (
    <div className={'app' + (menu ? ' abierto' : '')}>
      <a className="saltar" href="#contenido" onClick={(e) => { e.preventDefault(); document.getElementById('contenido')?.focus() }}>Saltar al contenido</a>
      <header className="cabecera">
        <button className="hamb" onClick={() => setMenu(!menu)} aria-label="Menú">☰</button>
        <a className="marca" href="#/hoy" aria-label={cfg.nombre + ', ir al inicio'}>
          {cfg.logo ? <img className="logo-org" src={cfg.logo} alt="" /> : <svg viewBox="0 0 64 64" role="img" aria-label="RedSala"><circle cx="32" cy="32" r="17" fill="none" stroke="#F6F3EE" strokeWidth="3" /><g fill="#FFC400"><circle cx="32" cy="12" r="5" /><circle cx="51" cy="26" r="5" /><circle cx="44" cy="49" r="5" /><circle cx="20" cy="49" r="5" /><circle cx="13" cy="26" r="5" /></g></svg>}
          <div title={cfg.lema || ''}>{cfg.nombre}<small>Prototipo · datos sintéticos</small></div>
        </a>
        <label className="sel-activa"><span className="punto" style={{ background: COLOR[sel] }} />Selección activa
          <select value={sel} onChange={(e) => setSel(e.target.value)} aria-label="Selección activa">{SELECCIONES.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
        <span style={{ flex: 1 }} />
        {nSug > 0 && <a className="obs-rapida" href="#/posib" aria-label={`Sugerencias pendientes: ${nSug}`} title="Sugerencias pendientes (solo dentro de la aplicación)">🔔 {nSug}</a>}
        <BuscadorGlobal uid={uid} ir={ir} />
        <button className="obs-rapida" onClick={() => setObsRapida(true)} title="Registrar una observación al momento">＋ Observación</button>
        <button className="obs-rapida" aria-pressed={pabellon} onClick={() => setPabellon(!pabellon)} title="Letra y botones grandes, para usar con prisa o de pie en el pabellón">▣ Pabellón{pabellon ? ' (activo)' : ''}</button>
        <label>Ver como <select value={uid} onChange={(e) => cambiarUsuario(e.target.value)} aria-label="Usuario de prueba">{USUARIOS.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select></label>
        <span className="tag">{usuario.rol}</span>
        <span className={'red ' + (enLinea ? 'on' : 'off')} role="status">{enLinea ? '● En línea' : '○ Sin conexión · tus datos están en este dispositivo'}</span>
      </header>
      <aside className="lateral" aria-label="Navegación principal">
        {prefs.favoritos.filter((id) => RUTAS[id] && !cfg.modulos_ocultos.includes(id) && (RUTAS[id].ambito !== 'nacional' || nacional)).length > 0 && (
          <div><div className="grp">Favoritos</div>{prefs.favoritos.filter((id) => RUTAS[id] && !cfg.modulos_ocultos.includes(id) && (RUTAS[id].ambito !== 'nacional' || nacional)).map((id) => <a key={'f' + id} href={'#/' + id} className={ruta === id ? 'on' : ''}><span className="ico">★</span>{titulo(id)}</a>)}</div>)}
        {grupos.map(([g, ids]) => (
          <details key={g} open={g === 'Hoy' || ids.includes(ruta)}>
            <summary className="grp">{g}</summary>
            {ids.map((id) => { const r = RUTAS[id]; return r.externa
              ? <a key={id} href={r.externa} target="_blank" rel="noopener noreferrer" title="Se abre en otra pestaña"><span className="ico">{r.icono}</span>{titulo(id)} ↗</a>
              : <a key={id} href={'#/' + id} className={ruta === id ? 'on' : ''}><span className="ico">{r.icono}</span>{titulo(id)}</a> })}
          </details>))}
        <div className="pie-lateral">Identidad provisional. Datos inventados; nada es información oficial.</div>
      </aside>
      <div className="velo" onClick={() => setMenu(false)} />
      <div className="columna">
        <main className="pagina" id="contenido" tabIndex={-1}>
          <nav className="migas" aria-label="Migas de pan"><span>{NAV.find(([, ids]) => ids.includes(ruta))?.[0] || 'RedSala'}</span><span aria-hidden="true"> › </span><span aria-current="page">{titulo(ruta)}</span>{!def.externa && <button className="obs-rapida" style={{ marginLeft: 12 }} aria-pressed={esFav} onClick={alternarFav} title="Añadir o quitar de favoritos (máximo 8)">{esFav ? '★ Favorito' : '☆ Favorito'}</button>}</nav>
          <div className="aviso rojo"><b>Entorno local de pruebas.</b> Todos los datos son <b>inventados</b>. La base de datos (mismo esquema y permisos que <code>sql/</code>) vive solo en este navegador; no hay servidor ni inicio de sesión real: los permisos que ves los comprueba la base de datos, no la pantalla. No introduzcas datos de personas reales.</div>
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
      {obsRapida && <ObservacionRapida uid={uid} sel={sel} cerrar={() => setObsRapida(false)} />}
    </div>)
}
