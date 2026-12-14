// Pizarras dentro de RedSala (2D, porteros y 3D). El código de las pizarras viene de Atalaya (noia-longomatch) sin cambiar su lógica.
// Los documentos de pizarras se guardan SOLO en este navegador (IndexedDB): no se suben a ninguna base de datos. Para pasarlos, Exportar / Importar.
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { createBoard as createBoard3d } from './pizarras/board3d/boardModel.js'
import { createBoard as createBoard2d } from './pizarras/board2d/boardModel.js'
import { createProject, normalizeProject } from './pizarras/proyecto.js'
import { listar, guardar, borrar, exportarJSON, leerJSON } from './pizarras/almacen.js'
import './pizarras/pizarras.css'

// Las pizarras son pesadas (three.js): se cargan solo al abrirlas.
const Board2DModal = lazy(() => import('./pizarras/Board2DModal.jsx'))
const Board3DModal = lazy(() => import('./pizarras/Board3DModal.jsx'))

const TIPOS = [
  { id: '2d', clave: 'boards2d', titulo: 'Pizarra 2D', icono: '◫', crear: () => createBoard2d('Pizarra 1'),
    texto: 'Pista completa, media pista o en blanco. Fichas con orientación corporal, muñecos articulados, flechas de pase, desplazamiento, conducción y tiro, zonas y textos, y animación por fotogramas con exportación a PNG y vídeo.' },
  { id: 'gk', clave: 'boardsGk', titulo: 'Pizarra de porteros', icono: '◩', crear: () => createBoard2d('Pizarra 1', 'porteria'),
    texto: 'Plano de portería frontal, cenital y de perfil, con zonas de finalización, ángulo de tiro y marcas de gol y parada. Misma herramienta que la 2D, con sus fondos propios.' },
  { id: '3d', clave: 'boards3d', titulo: 'Pizarra 3D', icono: '◈', crear: () => createBoard3d('Pizarra 1'),
    texto: 'Pista de fútbol sala a escala (40 × 20 m) con dos equipos de cinco, balón y conos; cámara libre, sistemas de partida (3-1, 4-0, 2-2, rombo), zonas 1-2-3 y animación con trayectorias.' },
]

