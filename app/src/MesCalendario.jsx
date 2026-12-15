// Cuadrícula mensual compartida por el calendario de la selección y el calendario general.
import { celdasDelMes, elementosDelDia } from './calendario.js'

export default function MesCalendario({ anio, mes, elementos, colorDe, hoy, seleccionado, onDia, solapes }) {
  return (
    <div className="mes">
      {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((x) => <div key={x} className="mes-cab">{x}</div>)}
      {celdasDelMes(anio, mes).map((c) => {
        if (!c.dentro) return <div key={c.iso} className="mes-dia fuera-mes" />
        const del = elementosDelDia(elementos, c.iso)
        const clase = 'mes-dia' + (c.iso === hoy ? ' hoy' : '') + (c.iso === seleccionado ? ' marcado' : '')
        const contenido = <>
          <span className="n">{c.d}{solapes?.has(c.iso) && <span className="solape" title="Hay eventos que se pisan" role="img" aria-label="Eventos que se pisan"> ⚠</span>}</span>
          {del.slice(0, 3).map((e) => <span key={e.origen + e.id} className="ev" title={`${e.titulo} · ${e.origen}`} style={{ background: colorDe(e) }}>{e.titulo}</span>)}
          {del.length > 3 && <span className="muted" style={{ fontSize: 11 }}>+{del.length - 3} más</span>}
        </>
        return onDia
          ? <button key={c.iso} type="button" className={clase} onClick={() => onDia(c.iso)} aria-label={`${c.d}, ${del.length} elementos`} aria-pressed={c.iso === seleccionado}>{contenido}</button>
          : <div key={c.iso} className={clase}>{contenido}</div>
      })}
    </div>)
}
