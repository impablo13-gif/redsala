import { useState } from 'react'
import { TIPOS_EVENTO, importarEventos } from './db.js'

// Lectura mínima de iCalendar (.ics): VEVENT con SUMMARY, DTSTART, DTEND y LOCATION. Se lee solo en el navegador.
function leerIcs(texto) {
  const lineas = texto.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)
  const eventos = []; let e = null
  const fecha = (v) => { const m = String(v).match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2}))?/); return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4] || '09'}:${m[5] || '00'}:00` : null }
  const limpia = (s) => String(s || '').replace(/\\n/g, ' ').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\').trim()
  for (const l of lineas) {
    if (l === 'BEGIN:VEVENT') e = {}
    else if (l === 'END:VEVENT') { if (e?.titulo && e.inicio) eventos.push(e); e = null }
    else if (e) {
      const [clave, ...resto] = l.split(':'); const valor = resto.join(':'); const k = clave.split(';')[0]
      if (k === 'SUMMARY') e.titulo = limpia(valor).slice(0, 120)
      else if (k === 'DTSTART') e.inicio = fecha(valor)
      else if (k === 'DTEND') e.fin = fecha(valor)
      else if (k === 'LOCATION') e.lugar = limpia(valor).slice(0, 160)
    }
  }
  if (!eventos.length) throw new Error('El archivo no contiene eventos (VEVENT) con título y fecha de inicio.')
  return eventos
}

export function ImportarCalendario({ uid, sel }) {
  const [ev, setEv] = useState([])
  const [tipo, setTipo] = useState('otro')
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const leer = async (f) => { setOk(''); if (!f) return; try { setEv(leerIcs(await f.text())); setErr('') } catch (e) { setEv([]); setErr(e.message) } }
  const importar = async () => {
    try { const n = await importarEventos(uid, sel, ev.map((x) => ({ ...x, tipo }))); setOk(`${n} eventos importados al calendario de la selección.`); setEv([]); setErr('') }
    catch (e) { setErr(/row-level security|permission denied/.test(String(e.message)) ? 'Tu rol no permite crear eventos en esta selección. No se ha importado nada (todo o nada).' : /datos de salud/.test(String(e.message)) ? 'Algún título parece contener datos de salud: no se ha importado nada.' : String(e.message)) }
  }
  return (
    <>
      <h1>Importar calendario</h1>
      <p className="sub">Importa un calendario en formato <b>.ics</b> (Google Calendar, Outlook, Apple…) al calendario de la selección activa. Se lee solo en este navegador y la importación es <b>todo o nada</b>.</p>
      <div className="tarjeta form">
        <label className="chip e-evaluado" style={{ cursor: 'pointer', padding: '8px 14px', width: 'fit-content' }}>Elegir archivo .ics<input type="file" accept=".ics,text/calendar" hidden onChange={(e) => { leer(e.target.files[0]); e.target.value = '' }} /></label>
        {err && <div className="aviso rojo">{err}</div>}{ok && <div className="aviso" style={{ borderLeftColor: 'var(--ok)' }}>{ok}</div>}
        {ev.length > 0 && <>
          <label>Tipo de evento para todos<select value={tipo} onChange={(e) => setTipo(e.target.value)}>{TIPOS_EVENTO.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <div className="marco"><table><thead><tr><th>Inicio</th><th>Título</th><th>Lugar</th></tr></thead><tbody>{ev.map((x, i) => <tr key={i} style={{ cursor: 'default' }}><td>{x.inicio.replace('T', ' ').slice(0, 16)}</td><td>{x.titulo}</td><td>{x.lugar || '—'}</td></tr>)}</tbody></table></div>
          <button className="p" onClick={importar}>Importar {ev.length} eventos</button></>}
        <p className="muted">No se importan asistentes, descripciones ni adjuntos. Los eventos recurrentes se importan como un único evento.</p>
      </div>
    </>)
}
