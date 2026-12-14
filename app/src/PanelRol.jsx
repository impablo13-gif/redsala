// Panel por rol: cada profesional ve lo suyo, en tarjetas legibles en móvil. Los permisos los decide la base de datos: lo que un rol no puede ver, no aparece.
import { useEffect, useState } from 'react'
import {
  SELECCIONES, cargarBase, listarMicrociclos, diasMicrociclo, sesionesMicrociclo, resumenMicrociclo, umbralesRpe, disponibilidadJugador, leerAutorizacionesSalud, leerLesiones,
} from './db.js'
import { Bloque, Indicador, SinDatos, Linea } from './Graficos.jsx'
import { TIPOS } from './Microciclos.jsx'

const hoy = () => new Date().toISOString().slice(0, 10)
const tipoDe = (t) => { const x = TIPOS.find((y) => y[0] === t); return x ? `${x[2]} ${x[1]}` : 'Sin definir' }
const ESTADO = { activa: 'Activa', seguimiento: 'En seguimiento', recuperacion: 'Recuperación', reincorporacion: 'Reincorporación progresiva' }
const REST = { ninguna: 'sin restricción', parcial: 'con limitaciones', sin_entrenar: 'no entrena', baja_competicion: 'baja para competir' }

async function microEnCurso(uid, sel) {
  const m = (await listarMicrociclos(uid, sel)).find((x) => x.desde <= hoy() && hoy() <= x.hasta && !x.plantilla)
  if (!m) return null
  const [dias, ses] = await Promise.all([diasMicrociclo(uid, m.id), sesionesMicrociclo(uid, m.id)])
  const res = await resumenMicrociclo(uid, m.id).catch(() => null)                  // null: este rol no ve cargas
  return { m, tipoHoy: dias.find((d) => d.fecha === hoy())?.tipo, sesHoy: ses.filter((s) => s.fecha === hoy()), res, hoy: res?.find((r) => r.fecha === hoy()) }
}

