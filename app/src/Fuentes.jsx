// Directorio de fuentes oficiales: RFEF y federaciones territoriales. Solo enlaces comprobados, con fecha y método.
// No es una búsqueda en vivo ni un seguimiento de novedades: eso necesita un servicio externo que todavía no existe.
import { useCallback, useEffect, useState } from 'react'
import { listarFuentes, registrarComprobacion } from './db.js'
import { msg } from './Staff.jsx'

const TIPOS = [['futsal', 'Fútbol sala'], ['normativa', 'Normativa'], ['circulares', 'Circulares'], ['competiciones', 'Competiciones'], ['licencias', 'Licencias'], ['formacion', 'Formación'], ['selecciones', 'Selecciones'], ['disciplina', 'Disciplina']]
const dias = (f) => (f ? Math.max(0, Math.floor((Date.now() - new Date(f + 'T00:00:00').getTime()) / 86400000)) : null)

export default function Fuentes({ uid, usuario }) {
  const [filas, setFilas] = useState(null)
  const [aviso, setAviso] = useState('')
  const [q, setQ] = useState('')
  const [tipo, setTipo] = useState('')
  const cargar = useCallback(async () => { try { setFilas(await listarFuentes(uid)); setAviso('') } catch (e) { setAviso(msg(e)) } }, [uid])
  useEffect(() => { cargar() }, [cargar])
  const admin = usuario.rol === 'Administración'
  const visibles = (filas || []).filter((f) => (!q || (f.nombre_oficial + ' ' + f.territorio).toLowerCase().includes(q.toLowerCase())) && (!tipo || f.enlaces[tipo]))
  return (
    <>
      <h1>Fuentes oficiales</h1>
      <p className="sub">Webs de la RFEF y de las 19 federaciones territoriales, con los enlaces que cada una muestra y la fecha en que se comprobaron. <b>Es un directorio, no un buscador en vivo</b>: para usar un documento, ábrelo en su web, descárgalo y súbelo al Centro de documentos como «fuente externa» (con enlace y fecha de consulta).</p>
      {aviso && <div className="aviso" role="alert">{aviso}</div>}
      <div className="aviso">Los enlaces por tipo son los que se vieron en cada web; <b>si falta un tipo, no se localizó</b>, no significa que no exista. Las webs cambian: la columna «Comprobada» dice cuándo se miró. No se ha comprobado qué condiciones de reutilización ni de acceso automatizado tiene cada web.</div>
      <div className="herr">
        <input type="search" placeholder="Federación o territorio" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar federación" />
        <select value={tipo} onChange={(e) => setTipo(e.target.value)} aria-label="Con enlace de tipo"><option value="">Cualquier tipo de enlace</option>{TIPOS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
      </div>
      {!filas ? <p>Cargando…</p> : (
        <div className="marco"><table>
          <thead><tr><th>Federación</th><th>Web oficial</th><th>Enlaces localizados</th><th>Comprobada</th>{admin && <th />}</tr></thead>
          <tbody>{visibles.map((f) => (
            <tr key={f.id} style={{ cursor: 'default' }}>
              <td><b>{f.nombre_oficial}</b><div className="muted" style={{ fontSize: 12 }}>{f.territorio}{f.rfef_pagina && <> · <a href={f.rfef_pagina} target="_blank" rel="noopener noreferrer">ficha en la RFEF</a></>}</div></td>
              <td><a href={f.url_oficial} target="_blank" rel="noopener noreferrer">{f.url_oficial.replace(/^https?:\/\//, '')}</a>{f.titulo_pagina && <div className="muted" style={{ fontSize: 12 }}>La página se presenta como «{f.titulo_pagina}»</div>}{f.notas && <div className="muted" style={{ fontSize: 12 }}>{f.notas}</div>}</td>
              <td>{TIPOS.filter(([k]) => f.enlaces[k]).map(([k, t]) => <div key={k}><a href={f.enlaces[k].url} target="_blank" rel="noopener noreferrer" title={f.enlaces[k].etiqueta}>{t}</a></div>)}{!Object.keys(f.enlaces).length && <span className="muted">Ninguno localizado</span>}</td>
              <td>{f.estado === 'verificada' ? <>{f.verificada_en}<div className="muted" style={{ fontSize: 12 }}>hace {dias(f.verificada_en)} días · {f.metodo_verificacion}</div></> : <span className="chip p-alta">{f.estado.replace('_', ' ')}</span>}</td>
              {admin && <td><button onClick={() => registrarComprobacion(uid, f.id, 'Comprobación manual por administración').then(cargar).catch((e) => setAviso(msg(e)))}>Comprobada hoy</button></td>}
            </tr>))}
            {!visibles.length && <tr style={{ cursor: 'default' }}><td colSpan={admin ? 5 : 4} className="muted">Ninguna fuente coincide.</td></tr>}</tbody></table></div>)}
    </>)
}
