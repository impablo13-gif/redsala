// Hoja del banquillo: el plan del partido y la lectura del rival en UNA página imprimible (A4), pensada para llevar a la pista.
// Solo muestra lo que está escrito; sin nombres de jugadores (el plan los describe por funciones). Las jugadas de ABP elegidas son las aprobadas.
import { useEffect, useState } from 'react'
import { PLAN_CLAVES, fichasRival } from './db.js'

const ORDEN = ['objetivos', 'rival', 'ataque', 'defensa', 'transiciones', 'abp', 'situaciones_especiales', 'quintetos', 'individualidades', 'tiempos_y_faltas', 'banquillo', 'ajustes', 'plan_b', 'mensajes', 'descanso']
const NOMBRE = Object.fromEntries(PLAN_CLAVES)

export default function HojaBanquillo({ uid, sel, selNombre, partido, sec, abp, mdj, cerrar }) {
  const [ficha, setFicha] = useState(undefined)
  useEffect(() => { if (partido.rival_id) fichasRival(uid, partido.rival_id, sel).then((f) => setFicha(f[0] || null)).catch(() => setFicha(null)); else setFicha(null) }, [uid, sel, partido.rival_id])
  const escritas = ORDEN.filter((k) => (sec[k] || '').trim())
  const rivalLin = ficha ? [['Sistema', ficha.sistema], ['Defensa', [ficha.defensa, ficha.altura_defensa].filter(Boolean).join(' · ')], ['Portero-jugador', ficha.usa_portero_jugador === null || ficha.usa_portero_jugador === undefined ? '' : (ficha.usa_portero_jugador ? 'sí' : 'no')], ['Fortalezas', ficha.fortalezas], ['Debilidades', ficha.debilidades], ['Recomendaciones', ficha.recomendaciones]].filter(([, v]) => v) : []
  const texto = (v) => <span style={{ whiteSpace: 'pre-wrap' }}>{v}</span>
  return (
    <div className="hoja-1pg" role="dialog" aria-label="Hoja del banquillo">
      <div className="no-imprimir hoja-barra"><button className="p" onClick={() => window.print()}>Imprimir / PDF</button><button onClick={cerrar}>Cerrar</button><span className="muted">Una página A4. Solo sale lo escrito en el plan; si no cabe, acorta los textos.</span></div>
      <header className="hoja-cab"><b>{selNombre} · vs {partido.rival || 'rival por confirmar'}</b><span>{String(partido.fecha).slice(0, 10)}</span></header>
      {mdj.length > 0 && <p className="hoja-linea"><b>Modelo (adoptado):</b> {mdj.map((o) => o.titulo).join(' · ')}</p>}
      {rivalLin.length > 0 && <section className="hoja-bloque hoja-rival"><h4>Rival (ficha de scouting)</h4>{rivalLin.map(([t, v]) => <p key={t}><b>{t}:</b> {texto(v)}</p>)}</section>}
      <div className="hoja-rejilla">
        {escritas.map((k) => <section key={k} className="hoja-bloque"><h4>{NOMBRE[k]}</h4><p>{texto(sec[k])}</p>{k === 'abp' && abp.length > 0 && <p><b>Jugadas:</b> {abp.map((a) => a.nombre).join(', ')}</p>}</section>)}
      </div>
      {!escritas.length && !rivalLin.length && <p className="muted">El plan de este partido está vacío: escribe al menos los objetivos y los mensajes.</p>}
      <footer className="hoja-pie">Documento interno · sin nombres de jugadores · generado desde RedSala</footer>
    </div>)
}