export default function Pizarras() {
  const [docs, setDocs] = useState(null)       // null = cargando
  const [docId, setDocId] = useState(null)
  const [abierta, setAbierta] = useState(null) // id del tipo abierto
  const [aviso, setAviso] = useState('')
  const guardado = useRef(null)
  const doc = docs?.find((d) => d.id === docId) || null

  useEffect(() => {
    let vivo = true
    ;(async () => {
      try {
        let lista = (await listar()).map(normalizeProject)
        if (!lista.length) { const d = createProject('Mis pizarras'); await guardar(d); lista = [d] }
        lista.sort((a, b) => a.createdAt - b.createdAt)
        // Petición del Creador de tareas: abrir (o crear) el documento de esa tarea y su pizarra 2D.
        let pedida = null
        try { const v = sessionStorage.getItem('redsala.pizarra'); if (v) { sessionStorage.removeItem('redsala.pizarra'); pedida = JSON.parse(v) } } catch (e) { /* sin petición */ }
        if (pedida?.doc) {
          let d = lista.find((x) => x.name === pedida.doc)
          if (!d) { d = createProject(String(pedida.doc).slice(0, 80)); d.boards2d = [createBoard2d('Pizarra 1')]; await guardar(d); lista.push(d) }
          if (vivo) { setDocs(lista); setDocId(d.id); setAbierta('2d') }
          return
        }
        if (vivo) { setDocs(lista); setDocId(lista[0].id) }
      } catch (e) { if (vivo) { setDocs([]); setAviso('No se pudo abrir el almacén local del navegador: ' + e.message) } }
    })()
    return () => { vivo = false }
  }, [])

  // Guardado automático (a los 600 ms de dejar de tocar).
  const cambiar = useCallback((id, parche) => {
    setDocs((ds) => ds.map((d) => (d.id === id ? { ...d, ...parche } : d)))
    clearTimeout(guardado.current)
    guardado.current = setTimeout(() => {
      setDocs((ds) => { const d = ds.find((x) => x.id === id); if (d) guardar(d).catch((e) => setAviso('No se pudo guardar: ' + e.message)); return ds })
    }, 600)
  }, [])

  const abrir = (tipo) => {
    if (!doc[tipo.clave]?.length) cambiar(doc.id, { [tipo.clave]: [tipo.crear()] })
    setAbierta(tipo.id)
  }
  const nuevoDoc = async () => {
    const nombre = window.prompt('Nombre del documento de pizarras (por ejemplo «ABP · saque de esquina» o «Plan U-17 jornada 3»)', 'Mis pizarras')
    if (!nombre) return
    const d = createProject(nombre.slice(0, 80)); await guardar(d); setDocs((ds) => [...ds, d]); setDocId(d.id)
  }
  const eliminar = async () => {
    if (docs.length < 2) { setAviso('Debe quedar al menos un documento.'); return }
    if (!window.confirm('¿Borrar el documento «' + doc.name + '» con todas sus pizarras? No se puede deshacer.')) return
    await borrar(doc.id); const resto = docs.filter((d) => d.id !== doc.id); setDocs(resto); setDocId(resto[0].id)
  }
  const importar = async (e) => {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    try {
      const d = normalizeProject(await leerJSON(f)); d.id = createProject().id; d.name = (d.name || 'Importado') + ' (importado)'
      await guardar(d); setDocs((ds) => [...ds, d]); setDocId(d.id); setAviso('')
    } catch (err) { setAviso('No se pudo importar: ' + err.message) }
  }

  if (!docs) return <p className="muted">Cargando…</p>
  if (!doc) return <div className="aviso">{aviso || 'Sin documentos.'}</div>
  const cerrar = () => setAbierta(null)
  const cargando = (t) => <div className="lm-b3d lm-b3d-loading">Cargando la {t}…</div>

  return (
    <>
      <h1>Pizarras</h1>
      <p className="sub">Pizarra 2D, de porteros y 3D, dentro de RedSala. Elige una para abrirla; se guarda sola.</p>
      <div className="aviso rojo"><b>Privacidad.</b> No escribas nombres de jugadores en las pizarras: usa dorsales o funciones (portero, cierre, ala, pívot). Los documentos se guardan solo en este navegador (no en la base de datos): si el navegador borra sus datos se pierden, por eso existen Exportar e Importar. No hay filtro automático de nombres.</div>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      <div className="herr">
        <label>Documento <select value={docId} onChange={(e) => setDocId(e.target.value)}>{docs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
        <button onClick={nuevoDoc}>+ Nuevo</button>
        <button onClick={() => exportarJSON(doc)}>Exportar</button>
        <label className="boton"><span className="btn-like">Importar</span><input type="file" accept=".json,application/json" onChange={importar} hidden /></label>
        <button onClick={eliminar}>Borrar documento</button>
      </div>
      <div className="rejilla">
        {TIPOS.map((t) => (
          <article key={t.id} className="tarjeta" style={{ display: 'grid', gap: 8 }}>
            <div style={{ fontSize: 26 }} aria-hidden="true">{t.icono}</div><h2 style={{ margin: 0 }}>{t.titulo}</h2><p style={{ margin: 0 }}>{t.texto}</p>
            <p className="muted" style={{ margin: 0 }}>{doc[t.clave]?.length || 0} pizarra{(doc[t.clave]?.length || 0) === 1 ? '' : 's'} en este documento</p>
            <button className="p" onClick={() => abrir(t)}>Abrir {t.titulo.toLowerCase()}</button>
          </article>))}
      </div>
      <p className="muted" style={{ marginTop: 12 }}>Portadas de Atalaya sin cambiar su lógica. Sin seguimiento automático de jugadores ni calibración de pista. El vídeo exportado se graba en tiempo real. Las poses de los muñecos de portero son genéricas y no están validadas por un entrenador de porteros. La pizarra 3D no está probada en móvil o tableta reales.</p>

      {abierta === '2d' && doc.boards2d?.length > 0 && (
        <Suspense fallback={cargando('pizarra 2D')}><Board2DModal mode="2d" boards={doc.boards2d} onChange={(boards2d) => cambiar(doc.id, { boards2d })} onClose={cerrar} /></Suspense>)}
      {abierta === 'gk' && doc.boardsGk?.length > 0 && (
        <Suspense fallback={cargando('pizarra de porteros')}><Board2DModal mode="porteros" boards={doc.boardsGk} onChange={(boardsGk) => cambiar(doc.id, { boardsGk })} onClose={cerrar} /></Suspense>)}
      {abierta === '3d' && doc.boards3d?.length > 0 && (
        <Suspense fallback={cargando('pizarra 3D')}><Board3DModal boards={doc.boards3d} projectName={doc.name} onChange={(boards3d) => cambiar(doc.id, { boards3d })} onClose={cerrar} /></Suspense>)}
    </>)
}
