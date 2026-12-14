// Pestaña «Evolución» del expediente: actividad de observación, seguimiento y rendimiento en partidos del jugador.
// Solo muestra lo que está registrado. No hay puntuación global: cada dato lleva su fuente, su periodo y su muestra.
import { useEffect, useMemo, useState } from 'react'
import { ESTADOS, estadisticasJugador } from './db.js'
import { Bloque, Barras, Linea, Indicador, SinDatos } from './Graficos.jsx'
import { descargar } from './util.js'
import { xlsxBlob } from './exportar.js'
import { resumenCampo, resumenPortero, fmt, MIN_MUESTRA, MIN_TIROS } from './estadistica.js'

const ETIQ = Object.fromEntries(ESTADOS)
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

export default function Evolucion({ uid, j, det }) {
  const [est, setEst] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { setEst(null); setError(''); estadisticasJugador(uid, j.id, !!j.porta).then(setEst).catch((e) => { setEst({ campo: [], portero: [] }); setError(String(e?.message || e)) }) }, [uid, j.id, j.porta])

  const serie = useMemo(() => {
    const hoy = new Date()
    const meses = Array.from({ length: 12 }, (_, i) => { const f = new Date(hoy.getFullYear(), hoy.getMonth() - 11 + i, 1); return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}` })
    return meses.map((m) => ({ x: `${MESES[Number(m.slice(5)) - 1]} ${m.slice(2, 4)}`, y: det.obs.filter((o) => String(o.fecha).slice(0, 7) === m).length }))
  }, [det.obs])

  if (!est) return <p className="muted">Cargando…</p>
  const rc = resumenCampo(est.campo), rp = resumenPortero(est.portero)
  const orden = [...est.campo].sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)))
  const cambios = [...det.hist].sort((a, b) => String(a.en).localeCompare(String(b.en)))
  const observadores = new Set(det.obs.map((o) => o.observador_id).filter(Boolean)).size

  return (
    <div className="form">
      {error && <div className="aviso" role="alert">No se pudieron leer las estadísticas: {error}</div>}
      <p className="muted" style={{ margin: 0 }}>Evolución a partir de lo registrado. Los cambios entre observaciones pueden deberse a que las hicieron <b>observadores distintos</b>, en <b>competiciones o contextos distintos</b>: no se interpretan como mejora o empeoramiento. La lectura de estadísticas queda registrada por la base de datos.</p>

      <div className="herr no-imprimir" style={{ margin: 0 }}><button disabled={!est.campo.length && !est.portero.length} onClick={async () => descargar(await xlsxBlob([
        { nombre: 'Partidos (campo)', filas: [['Fecha', 'Rival', 'Competición', 'Titular', 'Minutos', 'Goles', 'Asistencias', 'Faltas', 'Amarillas', 'Rojas', 'Tiros', 'Tiros a puerta', 'Pérdidas', 'Recuperaciones'], ...est.campo.map((p) => [p.fecha, p.rival, p.competicion, p.titular ? 'sí' : 'no', p.minutos, p.goles, p.asistencias, p.faltas, p.amarillas, p.rojas, p.tiros, p.tiros_a_puerta, p.perdidas, p.recuperaciones])] },
        ...(est.portero.length ? [{ nombre: 'Partidos (portero)', filas: [['Fecha', 'Rival', 'Competición', 'Minutos', 'Tiros a puerta recibidos', 'Paradas', 'Goles encajados', 'Min. portero-jugador'], ...est.portero.map((p) => [p.fecha, p.rival, p.competicion, p.minutos, p.tiros_a_puerta_recibidos, p.paradas, p.goles_encajados, p.minutos_portero_jugador])] }] : []),
        { nombre: 'Observaciones', filas: [['Fecha', 'Contexto', 'Club observado', 'Nota'], ...det.obs.map((o) => [o.fecha, o.contexto, o.club_observado, o.nota])] },
      ]), 'evolucion_jugador.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')}>Descargar Excel del jugador</button><span className="muted">Datos tal como están registrados (vacío = no registrado).</span></div>
      <div className="indicadores">
        <Indicador valor={det.obs.length} etiqueta="observaciones" mide="Observaciones registradas del jugador" />
        <Indicador valor={observadores || '—'} etiqueta="observadores distintos" mide="Cuántas personas distintas han observado al jugador" />
        <Indicador valor={rc.partidos} etiqueta="partidos con estadísticas" />
        <Indicador valor={rc.minutos} etiqueta="minutos registrados" mide="Suma de minutos de los partidos que los tienen" />
      </div>

      <Bloque titulo="Actividad de observación" fuente="observaciones registradas del jugador" periodo={`${serie[0].x} – ${serie[11].x}`} n={det.obs.length} ayuda="Observaciones por mes">
        <Linea puntos={serie} descripcion="Observaciones del jugador por mes en los últimos 12 meses" />
      </Bloque>

      <Bloque titulo="Seguimiento" fuente="historial de estados (solo se añade, no se edita)" n={cambios.length}>
        {cambios.length ? <ol className="lista">{cambios.map((h, i) => <li key={i}><span className={'chip e-' + h.estado}>{ETIQ[h.estado]}</span> <small className="muted">{String(h.en).slice(0, 10)}{h.nota ? ' · ' + h.nota : ''}</small></li>)}</ol> : <SinDatos texto="Sin cambios de estado registrados." />}
      </Bloque>

      {!j.porta && (
        <Bloque titulo="Rendimiento en partidos" fuente="estadísticas de partido registradas" n={rc.partidos} ayuda="Totales y tasas por 40 minutos">
          {rc.partidos === 0 ? <SinDatos texto="Sin estadísticas de partido registradas para este jugador." /> : <>
            <table><thead><tr><th>Dato</th><th>Total</th><th>Por 40 min</th></tr></thead><tbody>
              <tr style={{ cursor: 'default' }}><td>Goles</td><td>{rc.goles}</td><td>{fmt(rc.golesPor40)}</td></tr>
              <tr style={{ cursor: 'default' }}><td>Asistencias</td><td>{rc.asistencias}</td><td>{fmt(rc.asistenciasPor40)}</td></tr>
              <tr style={{ cursor: 'default' }}><td>Faltas</td><td>{rc.faltas}</td><td>{fmt(rc.faltasPor40)}</td></tr></tbody></table>
            {!rc.suficiente && <p className="muted" style={{ marginBottom: 0 }}>Muestra insuficiente para calcular tasas: {rc.minutos} min registrados (mínimo {MIN_MUESTRA}). Un «—» es «no calculable», no un cero.</p>}
            <h3 style={{ margin: '12px 0 6px' }}>Recuentos de fútbol sala</h3>
            {Object.values(rc.fs).every((v) => typeof v !== 'object' || v.partidos === 0) ? <p className="muted">Todavía no se han registrado tiros, pérdidas ni recuperaciones de este jugador. «—» significa no registrado, no cero.</p> : <>
              <table><thead><tr><th>Dato</th><th>Total</th><th>Partidos con dato</th><th>Por 40 min</th></tr></thead><tbody>
                {[['Tiros', 'tiros'], ['Tiros a puerta', 'tiros_a_puerta'], ['Pérdidas', 'perdidas'], ['Recuperaciones', 'recuperaciones']].map(([t, k]) => <tr key={k} style={{ cursor: 'default' }}><td>{t}</td><td>{fmt(rc.fs[k].total)}</td><td>{rc.fs[k].partidos}</td><td>{fmt(rc.fs[k].por40)}</td></tr>)}
                <tr style={{ cursor: 'default' }}><td>Acierto a puerta</td><td colSpan="3">{rc.fs.pctPuerta !== null ? rc.fs.pctPuerta + ' % (sobre ' + rc.fs.tirosParaPct + ' tiros)' : '— (se muestra con al menos ' + MIN_TIROS + ' tiros registrados en partidos con ambos datos)'}</td></tr></tbody></table>
              <p className="muted" style={{ marginBottom: 0 }}>Cada dato solo cuenta los partidos donde se registró; la tasa por 40 min usa solo los minutos de esos partidos y exige {MIN_MUESTRA} min.</p></>}
            {rc.sinMinutos > 0 && <p className="muted" style={{ marginBottom: 0 }}>{rc.sinMinutos} partido(s) sin minutos registrados: cuentan en los totales, pero no en las tasas.</p>}
            <h3 style={{ margin: '12px 0 6px' }}>Minutos por partido</h3>
            <Barras datos={orden.filter((p) => p.minutos !== null).map((p) => ({ clave: p.partido_id, etiqueta: `${String(p.fecha).slice(5, 10)} · ${p.rival || 'rival'}`, valor: p.minutos }))} unidad=" min" />
          </>}
        </Bloque>)}

      {j.porta && (
        <Bloque titulo="Rendimiento como portero" fuente="estadísticas de partido (recuentos introducidos por el cuerpo técnico)" n={rp.partidos} ayuda="No se trata como un jugador de campo">
          {rp.partidos === 0 ? <SinDatos texto="Sin estadísticas de portero registradas." /> : <>
            <table><thead><tr><th>Dato</th><th>Valor</th></tr></thead><tbody>
              <tr style={{ cursor: 'default' }}><td>Tiros a puerta recibidos</td><td>{rp.tiros}</td></tr>
              <tr style={{ cursor: 'default' }}><td>Paradas</td><td>{rp.paradas}</td></tr>
              <tr style={{ cursor: 'default' }}><td>Goles encajados</td><td>{rp.encajados}</td></tr>
              <tr style={{ cursor: 'default' }}><td>Porcentaje de paradas</td><td>{rp.suficiente ? rp.pctParadas + ' % (sobre ' + rp.tiros + ' tiros)' : '— (muestra insuficiente)'}</td></tr>
              <tr style={{ cursor: 'default' }}><td>Minutos como portero-jugador</td><td>{rp.minutosPorteroJugador}</td></tr></tbody></table>
            {!rp.suficiente && <p className="muted" style={{ marginBottom: 0 }}>El porcentaje solo se muestra con al menos {MIN_TIROS} tiros recibidos registrados ({rp.tiros} ahora).</p>}
            {rp.partidos > rp.conDatos && <p className="muted" style={{ marginBottom: 0 }}>{rp.partidos - rp.conDatos} partido(s) sin datos de tiros/paradas: no cuentan en el porcentaje.</p>}
          </>}
        </Bloque>)}
    </div>)
}
