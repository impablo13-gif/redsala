import { useCallback, useEffect, useState } from 'react'
import { PanelIA, ResumenDocumento } from './AsistenteIA.jsx'
import { proponerFicha } from './ia.js'
import { SELECCIONES, configIA, marcarAptoIA, subirDocumento, listarDocumentos, revisarDocumento, descargarOriginal, jugadoresNombres, esSensible, fragmentosSensibles, ficharDocumento, buscarDocumentos } from './db.js'
import { prepararEntrada } from './importacion.js'
import { compararTextos } from './diferencias.js'
import { leerArchivo, clasificar, categoriasEn, jugadoresEn, huella, TIPOS } from './lectura.js'

const SEL = Object.fromEntries(SELECCIONES)
const VIGENCIA = { sin_comprobar: 'sin comprobar', vigente: 'vigente', sustituido: 'sustituido', pendiente_revision: 'pendiente de revisión', archivado: 'archivado' }
const kb = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB')
function mensaje(e) {
  const m = String(e?.message || e)
  if (/menciona jugadores|datos personales|confirmar expresamente|confidencial no puede|solo un documento aprobado/.test(m)) return m.replace(/^.*?(el documento|hay que|un documento|solo un)/i, '$1')
  if (/documento_huella_unica|duplicate/.test(m)) return 'Este documento ya está en la biblioteca (misma huella). No se duplica.'
  if (/datos de salud/.test(m)) return 'El texto parece contener datos de salud: RedSala no los almacena, no se puede aprobar. Puedes rechazarlo.'
  if (/row-level security|permission denied|sin permiso/.test(m)) return 'Tu rol no permite esta acción. Lo decide la base de datos, no la pantalla.'
  return m
}

