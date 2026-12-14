// Reglas de rigor para las estadísticas de jugador. Una cifra solo se calcula si hay datos que la permitan; se muestra siempre con su muestra.
// MIN_MUESTRA es un criterio de prudencia de la aplicación (no un umbral estadístico): por debajo, la tasa por 40 minutos se oculta.
// Se puede ajustar aquí. 40 min = duración de un partido de fútbol sala (2 × 20 min de juego); lo que registre cada competición puede variar.
export const MIN_MUESTRA = 120
export const MIN_TIROS = 10          // tiros mínimos para mostrar un porcentaje (paradas de un portero; acierto a puerta de un jugador)

const suma = (arr, k) => arr.reduce((a, x) => a + (x[k] ?? 0), 0)
const conMinutos = (filas) => filas.filter((f) => f.minutos !== null && f.minutos !== undefined)

// Resumen de un jugador de campo. `minutos` solo cuenta partidos con minutos registrados; `sinMinutos` avisa de los que no lo tienen.
export function resumenCampo(filas) {
  const m = conMinutos(filas), min = suma(m, 'minutos')
  const tasa = (k) => (min >= MIN_MUESTRA ? Math.round((suma(m, k) / min) * 40 * 100) / 100 : null)
  return {
    partidos: filas.length, conMinutos: m.length, sinMinutos: filas.length - m.length, minutos: min,
    goles: suma(filas, 'goles'), asistencias: suma(filas, 'asistencias'), faltas: suma(filas, 'faltas'),
    golesPor40: tasa('goles'), asistenciasPor40: tasa('asistencias'), faltasPor40: tasa('faltas'), suficiente: min >= MIN_MUESTRA,
    ...recuentosFs(filas, m, min),
  }
}

// Resumen de un portero: el porcentaje de paradas solo se da con tiros suficientes, y los partidos sin esos datos no cuentan.
export function resumenPortero(filas) {
  const d = filas.filter((f) => f.tiros_a_puerta_recibidos !== null && f.tiros_a_puerta_recibidos !== undefined && f.paradas !== null && f.paradas !== undefined)
  const tiros = suma(d, 'tiros_a_puerta_recibidos'), paradas = suma(d, 'paradas'), encajados = suma(d, 'goles_encajados')
  return {
    partidos: filas.length, conDatos: d.length, tiros, paradas, encajados,
    pctParadas: tiros >= MIN_TIROS ? Math.round((paradas / tiros) * 1000) / 10 : null, suficiente: tiros >= MIN_TIROS,
    minutosPorteroJugador: suma(filas, 'minutos_portero_jugador'),
  }
}

export const fmt = (v, sufijo = '') => (v === null || v === undefined ? '—' : v + sufijo)

// Recuentos propios del fútbol sala. Cada uno cuenta SOLO los partidos donde se registró (null = no registrado), y su tasa por 40 min
// usa solo los minutos de esos mismos partidos: así un dato que falta en algunos partidos no deprime ni infla la tasa.
function recuentosFs(filas, _m, _min) {
  const out = {}
  for (const k of ['tiros', 'tiros_a_puerta', 'perdidas', 'recuperaciones']) {
    const reg = filas.filter((f) => f[k] !== null && f[k] !== undefined)
    const conMin = reg.filter((f) => f.minutos !== null && f.minutos !== undefined), minutos = suma(conMin, 'minutos')
    out[k] = { partidos: reg.length, total: reg.length ? suma(reg, k) : null, minutos, por40: minutos >= MIN_MUESTRA ? Math.round((suma(conMin, k) / minutos) * 40 * 100) / 100 : null }
  }
  // acierto a puerta: solo con partidos que registran ambos recuentos y suficientes tiros
  const ambos = filas.filter((f) => f.tiros !== null && f.tiros !== undefined && f.tiros_a_puerta !== null && f.tiros_a_puerta !== undefined)
  const tt = suma(ambos, 'tiros'), tp = suma(ambos, 'tiros_a_puerta')
  out.pctPuerta = tt >= MIN_TIROS ? Math.round((tp / tt) * 1000) / 10 : null
  out.tirosParaPct = tt
  return { fs: out }
}