export function PanelRol({ uid, usuario, sel, ir }) {
  const rol = usuario.rol, nacional = rol === 'Administración' || rol === 'Coordinación', sanitario = rol === 'Fisioterapeuta' || rol === 'Médico'
  const [d, setD] = useState(null)
  useEffect(() => {
    let vivo = true
    ;(async () => {
      const out = {}
      if (nacional) out.selecciones = await Promise.all(SELECCIONES.map(async ([id, n]) => ({ id, n, micro: await microEnCurso(uid, id).catch(() => null) })))
      else {
        out.micro = await microEnCurso(uid, sel).catch(() => null)
        const jugs = (await cargarBase(uid).catch(() => ({ jugadores: [] }))).jugadores.filter((j) => j.seleccion === sel).slice(0, 40)
        out.nJugadores = jugs.length
        if (sanitario) {
          out.sinAut = 0; out.lesiones = []
          for (const j of jugs) {
            const auts = await leerAutorizacionesSalud(uid, j.id).catch(() => null)
            if (!auts || !auts.some((a) => a.vigente)) { out.sinAut++; continue }
            for (const l of await leerLesiones(uid, j.id).catch(() => [])) if (l.estado !== 'alta') out.lesiones.push({ ...l, jugador: `${j.nombre} ${j.apellidos}` })
          }
        } else if (rol !== 'Analista') {
          out.disp = { disponible: 0, limitado: 0, no_disponible: 0, sin_datos: 0 }
          for (const j of jugs) { const x = await disponibilidadJugador(uid, j.id).catch(() => 'sin_datos'); out.disp[x] = (out.disp[x] || 0) + 1 }
          out.umbrales = await umbralesRpe(uid, sel).catch(() => null)
        }
      }
      if (vivo) setD(out)
    })()
    return () => { vivo = false }
  }, [uid, sel, rol, nacional, sanitario])
  if (!d) return <div className="tarjeta"><p className="muted">Cargando tu panel…</p></div>

  const micro = d.micro
  const cabecera = <h2 style={{ marginTop: 0 }}>Mi panel · {rol}{nacional ? '' : ` · ${sel.toUpperCase()}`}</h2>

  if (nacional) return (
    <div>{cabecera}
      <Bloque titulo="Estado de las selecciones" fuente="Microciclos de cada selección" periodo={`hoy, ${hoy()}`} n={d.selecciones.length}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8 }}>
          {d.selecciones.map((s) => (
            <div key={s.id} className="tarjeta"><strong>{s.n}</strong>
              {s.micro ? <><div>{s.micro.m.nombre}</div><div>Hoy: {tipoDe(s.micro.tipoHoy)}</div><div className="muted">{s.micro.sesHoy.length} sesión(es) hoy</div></>
                : <div className="muted">Sin microciclo en curso</div>}</div>))}
        </div>
      </Bloque>
      <p className="muted">Coordinación y administración no ven salud ni RPE por jugador.</p>
    </div>)

  return (
    <div>{cabecera}
      <Bloque titulo="Microciclo en curso" fuente="Microciclos de la selección" periodo={`hoy, ${hoy()}`}>
        {!micro ? <><SinDatos texto="No hay un microciclo en curso." /><button onClick={() => ir('micro')}>Ir a Microciclos</button></>
          : <>
            <p style={{ margin: '0 0 6px' }}><strong>{micro.m.nombre}</strong> · {micro.m.desde} → {micro.m.hasta}</p>
            <p style={{ margin: '0 0 6px' }}>Hoy: {tipoDe(micro.tipoHoy)} · {micro.sesHoy.length} sesión(es)</p>
            {micro.hoy && micro.hoy.sesiones > 0 && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Indicador valor={micro.hoy.carga_prevista || '—'} etiqueta="Carga prevista hoy" mide="RPE previsto × minutos" />
              <Indicador valor={micro.hoy.carga_media ?? '—'} etiqueta="Carga real (media)" mide="Media de RPE × minutos de los registros" />
              <Indicador valor={micro.hoy.pendientes} etiqueta="RPE pendientes" mide="Jugadores sin RPE en las sesiones de hoy" onClick={() => ir('micro')} />
            </div>}
            <p><button onClick={() => ir('micro')}>Abrir microciclo</button></p>
          </>}
      </Bloque>

      {micro?.res && micro.res.some((r) => r.carga_total > 0) && (
        <Bloque titulo="Carga interna total por día" fuente="RPE × minutos" periodo={`${micro.m.desde} → ${micro.m.hasta}`} n={micro.res.reduce((a, r) => a + r.registros, 0)}>
          <Linea puntos={micro.res.map((r) => ({ x: r.fecha.slice(5), y: r.carga_total }))} descripcion="Carga interna total por día del microciclo en curso" />
        </Bloque>)}

      {d.disp && (
        <Bloque titulo="Disponibilidad del plantel" fuente="Disponibilidad autorizada por el titular" n={d.nJugadores} ayuda="Solo estado: sin diagnóstico">
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Indicador valor={d.disp.disponible} etiqueta="✔ Disponibles" /><Indicador valor={d.disp.limitado} etiqueta="◐ Limitados" />
            <Indicador valor={d.disp.no_disponible} etiqueta="✖ No disponibles" /><Indicador valor={d.disp.sin_datos} etiqueta="? Sin datos" mide="El titular no ha autorizado compartir la disponibilidad" />
          </div>
        </Bloque>)}
      {d.disp && !d.umbrales && <div className="aviso">Los umbrales del semáforo de RPE no están configurados: solo se muestran valores. Los fija el cuerpo técnico en Microciclos.</div>}

      {sanitario && (
        <Bloque titulo="Lesiones y seguimiento" fuente="Registros de salud con autorización firmada vigente" n={d.nJugadores} ayuda="No es una valoración clínica">
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Indicador valor={d.lesiones.filter((l) => l.estado === 'activa').length} etiqueta="! Activas" />
            <Indicador valor={d.lesiones.filter((l) => l.estado !== 'activa').length} etiqueta="En seguimiento o reincorporación" />
            <Indicador valor={d.sinAut} etiqueta="Sin autorización vigente" mide="No se puede registrar ni leer salud de estos jugadores" onClick={() => ir('salud')} />
          </div>
          {d.lesiones.length === 0 ? <SinDatos texto="Sin lesiones en curso entre los jugadores con autorización." />
            : <ul>{d.lesiones.map((l) => <li key={l.id}><strong>{l.jugador}</strong> · {l.zona} · {ESTADO[l.estado]} · {REST[l.restriccion]}</li>)}</ul>}
          <button onClick={() => ir('salud')}>Abrir Salud y lesiones</button>
        </Bloque>)}

      {rol === 'Analista' && <Bloque titulo="Tu trabajo" fuente="Accesos directos"><button onClick={() => ir('inf')}>Informes</button> <button onClick={() => ir('riv')}>Rivales y scouting</button></Bloque>}
    </div>)
}
