import { useEffect, useMemo, useState } from 'react'
import { SELECCIONES, ESTADOS, cargarBase, actividadScouting } from './db.js'
import { Bloque, Barras, Linea, Indicador, SinDatos } from './Graficos.jsx'

const SEL = Object.fromEntries(SELECCIONES), HOY = new Date()
const edadDe = (nac) => { const d = new Date(nac); let e = HOY.getFullYear() - d.getFullYear(); if (HOY < new Date(HOY.getFullYear(), d.getMonth(), d.getDate())) e--; return e }
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const etiquetaMes = (m) => `${MESES[Number(m.slice(5)) - 1]} ${m.slice(2, 4)}`
const cuenta = (lista, fn) => { const m = new Map(); lista.forEach((x) => { const k = fn(x); m.set(k, (m.get(k) || 0) + 1) }); return m }
const SIN_POS = '(sin posición)'

export default function DashScouting({ uid, ir }) {
  const [base, setBase] = useState(null), [act, setAct] = useState(null), [error, setError] = useState('')
  useEffect(() => {
    setBase(null); setAct(null); setError('')
    Promise.all([cargarBase(uid), actividadScouting(uid)]).then(([b, a]) => { setBase(b); setAct(a) }).catch((e) => setError(String(e?.message || e)))
  }, [uid])

  const js = base?.jugadores || []
  // Pasa a la Base nacional con un filtro ya aplicado: el indicador y los registros que lo forman coinciden siempre.
  const verEn = (filtro) => { try { sessionStorage.setItem('redsala.filtro', JSON.stringify(filtro)) } catch (e) { /* sin filtro */ } ir('base') }
  const d = useMemo(() => {
    const vencida = (j) => j.scouting?.proxima_observacion && new Date(j.scouting.proxima_observacion) < HOY
    const porPos = [...cuenta(js, (j) => j.demarcacion_principal || SIN_POS)].sort((a, b) => b[1] - a[1])
    const porEst = ESTADOS.map(([k, t]) => ({ clave: k, etiqueta: t, valor: js.filter((j) => j.estado === k).length }))
    const edades = js.map((j) => edadDe(j.nacimiento)), minE = Math.min(...edades), maxE = Math.max(...edades)
    const porEdad = isFinite(minE) ? Array.from({ length: maxE - minE + 1 }, (_, i) => ({ clave: minE + i, etiqueta: `${minE + i} años`, valor: edades.filter((e) => e === minE + i).length })) : []
    const porSel = SELECCIONES.map(([id, n]) => ({ clave: id, etiqueta: n, valor: js.filter((j) => j.seleccion === id).length })).filter((x) => x.valor > 0)
    const conCcaa = js.filter((j) => j.comunidad_autonoma)
    return {
      porPos, porEst, sinEstado: js.filter((j) => !j.estado).length, porEdad, porSel, conCcaa: conCcaa.length,
      porCcaa: [...cuenta(conCcaa, (j) => j.comunidad_autonoma)].sort((a, b) => b[1] - a[1]).slice(0, 8),
      sinScouting: js.filter((j) => !j.scouting).length, vencidas: js.filter(vencida).length, sinObs: js.filter((j) => j.nObs === 0).length,
      alta: js.filter((j) => j.scouting?.prioridad === 'alta').length, enSeguimiento: js.filter((j) => j.estado && j.estado !== 'historico').length,
      prioritarios: js.filter((j) => j.scouting?.prioridad === 'alta').sort((a, b) => (b.scouting.interes || 0) - (a.scouting.interes || 0)).slice(0, 6),
    }
  }, [js])

  if (error) return <div className="aviso rojo">No se pudo cargar el dashboard: {error}</div>
  if (!base || !act) return <p className="muted">Cargando…</p>
  const n = js.length
  // Serie de 12 meses completa: un mes sin filas es un 0 real (el periodo está cubierto aunque no haya observaciones ese mes).
  const meses = Array.from({ length: 12 }, (_, i) => { const f = new Date(HOY.getFullYear(), HOY.getMonth() - 11 + i, 1); return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}` })
  const serie = meses.map((m) => ({ x: etiquetaMes(m), y: act.porMes.find((r) => r.mes === m)?.n || 0 }))
  const periodo = `${serie[0].x} – ${serie[11].x}`
  const totalSel = d.porSel.reduce((a, b) => a + b.valor, 0)

  return (
    <>
      <h1>Dashboard de scouting</h1>
      <p className="sub">Estado de la base de jugadores y de la actividad de observación. Solo cuenta lo que tu rol puede ver; cada indicador te lleva a los registros que lo forman.</p>
      {n === 0 ? <div className="tarjeta"><SinDatos texto="Tu rol no ve ningún jugador, o la base está vacía." /></div> : <>
        <div className="indicadores" style={{ marginBottom: 14 }}>
          <Indicador valor={n} etiqueta="jugadores en la base" mide="Jugadores que puedes ver" onClick={() => verEn({})} />
          <Indicador valor={d.enSeguimiento} etiqueta="en seguimiento activo" mide="Con un estado de seguimiento distinto de histórico" />
          <Indicador valor={d.sinScouting} etiqueta="sin ficha de scouting" onClick={() => verEn({ sinScouting: true })} />
          <Indicador valor={d.sinObs} etiqueta="sin ninguna observación" mide="Jugadores con 0 observaciones registradas" onClick={() => verEn({ sinObs: true })} />
          <Indicador valor={d.alta} etiqueta="prioridad alta" onClick={() => verEn({ prioridad: 'alta' })} />
          <Indicador valor={d.vencidas} etiqueta="revisiones vencidas" mide="Próxima observación anterior a hoy" onClick={() => verEn({ revisionVencida: true })} />
        </div>
        <div className="dash">
          <Bloque titulo="Actividad de observación" fuente="observaciones registradas" periodo={periodo} n={act.total} ayuda="Observaciones por mes">
            <Linea puntos={serie} descripcion={`Observaciones por mes entre ${periodo}`} />
          </Bloque>
          <Bloque titulo="Observaciones por observador" fuente="observaciones registradas" periodo="todo el histórico" n={act.total} ayuda="Quién registra las observaciones">
            <Barras datos={act.porObservador.map((o) => ({ etiqueta: o.nombre, valor: o.n }))} total={act.total} />
          </Bloque>
          <Bloque titulo="Seguimiento por estado" fuente="seguimiento actual de la temporada" n={n} ayuda="Cuántos jugadores hay en cada estado">
            <Barras datos={d.porEst.filter((x) => x.valor > 0)} total={n} onClick={(x) => verEn({ estado: x.clave })} />
            {d.sinEstado > 0 && <p className="muted" style={{ fontSize: 12, marginBottom: 0 }}>{d.sinEstado} jugador(es) todavía sin estado de seguimiento.</p>}
          </Bloque>
          <Bloque titulo="Distribución por posición" fuente="ficha del jugador (posición principal)" n={n} ayuda="Posición habitual, no función en un partido">
            <Barras datos={d.porPos.map(([e, v]) => ({ etiqueta: e, valor: v }))} total={n} onClick={(x) => x.etiqueta !== SIN_POS && verEn({ pos: x.etiqueta })} />
          </Bloque>
          <Bloque titulo="Distribución por edad" fuente="fecha de nacimiento" periodo={`a ${HOY.toISOString().slice(0, 10)}`} n={n}>
            <Barras datos={d.porEdad} total={n} onClick={(x) => verEn({ edadMin: String(x.clave), edadMax: String(x.clave) })} />
          </Bloque>
          <Bloque titulo="Distribución por selección" fuente="pertenencia vigente" n={totalSel} ayuda="Los jugadores sin selección asignada no aparecen aquí">
            <Barras datos={d.porSel} total={totalSel} onClick={(x) => verEn({ seleccion: x.clave })} />
          </Bloque>
          <Bloque titulo="Distribución territorial" fuente="comunidad autónoma de la ficha" n={d.conCcaa} ayuda={`${d.conCcaa} de ${n} jugadores tienen comunidad registrada`}>
            {d.conCcaa < Math.max(3, Math.ceil(n / 2))
              ? <SinDatos texto="Hay pocas fichas con comunidad registrada: no se muestra la distribución para no sacar conclusiones de una muestra insuficiente." />
              : <Barras datos={d.porCcaa.map(([e, v]) => ({ etiqueta: e, valor: v }))} total={d.conCcaa} onClick={(x) => verEn({ ccaa: x.etiqueta })} />}
          </Bloque>
          <Bloque titulo="Jugadores prioritarios" fuente="ficha de scouting (prioridad alta, por interés 1-5)" n={d.alta} ayuda="El interés lo fija el observador; no es una puntuación calculada">
            {d.prioritarios.length === 0 ? <SinDatos texto="Ningún jugador marcado con prioridad alta." />
              : <ul className="lista">{d.prioritarios.map((j) => <li key={j.id}><b>{j.apellidos}, {j.nombre}</b> <span className="muted">· {j.demarcacion_principal || 'sin posición'} · {SEL[j.seleccion] || 'sin selección'} · interés {j.scouting.interes ?? '—'}/5 · {j.nObs} obs.</span></li>)}</ul>}
          </Bloque>
          <Bloque titulo="Últimas observaciones" fuente="observaciones registradas" n={act.total}>
            {act.ultimas.length === 0 ? <SinDatos texto="Todavía no hay observaciones registradas." />
              : <ul className="lista">{act.ultimas.map((o, i) => <li key={i}><b>{o.jugador}</b> <span className="muted">· {o.fecha} · {o.contexto}</span></li>)}</ul>}
          </Bloque>
        </div>
        <p className="muted" style={{ marginTop: 12, fontSize: 12 }}>Los porcentajes son sobre el total mostrado en cada bloque. Una barra a 0 significa «ninguno»; el aviso de datos insuficientes significa «sin datos».</p></>}
    </>)
}
