// (copiado de FíoGal) De una transcripción a PROPUESTAS de anotación, con reglas fijas y en el propio equipo (sin IA ni servicios externos).
// Nada de esto escribe: cada propuesta se revisa y confirma en pantalla. Si el jugador no es único, se pregunta (jugador = null).
const limpio = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const NUMEROS = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciseis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte']
const DIAS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado']
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const iso = (d) => d.toLocaleDateString('sv')

export const frases = (texto) => String(texto).split(/(?<=[.!?;])\s+|\n+/).map((f) => f.trim()).filter((f) => f.length > 2)

// Jugadores a los que puede referirse la frase: por dorsal («el 7», «dorsal siete») o por nombre; el nombre completo gana al nombre suelto.
export function quienes(frase, jugadores) {
  const t = limpio(frase)
  const m = t.match(new RegExp(`(?:\\bdorsal|\\bnumero|\\bel|\\bo)\\s+(\\d{1,2}|${NUMEROS.join('|')})\\b(?!\\s+(?:de\\s+(?:${MESES.join('|')})|minutos|jugadores)|[:/h.]\\d)`))
  const dorsal = m && (NUMEROS.includes(m[1]) ? NUMEROS.indexOf(m[1]) : Number(m[1]))
  const tiene = (x) => x && new RegExp(`(^|[^a-z0-9])${limpio(x).replace(/[^a-z0-9 ]/g, '')}($|[^a-z0-9])`).test(t)
  for (const filtro of [(j) => tiene(`${j.nombre} ${j.apellidos}`), (j) => m && j.dorsal === dorsal, (j) => tiene(j.apellidos), (j) => tiene(j.nombre)]) {
    const hay = jugadores.filter(filtro)
    if (hay.length) return hay
  }
  return []
}

export function cuando(frase, hoy = new Date()) {
  const t = limpio(frase), d = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())
  const mover = (n) => { d.setDate(d.getDate() + n); return d }
  let fecha = null, m
  if (/\bpasado manana\b/.test(t)) fecha = mover(2)
  else if (/(?<!por la |de la )\bmanana\b|\bmana\b/.test(t)) fecha = mover(1)
  else if (/\bayer\b|\bonte\b/.test(t)) fecha = mover(-1)
  else if (/\bhoy\b|\bhoxe\b/.test(t)) fecha = d
  else if ((m = t.match(new RegExp(`\\b(?:en|dentro de) (\\d{1,2}|${NUMEROS.join('|')}) (dias?|semanas?)\\b`)))) fecha = mover((NUMEROS.includes(m[1]) ? NUMEROS.indexOf(m[1]) : Number(m[1])) * (m[2][0] === 's' ? 7 : 1))
  else if (/\bsemana (?:que viene|proxima)\b|\bproxima semana\b/.test(t)) fecha = mover(7)
  else if ((m = t.match(new RegExp(`\\b(\\d{1,2}) de (${MESES.join('|')})`))) || (m = t.match(/\b(\d{1,2})\/(\d{1,2})\b/))) {
    fecha = new Date(d.getFullYear(), MESES.includes(m[2]) ? MESES.indexOf(m[2]) : Number(m[2]) - 1, Number(m[1]))
    if (fecha < mover(-31)) fecha.setFullYear(fecha.getFullYear() + 1)
  } else if ((m = t.match(new RegExp(`\\b(${DIAS.join('|')})\\b`)))) fecha = mover((DIAS.indexOf(m[1]) - d.getDay() + 7) % 7 || 7)
  const h = t.match(/\ba las? (\d{1,2})(?:[:.h](\d{2}))?( y media)?( de la (?:tarde|noche))?/)
  let hora = null
  if (h && Number(h[1]) < 24) hora = `${String(Number(h[1]) + (h[4] && Number(h[1]) < 12 ? 12 : 0)).padStart(2, '0')}:${h[2] || (h[3] ? '30' : '00')}`
  return { fecha: fecha ? iso(fecha) : null, hora }
}

const ETIQUETA = [['decision', /decid|decision|lee |lectura|elige|eleccion/], ['actitud', /actitud|ganas|concentrad|animo al|lider|habla|protesta|esfuerzo/],
  ['tactica', /tactic|presion|defens|marca|cobertura|repliegue|posicion|rotacion|apoyo|linea de pase|transicion/], ['tecnica', /tecnic|control|pase|tiro|finaliza|regate|conduc|golpeo|zurd|diestr/],
  ['equipo', /equipo|companer|combina|ayuda/]]
const EVENTOS = [['partido', /partido|amistoso/], ['entrenamiento', /entrenamiento|adestramento/], ['concentracion', /concentracion/], ['campeonato', /campeonato|torneo/], ['viaje', /viaje/], ['reunion', /reunion|xuntanza/]]

export function proponer(texto, jugadores, { sensible = () => false, hoy = new Date() } = {}) {
  return frases(texto).map((frase, i) => {
    const t = limpio(frase), { fecha, hora } = cuando(frase, hoy), candidatos = quienes(frase, jugadores)
    const evento = EVENTOS.find(([, re]) => re.test(t))?.[0]
    const p = { i, frase, texto: frase.replace(/[.;]+$/, '').slice(0, 300), candidatos, jugador: candidatos.length === 1 ? candidatos[0].id : null, fecha, hora, evento,
      etiqueta: ETIQUETA.find(([, re]) => re.test(t))?.[0] || 'otro', salud: sensible(frase) }
    if (/\b(tengo que|hay que|recordar|recuerda|acordarme|pendiente de|teno que|hai que)\b/.test(t)) p.tipo = 'tarea'
    else if (/convoc|\bcitar\b|\bconfirm|no puede (ir|venir)|non pode (ir|vir)/.test(t)) {
      p.tipo = 'convocatoria'
      p.estado = /no puede|non pode|no confirm/.test(t) ? 'no_disponible' : /confirm/.test(t) ? 'confirmado' : 'convocado'
    } else if (/no (ha )?(vino|venido|viene|asisti)|falto|ha faltado|non veu|faltou|\bavis(o|ou)\b|\b(vino|asistio) (al|a la) (entrenamiento|sesion)/.test(t)) {
      p.tipo = 'asistencia'
      p.estado = /avis/.test(t) ? 'avisado' : /no (ha )?(vino|venido|viene|asisti)|falt|non veu/.test(t) ? 'ausente' : 'presente'
    } else if (evento && fecha && !candidatos.length) p.tipo = 'calendario'
    else p.tipo = 'observacion'
    return p
  })
}
