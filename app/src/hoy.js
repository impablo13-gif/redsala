// Lógica de «Hoy»: líneas de «¿Qué hago hoy?» y pendientes agrupados por vencimiento. Funciones puras, sin acceso a datos.
const DIA = 86400000
export const diasHasta = (fecha, hoy) => Math.round((Date.parse(String(fecha).slice(0, 10)) - Date.parse(hoy)) / DIA)
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`

export function lineasHoy(panel, semana, hoy) {
  const s = semana || { borradores: 0, vencidas: 0, agenda: [], acuerdos: [] }
  const l = []
  for (const e of panel.proximos) if (String(e.inicio).slice(0, 10) === hoy) l.push({ clave: 'hoy' + e.id, texto: `Hoy ${String(e.inicio).slice(11, 16)} · ${e.titulo}`, ruta: e.tipo === 'entrenamiento' ? 'entreno' : 'cal' })
  const partido = panel.proximos.find((e) => e.tipo === 'partido' && diasHasta(e.inicio, hoy) >= 1 && diasHasta(e.inicio, hoy) <= 30)
  if (partido) l.push({ clave: 'part', texto: `Partido «${partido.titulo}» en ${plural(diasHasta(partido.inicio, hoy), 'día', 'días')}`, ruta: 'part' })
  const c = panel.concentracion
  if (c?.estado === 'en_curso') l.push({ clave: 'conc', texto: `Concentración «${c.titulo}» en curso`, ruta: 'conc' })
  else if (c && diasHasta(c.inicio, hoy) >= 0 && diasHasta(c.inicio, hoy) <= 30) l.push({ clave: 'conc', texto: `Concentración «${c.titulo}» en ${plural(diasHasta(c.inicio, hoy), 'día', 'días')}`, ruta: 'conc' })
  if (s.borradores > 0) l.push({ clave: 'borradores', texto: `${plural(s.borradores, 'convocatoria', 'convocatorias')} en borrador`, ruta: 'conv' })
  if (s.vencidas > 0) l.push({ clave: 'vencidas', texto: `${plural(s.vencidas, 'revisión vencida', 'revisiones vencidas')}`, ruta: 'agenda' })
  if (s.agenda.length > 0) l.push({ clave: 'agenda', texto: `${plural(s.agenda.length, 'observación', 'observaciones')} en la agenda de esta semana`, ruta: 'agenda' })
  const venc = s.acuerdos.filter((a) => a.vence && a.vence <= hoy).length
  if (venc > 0) l.push({ clave: 'acuerdos', texto: `${plural(venc, 'acuerdo vence', 'acuerdos vencen')} hoy o ya ${venc === 1 ? 'venció' : 'vencieron'}`, ruta: 'acuerdos' })
  if (panel.incidencias.length > 0) l.push({ clave: 'incidencias', texto: `${plural(panel.incidencias.length, 'incidencia abierta', 'incidencias abiertas')}`, ruta: 'conc' })
  return l
}

// Reúne en una sola lista lo que tiene fecha y alguien debe hacer; cada origen que no se pudo leer llega vacío.
export function pendientes(panel, semana) {
  const s = semana || { agenda: [], acuerdos: [] }
  return [
    ...s.acuerdos.map((a) => ({ clave: 'a' + a.id, tipo: 'Acuerdo', titulo: a.titulo, fecha: a.vence || null, detalle: a.responsable || '', ruta: 'acuerdos', acuerdoId: a.id })),
    ...s.agenda.map((a) => ({ clave: 'o' + a.id, tipo: 'Observación', titulo: `Ver a ${a.jugador}`, fecha: a.fecha, detalle: [a.lugar, a.competicion].filter(Boolean).join(' · '), ruta: 'agenda' })),
    ...panel.revisiones.map((r, i) => ({ clave: 'r' + i, tipo: 'Revisión', titulo: r.jugador, fecha: r.fecha, detalle: '', ruta: 'agenda' })),
  ]
}

const GRUPOS = [['vencidas', 'Vencidas'], ['hoy', 'Hoy'], ['semana', 'Próximos 7 días'], ['despues', 'Más adelante'], ['sinFecha', 'Sin fecha']]
export function agruparPendientes(items, hoy) {
  const clave = (x) => { if (!x.fecha) return 'sinFecha'; const d = diasHasta(x.fecha, hoy); return d < 0 ? 'vencidas' : d === 0 ? 'hoy' : d <= 7 ? 'semana' : 'despues' }
  return GRUPOS.map(([k, etiqueta]) => [k, etiqueta, items.filter((x) => clave(x) === k).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)))]).filter(([, , xs]) => xs.length)
}

// Nueva fecha al posponer un acuerdo: el día siguiente a la mayor entre su fecha y hoy (lo vencido pasa a mañana).
export const posponer = (fecha, hoy) => new Date(Date.parse(([String(fecha || '').slice(0, 10), hoy].sort().at(-1))) + DIA).toISOString().slice(0, 10)
