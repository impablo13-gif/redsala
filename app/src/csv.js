// Lectura de estadísticas de partido desde CSV (separador «;» o «,», comillas dobles, UTF-8 con o sin BOM).
// Columnas reconocidas (sin distinguir mayúsculas ni acentos): fecha, rival, dorsal, minutos, goles, asistencias, faltas, amarillas, rojas,
// de fútbol sala: tiros, tiros_puerta (a puerta), perdidas, recuperaciones; y para porteros: tiros_recibidos (a puerta), paradas, encajados (goles encajados). Una fila = un jugador en un partido (se agrupa por fecha + rival).
// Lo que falta se queda vacío (null): nunca se rellena ni se estima.
const norm = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()

export function partirCSV(texto) {
  const t = texto.replace(/^\uFEFF/, '')
  const sep = (t.split('\n')[0].match(/;/g) || []).length >= (t.split('\n')[0].match(/,/g) || []).length ? ';' : ','
  const filas = []; let fila = [], cel = '', q = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cel += '"'; i++ } else q = false } else cel += c }
    else if (c === '"') q = true
    else if (c === sep) { fila.push(cel); cel = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; fila.push(cel); cel = ''; if (fila.some((x) => x.trim() !== '')) filas.push(fila); fila = [] }
    else cel += c
  }
  fila.push(cel); if (fila.some((x) => x.trim() !== '')) filas.push(fila)
  return filas
}

const ALIAS = { fecha: 'fecha', date: 'fecha', rival: 'rival', dorsal: 'dorsal', numero: 'dorsal', minutos: 'minutos', min: 'minutos', goles: 'goles', asistencias: 'asistencias', faltas: 'faltas', amarillas: 'amarillas', rojas: 'rojas',
  tiros: 'tiros', tiros_realizados: 'tiros', tiros_puerta: 'tiros_puerta', tiros_a_puerta: 'tiros_puerta', perdidas: 'perdidas', recuperaciones: 'recuperaciones',
  tiros_recibidos: 'tiros_recibidos', tiros_a_puerta_recibidos: 'tiros_recibidos', paradas: 'paradas', encajados: 'encajados', goles_encajados: 'encajados', gf: 'gf', gc: 'gc' }
const entero = (v) => { if (v === undefined || String(v).trim() === '') return null; const n = Number(String(v).trim().replace(',', '.')); return Number.isInteger(n) && n >= 0 ? n : NaN }

export const CAMPOS_CSV = [['fecha', 'Fecha (AAAA-MM-DD)', true], ['rival', 'Rival', true], ['dorsal', 'Dorsal', true], ['minutos', 'Minutos'], ['goles', 'Goles'], ['asistencias', 'Asistencias'], ['faltas', 'Faltas'], ['amarillas', 'Amarillas'], ['rojas', 'Rojas'],
  ['tiros', 'Tiros'], ['tiros_puerta', 'Tiros a puerta'], ['perdidas', 'Pérdidas'], ['recuperaciones', 'Recuperaciones'], ['tiros_recibidos', 'Tiros recibidos (portero)'], ['paradas', 'Paradas (portero)'], ['encajados', 'Goles encajados (portero)'], ['gf', 'Goles a favor del equipo'], ['gc', 'Goles en contra del equipo']]

// Reconoce las columnas por su nombre. Devuelve las cabeceras, qué columna corresponde a cada campo y qué campos obligatorios faltan.
export function analizarCSV(texto) {
  const filas = partirCSV(texto)
  const cabeceras = filas[0] || [], auto = {}
  cabeceras.forEach((h, i) => { const k = ALIAS[norm(h).replace(/\s+/g, '_')]; if (k && auto[k] === undefined) auto[k] = i })
  return { cabeceras, auto, faltan: CAMPOS_CSV.filter(([k, , obl]) => obl && auto[k] === undefined).map(([k]) => k), firma: cabeceras.map((h) => norm(h)).join('|') }
}

// `mapa` (opcional): { campo: índiceDeColumna }. Si no se da, se reconocen las columnas por su nombre.
export function leerCSVPartidos(texto, mapa = null) {
  const filas = partirCSV(texto)
  if (filas.length < 2) throw new Error('El CSV necesita una fila de cabecera y al menos una fila de datos.')
  const cab = filas[0].map((h) => ALIAS[norm(h).replace(/\s+/g, '_')] || null)
  if (mapa) { cab.fill(null); for (const [campo, i] of Object.entries(mapa)) if (Number.isInteger(i) && i >= 0 && i < cab.length) cab[i] = campo }
  for (const obl of ['fecha', 'rival', 'dorsal']) if (!cab.includes(obl)) throw new Error('Falta la columna «' + obl + '». Columnas válidas: fecha, rival, dorsal, minutos, goles, asistencias, faltas, amarillas, rojas, tiros, paradas, encajados (y opcionalmente gf, gc).')
  const partidos = new Map(), errores = []
  filas.slice(1).forEach((f, n) => {
    const r = {}; cab.forEach((k, i) => { if (k) r[k] = f[i] })
    const fecha = new Date(String(r.fecha || '').trim() + 'T00:00:00Z')
    if (Number.isNaN(fecha.getTime())) { errores.push('Fila ' + (n + 2) + ': fecha no válida (usa AAAA-MM-DD).'); return }
    const rival = String(r.rival || '').trim().slice(0, 60)
    if (!rival) { errores.push('Fila ' + (n + 2) + ': falta el rival.'); return }
    const num = {}; for (const k of ['dorsal', 'minutos', 'goles', 'asistencias', 'faltas', 'amarillas', 'rojas', 'tiros', 'tiros_puerta', 'perdidas', 'recuperaciones', 'tiros_recibidos', 'paradas', 'encajados', 'gf', 'gc']) num[k] = entero(r[k])
    const malo = Object.entries(num).find(([, v]) => Number.isNaN(v))
    if (malo) { errores.push('Fila ' + (n + 2) + ': «' + malo[0] + '» debe ser un número entero no negativo.'); return }
    if (num.minutos !== null && num.minutos > 60) { errores.push('Fila ' + (n + 2) + ': minutos mayor que 60.'); return }
    if (num.tiros_puerta !== null && num.tiros !== null && num.tiros_puerta > num.tiros) { errores.push('Fila ' + (n + 2) + ': los tiros a puerta no pueden superar los tiros.'); return }
    if (num.paradas !== null && num.tiros_recibidos !== null && num.paradas > num.tiros_recibidos) { errores.push('Fila ' + (n + 2) + ': las paradas no pueden superar los tiros recibidos.'); return }
    const k = fecha.toISOString().slice(0, 10) + '|' + rival.toLowerCase()
    if (!partidos.has(k)) partidos.set(k, { fecha, rival, gf: num.gf ?? '', gc: num.gc ?? '', jug: [], completo: true })
    partidos.get(k).jug.push({ dorsal: num.dorsal, minutos: num.minutos, goles: num.goles ?? 0, asistencias: num.asistencias ?? 0, faltas: num.faltas ?? 0, amarillas: num.amarillas ?? 0, rojas: num.rojas ?? 0, tiros: num.tiros, tiros_a_puerta: num.tiros_puerta, perdidas: num.perdidas, recuperaciones: num.recuperaciones, tiros_recibidos: num.tiros_recibidos, paradas: num.paradas, encajados: num.encajados })
  })
  if (!partidos.size) throw new Error(errores[0] || 'El CSV no contiene ningún partido válido.')
  return { partidos: [...partidos.values()].sort((a, b) => b.fecha - a.fecha), errores }
}