export default function Documentos({ uid, usuario }) {
  const [pend, setPend] = useState([])       // documentos leídos, esperando revisión
  const [docs, setDocs] = useState([])
  const [jug, setJug] = useState([])
  const [aviso, setAviso] = useState('')
  const [f, setF] = useState({ q: '', tipo: '', estado: '' })
  const [omitidos, setOmitidos] = useState([])
  const [resumen, setResumen] = useState(null)
  const [iaActiva, setIaActiva] = useState(false)
  useEffect(() => { configIA(uid).then((c) => setIaActiva(!!c && c.activa && c.proveedor !== 'ninguno')).catch(() => setIaActiva(false)) }, [uid])
  const cargar = useCallback(async () => { try { setDocs(await listarDocumentos(uid)); setJug(await jugadoresNombres(uid)); setAviso('') } catch (e) { setAviso(mensaje(e)) } }, [uid])
  useEffect(() => { setPend([]); cargar() }, [cargar])

  const leer = async (entrada) => {
    const salida = []
    const prep = await prepararEntrada(entrada)
    setOmitidos(prep.omitidos)
    for (const { file, ruta } of prep.archivos) {
      const buf = await file.arrayBuffer()
      const r = await leerArchivo(file), sha = await huella(buf)
      const cl = r.ok ? clasificar(file.name, r.texto) : { tipo: 'Sin clasificar', destino: 'Revisión manual', confianza: 'ninguna', alternativas: [] }
      const sensible = r.ok ? await esSensible(uid, r.texto) : false
      const fragmentos = sensible ? await fragmentosSensibles(uid, r.texto) : []
      const dup = docs.find((d) => d.sha256 === sha && d.estado !== 'rechazado') || null
      const version = docs.find((d) => d.nombre === file.name && d.sha256 !== sha && d.estado !== 'rechazado') || null
      salida.push({ clave: sha + file.name, file, buf, sha, r, cl, sensible, fragmentos, confirmo: false, dup, version, cats: r.ok ? categoriasEn(r.texto) : [], mencionados: r.ok ? jugadoresEn(r.texto, jug) : [], tipo: cl.tipo, destino: cl.destino, reemplaza: version?.id || null, sel: '', ruta: ruta !== file.name ? ruta : '', entidad: '', fechaDoc: '', temporada: '', ambito: '', confidencialidad: 'interna', origen: 'propio', url: '', consulta: '' })
    }
    setPend((p) => [...salida, ...p])
  }
  // Clasificación con IA: solo con documentos sin datos personales. La propuesta se comprueba contra el texto y la revisa una persona.
  const proponerIA = async (x) => {
    editar(x.clave, { iaOcupada: true, ia: null })
    try {
      const r = await proponerFicha(uid, x.r.texto, TIPOS.map((t) => t.tipo))
      const a = r.aceptados || {}, p = { iaOcupada: false, ia: r }
      if (a.entidad_emisora) p.entidad = a.entidad_emisora
      if (a.fecha_documento) p.fechaDoc = a.fecha_documento
      if (a.temporada) p.temporada = a.temporada
      if (a.ambito) p.ambito = a.ambito
      if (a.tipo) { const t = TIPOS.find((y) => y.tipo === a.tipo); p.tipo = a.tipo; p.destino = t ? t.destino : x.destino }
      editar(x.clave, p)
    } catch (e) { editar(x.clave, { iaOcupada: false, ia: { estado: 'error', motivo: mensaje(e) } }) }
  }
  const editar = (clave, parche) => setPend((p) => p.map((x) => (x.clave === clave ? { ...x, ...parche } : x)))
  const decidir = async (x, estado) => {
    try {
      const id = await subirDocumento(uid, { nombre: x.file.name, mime: x.file.type || null, tamano: x.file.size, sha: x.sha, tipo: x.tipo, destino: x.destino, contenido: x.r.ok ? x.r.texto : null, paginas: x.r.paginas,
        metadatos: { ...x.r.metadatos, aviso: x.r.aviso || null, confianza: x.cl.confianza, clasificacion: 'por reglas (no IA)', categorias: x.cats, jugadores_mencionados: x.mencionados.map((j) => j.id), caracteres: x.r.texto.length }, sel: x.sel || null, reemplaza: x.reemplaza, original: new Uint8Array(x.buf), entidad: x.entidad, fechaDoc: x.fechaDoc, temporada: x.temporada, ambito: x.ambito, confidencialidad: x.confidencialidad, origen: x.origen, url: x.url, consulta: x.consulta, ruta: x.ruta })
      await revisarDocumento(uid, id, estado, x.destino, x.confirmo)
      setPend((p) => p.filter((y) => y.clave !== x.clave)); await cargar()
    } catch (e) { setAviso(mensaje(e)); await cargar() }
  }
  const visibles = docs.filter((d) => (!f.q || (d.nombre + ' ' + (d.contenido || '')).toLowerCase().includes(f.q.toLowerCase())) && (!f.tipo || d.tipo_detectado === f.tipo) && (!f.estado || d.estado === f.estado))

  return (
    <>
      <h1>Centro de documentos</h1>
      <p className="sub">Sube un documento: se lee entero en este navegador, se propone un tipo y un destino <b>por reglas</b> (no es IA) y una persona revisa antes de incorporarlo. Se conserva el original, la huella y la procedencia.</p>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      <div className="tarjeta">
        <label className="herr" style={{ cursor: 'pointer' }}><span className="chip e-evaluado" style={{ padding: '8px 14px' }}>Subir documentos</span>
          <input type="file" multiple hidden aria-label="Subir documentos" onChange={(e) => { leer([...e.target.files]); e.target.value = '' }} />
          <span className="muted">PDF con texto, TXT, MD, CSV, TSV, JSON, HTML, RTF, DOCX, XLSX, PPTX, ODT, ODS y <b>ZIP</b> (se expande). PDF escaneados, imágenes, audio y vídeo: aún no (se avisa).</span></label>
        <label className="herr" style={{ cursor: 'pointer', marginTop: 8 }}><span className="chip e-evaluado" style={{ padding: '8px 14px' }}>Subir una carpeta</span>
          <input type="file" hidden multiple webkitdirectory="" directory="" aria-label="Subir una carpeta" onChange={(e) => { leer([...e.target.files]); e.target.value = '' }} />
          <span className="muted">Conserva la estructura de carpetas. Hasta 200 archivos y 80 MB por tanda; nada se ejecuta.</span></label>
      </div>
      {omitidos.length > 0 && <div className="aviso" role="status"><b>{omitidos.length} archivo(s) no se han importado:</b><ul style={{ margin: '6px 0' }}>{omitidos.slice(0, 15).map((o, i) => <li key={i}><code>{o.ruta}</code> — {o.motivo}</li>)}</ul>{omitidos.length > 15 && <span>…y {omitidos.length - 15} más.</span>}</div>}

      {pend.map((x) => (
        <div key={x.clave} className="tarjeta" style={{ marginTop: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><h2>{x.file.name}</h2><span className="muted">{kb(x.file.size)} · SHA-256 {x.sha.slice(0, 12)}…</span></div>
          {x.r.aviso && <div className="aviso">{x.r.aviso}</div>}
          {x.dup && <div className="aviso rojo"><b>Duplicado:</b> ya existe «{x.dup.nombre}» (estado {x.dup.estado}). No se puede subir otra vez; puedes descartarlo.</div>}
          {x.sensible && (
            <div className="aviso rojo"><b>Posibles términos de salud.</b> RedSala no almacena datos de salud de personas. Revisa los fragmentos: si son términos de un reglamento o documento normativo (p. ej. «sustitución por lesión») puedes aprobarlo confirmándolo de forma expresa; si hay datos de una persona, recházalo o corrige el original.
              <ul style={{ margin: '6px 0' }}>{x.fragmentos.map((fr, i) => <li key={i}><code>…{fr}…</code></li>)}</ul>
              <label className="chk" style={{ display: 'flex' }}><input type="checkbox" checked={x.confirmo} onChange={(e) => editar(x.clave, { confirmo: e.target.checked })} /> Confirmo que son términos de un reglamento o documento normativo y que <b>no hay datos de salud de ninguna persona</b> (queda registrado).</label></div>)}
          {x.r.ok ? (
            <>
              <div className="dos">
                <label className="form">Tipo propuesto ({x.cl.confianza === 'ninguna' ? 'sin coincidencias' : `confianza ${x.cl.confianza}`})
                  <select value={x.tipo} onChange={(e) => { const t = TIPOS.find((y) => y.tipo === e.target.value); editar(x.clave, { tipo: e.target.value, destino: t ? t.destino : 'Revisión manual' }) }}>
                    {[...TIPOS.map((t) => t.tipo), 'Sin clasificar'].map((t) => <option key={t}>{t}</option>)}</select></label>
                <label className="form">Destino propuesto<input value={x.destino} onChange={(e) => editar(x.clave, { destino: e.target.value })} /></label>
              </div>
              <div className="dos" style={{ marginTop: 8 }}>
                <label className="form">Selección vinculada (opcional)<select value={x.sel} onChange={(e) => editar(x.clave, { sel: e.target.value })}><option value="">Ninguna</option>{SELECCIONES.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
                <label className="form">Versión<select value={x.reemplaza || ''} onChange={(e) => editar(x.clave, { reemplaza: e.target.value || null })}><option value="">Documento nuevo</option>{docs.filter((d) => d.estado !== 'rechazado').map((d) => <option key={d.id} value={d.id}>Nueva versión de «{d.nombre}» (v{d.version})</option>)}</select></label>
              </div>
              <div className="dos" style={{ marginTop: 8 }}>
                <label className="form">Entidad emisora<input value={x.entidad} onChange={(e) => editar(x.clave, { entidad: e.target.value })} placeholder="Solo si consta en el documento" /></label>
                <label className="form">Fecha del documento<input type="date" value={x.fechaDoc} onChange={(e) => editar(x.clave, { fechaDoc: e.target.value })} /></label>
                <label className="form">Temporada<input value={x.temporada} onChange={(e) => editar(x.clave, { temporada: e.target.value })} placeholder="2026-27" /></label>
                <label className="form">Ámbito<select value={x.ambito} onChange={(e) => editar(x.clave, { ambito: e.target.value })}><option value="">Sin indicar</option>{['nacional', 'autonomico', 'provincial', 'club', 'interno', 'otro'].map((a) => <option key={a}>{a}</option>)}</select></label>
                <label className="form">Confidencialidad<select value={x.confidencialidad} onChange={(e) => editar(x.clave, { confidencialidad: e.target.value })}><option value="publica">pública</option><option value="interna">interna</option><option value="confidencial">confidencial (solo quien lo sube, coordinación y administración)</option></select></label>
                <label className="chk" style={{ display: 'flex' }}><input type="checkbox" checked={x.origen === 'fuente_externa'} onChange={(e) => editar(x.clave, { origen: e.target.checked ? 'fuente_externa' : 'propio' })} /> Es un documento de una fuente externa (web oficial u otra)</label>
              </div>
              {x.origen === 'fuente_externa' && <div className="dos"><label className="form">Enlace de origen (obligatorio)<input value={x.url} onChange={(e) => editar(x.clave, { url: e.target.value })} placeholder="https://…" /></label>
                <label className="form">Fecha en que se consultó (obligatoria)<input type="date" value={x.consulta} onChange={(e) => editar(x.clave, { consulta: e.target.value })} /></label></div>}
              {iaActiva && (x.sensible || x.mencionados.length > 0 || x.confidencialidad === 'confidencial'
                ? <p className="muted">La IA no se usa con este documento: {x.sensible ? 'tiene posibles términos de salud' : x.mencionados.length > 0 ? 'menciona jugadores por su nombre' : 'es confidencial'}.</p>
                : <div><button disabled={x.iaOcupada} onClick={() => proponerIA(x)}>{x.iaOcupada ? 'Consultando…' : 'Proponer ficha con IA'}</button>
                    <span className="muted"> El texto solo se envía al servidor local; la propuesta se comprueba contra el documento y la revisas tú.</span>
                    {x.ia && x.ia.estado === 'ok' && <div className="aviso" role="status">{Object.keys(x.ia.aceptados).length ? <>Propuesto por IA y <b>comprobado en el texto</b>: {Object.entries(x.ia.aceptados).map(([k, v]) => k.replace('_', ' ') + ' = ' + v).join(' · ')}. Revisa los campos antes de aprobar.</> : 'La IA no propuso nada que pudiera comprobarse en el texto.'}
                      {x.ia.rechazados.length > 0 && <div className="muted">Descartado: {x.ia.rechazados.map((r) => r.campo.replace('_', ' ') + ' (' + r.motivo + ')').join('; ')}.</div>}</div>}
                    {x.ia && x.ia.estado === 'error' && <div className="aviso rojo" role="alert">{x.ia.motivo}</div>}
                    {x.ia && x.ia.estado === 'sin_proveedor' && <div className="aviso" role="status">No hay proveedor de IA activado.</div>}</div>)}
              {x.ruta && <p className="muted">Ruta original: <code>{x.ruta}</code></p>}
              <p className="muted" style={{ margin: '8px 0' }}>Leído completo: {x.r.texto.length.toLocaleString('es-ES')} caracteres{x.r.paginas ? ` · ${x.r.paginas} ${x.r.paginas === 1 ? 'parte' : 'partes'}` : ''}. {x.cl.coincidencias?.length ? `Palabras que motivan el tipo: ${x.cl.coincidencias.join(', ')}.` : ''} {x.cl.alternativas.length ? `Otras posibilidades: ${x.cl.alternativas.join(', ')}.` : ''}</p>
              <p style={{ margin: '4px 0' }}><b>Categorías mencionadas:</b> {x.cats.join(', ') || 'ninguna'} · <b>Jugadores que coinciden por nombre completo:</b> {x.mencionados.length ? x.mencionados.map((j) => `${j.nombre} ${j.apellidos}`).join(', ') : 'ninguno'} <span className="muted">(propuesta; confirma la identidad antes de vincular)</span></p>
              <details><summary className="muted">Vista previa del contenido extraído</summary><pre style={{ whiteSpace: 'pre-wrap', maxHeight: 260, overflow: 'auto', background: 'var(--bg)', padding: 10, borderRadius: 10 }}>{x.r.texto.slice(0, 3000)}{x.r.texto.length > 3000 ? '\n…' : ''}</pre></details>
              <p className="muted">Al aprobar se crea el registro en la biblioteca con su procedencia (documento, usuario y fecha). En esta versión la incorporación estructurada a cada módulo (por ejemplo, convertir una ABP en una ficha) <b>no está implementada</b>: el documento queda clasificado y buscable.</p>
            </>
          ) : <p className="muted">No se puede leer este formato; el original no se incorpora.</p>}
          <div className="herr">
            <button className="p" disabled={!x.r.ok || (x.sensible && !x.confirmo) || !!x.dup || !!x.r.excede || (x.origen === 'fuente_externa' && (!/^https?:\/\//.test(x.url) || !x.consulta))} onClick={() => decidir(x, 'aprobado')}>Aprobar e incorporar</button>
            <button onClick={() => decidir(x, 'rechazado')} disabled={!x.r.ok || !!x.dup}>Rechazar (se conserva el registro)</button>
            <button onClick={() => setPend((p) => p.filter((y) => y.clave !== x.clave))}>Descartar sin guardar</button>
          </div>
        </div>))}

      <Busqueda uid={uid} setAviso={setAviso} />
      <PanelIA uid={uid} />
      {resumen && <ResumenDocumento uid={uid} doc={resumen} cerrar={() => setResumen(null)} />}
      <Comparador docs={docs} />

      <h2 style={{ marginTop: 22 }}>Biblioteca</h2>
      <div className="herr">
        <input type="search" placeholder="Buscar en nombre y contenido" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Buscar documentos" />
        <select value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value })}><option value="">Todos los tipos</option>{[...new Set(docs.map((d) => d.tipo_detectado).filter(Boolean))].map((t) => <option key={t}>{t}</option>)}</select>
        <select value={f.estado} onChange={(e) => setF({ ...f, estado: e.target.value })}><option value="">Todos los estados</option><option>pendiente</option><option>aprobado</option><option>rechazado</option></select>
      </div>
      <div className="marco"><table>
        <thead><tr><th>Documento</th><th>Tipo</th><th>Destino</th><th>Estado</th><th>Versión</th><th>IA</th><th>Vigencia</th><th>Subido</th><th></th></tr></thead>
        <tbody>{visibles.map((d) => (
          <tr key={d.id} style={{ cursor: 'default' }}><td><b>{d.nombre}</b><div className="muted" style={{ fontSize: 12 }}>{kb(d.tamano)} · {d.sha256.slice(0, 10)}…</div></td><td>{d.tipo_detectado || '—'}</td><td>{d.destino_propuesto || '—'}</td>
            <td><span className={'chip ' + (d.estado === 'aprobado' ? 'e-convocado' : d.estado === 'rechazado' ? 'p-alta' : 'e-prioritario')}>{d.estado}</span></td><td>v{d.version}</td><td>{d.estado === 'aprobado' ? (<>
              <label className="chk" title="Marcar como apto significa que NO contiene datos personales de jugadores ni de menores"><input type="checkbox" aria-label={'Apto para IA: ' + d.nombre} checked={!!d.apto_ia}
                onChange={(e) => { const apto = e.target.checked; if (apto && !window.confirm('¿Confirmas que «' + d.nombre + '» NO contiene datos personales (jugadores, menores, salud) y puede leerlo la IA? Queda registrado.')) return; marcarAptoIA(uid, d.id, apto, apto).then(cargar).catch((er) => setAviso(mensaje(er))) }} /> apto</label>
              {d.apto_ia && <div><button aria-label={'Resumir ' + d.nombre} onClick={() => setResumen(d)}>Resumir</button></div>}</>) : '—'}</td><td><select aria-label={'Vigencia de ' + d.nombre} value={d.vigencia} onChange={(e) => ficharDocumento(uid, d.id, { vigencia: e.target.value }).then(cargar).catch((er) => setAviso(mensaje(er)))}>{Object.entries(VIGENCIA).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>{d.origen === 'fuente_externa' && <div className="muted" style={{ fontSize: 12 }}>externa · consultada {d.fecha_consulta}</div>}</td><td>{String(d.subido_en).slice(0, 16).replace('T', ' ')}</td>
            <td><button onClick={() => descargarOriginal(uid, d.id, d.nombre).catch((e) => setAviso(mensaje(e)))}>Original</button></td></tr>))}
          {!visibles.length && <tr style={{ cursor: 'default' }}><td colSpan="9" className="muted">Sin documentos visibles para este usuario con esos filtros.</td></tr>}</tbody></table></div>
      <p className="muted" style={{ marginTop: 14 }}>Rol: {usuario.rol}. Un documento pendiente solo lo ven quien lo subió, coordinación y administración; uno aprobado y vinculado a una selección, también esa selección.</p>
    </>
  )
}

// Búsqueda de texto completo en español sobre lo que el usuario puede ver. Devuelve fragmentos literales del documento (citables), sin resumir ni interpretar.
function Busqueda({ uid, setAviso }) {
  const [f, setF] = useState({ q: '', vigencia: '', origen: '', temporada: '', entidad: '' })
  const [res, setRes] = useState(null)
  const buscar = async (e) => {
    e?.preventDefault()
    try { setRes(await buscarDocumentos(uid, f)); setAviso('') } catch (er) { setAviso(mensaje(er)) }
  }
  const trozos = (t) => String(t || '').split(/(«[^»]*»)/).map((p, i) => (p.startsWith('«') ? <mark key={i}>{p.slice(1, -1)}</mark> : p))
  return (
    <section aria-label="Búsqueda en los documentos">
      <h2 style={{ marginTop: 22 }}>Buscar en el contenido</h2>
      <form className="herr" onSubmit={buscar}>
        <input type="search" placeholder="Palabras o frase (p. ej. inscripción equipos juveniles)" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Texto a buscar" />
        <select aria-label="Vigencia" value={f.vigencia} onChange={(e) => setF({ ...f, vigencia: e.target.value })}><option value="">Cualquier vigencia</option>{Object.entries(VIGENCIA).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        <select aria-label="Origen" value={f.origen} onChange={(e) => setF({ ...f, origen: e.target.value })}><option value="">Propios y externos</option><option value="propio">Solo propios</option><option value="fuente_externa">Solo fuentes externas</option></select>
        <input placeholder="Temporada" value={f.temporada} onChange={(e) => setF({ ...f, temporada: e.target.value })} aria-label="Temporada" style={{ width: 100 }} />
        <input placeholder="Entidad emisora" value={f.entidad} onChange={(e) => setF({ ...f, entidad: e.target.value })} aria-label="Entidad emisora" />
        <button className="p">Buscar</button>
      </form>
      {res && (res.length === 0 ? <p className="muted">No hay documentos que coincidan entre los que puedes ver. No se ha inventado nada: si falta algo, súbelo o añade la fuente.</p> : (
        <ul style={{ listStyle: 'none', padding: 0 }}>{res.map((r) => (
          <li key={r.id} className="tarjeta" style={{ marginBottom: 8 }}>
            <b>{r.nombre}</b> <span className="muted">v{r.version} · {r.estado} · {VIGENCIA[r.vigencia]}{r.entidad_emisora ? ' · ' + r.entidad_emisora : ''}{r.fecha_documento ? ' · ' + r.fecha_documento : ''}{r.temporada ? ' · ' + r.temporada : ''}</span>
            {r.origen === 'fuente_externa' ? <div className="muted">Fuente externa, consultada el {r.fecha_consulta}: <a href={r.url_origen} target="_blank" rel="noopener noreferrer">{r.url_origen}</a></div> : <div className="muted">Documentación propia de la organización (no es normativa oficial por estar aquí).</div>}
            {r.fragmentos && <p style={{ margin: '6px 0 0' }}>…{trozos(r.fragmentos)}…</p>}
          </li>))}</ul>))}
    </section>)
}

// Diferencias literales entre dos documentos o versiones. No interpreta: una frase distinta no significa que la norma sea otra.
function Comparador({ docs }) {
  const con = docs.filter((d) => d.contenido && d.estado !== 'rechazado')
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [r, setR] = useState(null)
  if (con.length < 2) return null
  const cmp = () => { const x = con.find((d) => d.id === a), y = con.find((d) => d.id === b); setR(x && y ? { x, y, ...compararTextos(x.contenido, y.contenido) } : null) }
  return (
    <section aria-label="Comparar documentos">
      <h2 style={{ marginTop: 22 }}>Comparar dos documentos</h2>
      <div className="herr">
        <select aria-label="Documento A" value={a} onChange={(e) => setA(e.target.value)}><option value="">Documento A</option>{con.map((d) => <option key={d.id} value={d.id}>{d.nombre} (v{d.version})</option>)}</select>
        <select aria-label="Documento B" value={b} onChange={(e) => setB(e.target.value)}><option value="">Documento B</option>{con.map((d) => <option key={d.id} value={d.id}>{d.nombre} (v{d.version})</option>)}</select>
        <button onClick={cmp} disabled={!a || !b || a === b}>Comparar</button>
      </div>
      {r && (!r.ok ? <div className="aviso">{r.motivo}</div> : (
        <>
          <p className="muted">{r.iguales} líneas iguales · <b>{r.quitadas}</b> solo en A · <b>{r.anadidas}</b> solo en B. Son diferencias literales del texto extraído: no indican qué documento prevalece ni si regulan lo mismo de forma distinta; eso lo valora una persona.</p>
          <div className="marco" style={{ maxHeight: 360, overflow: 'auto' }}>{r.partes.filter((p) => p.t !== '=').map((p, i) => <div key={i} style={{ padding: '4px 10px', background: p.t === '-' ? 'rgba(199,53,43,.12)' : 'rgba(46,158,107,.14)' }}><b>{p.t === '-' ? 'Solo en A' : 'Solo en B'}:</b> {p.texto}</div>)}{r.quitadas + r.anadidas === 0 && <div style={{ padding: 10 }}>Los textos son idénticos.</div>}</div>
        </>))}
    </section>)
}
