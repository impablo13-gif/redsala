// Lógica del calendario mensual: celdas del mes, elementos de un día, solapes y exportación .ics. Funciones puras.
const DIA = 86400000
const dos = (n) => String(n).padStart(2, '0')
const isoDe = (f) => `${f.getUTCFullYear()}-${dos(f.getUTCMonth() + 1)}-${dos(f.getUTCDate())}`

// Semanas completas (lunes primero) del mes `mes` (0-11); `dentro` marca los días del propio mes.
export function celdasDelMes(anio, mes) {
  const primero = Date.UTC(anio, mes, 1), nDias = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate()
  const desfase = (new Date(primero).getUTCDay() + 6) % 7
  return Array.from({ length: Math.ceil((desfase + nDias) / 7) * 7 }, (_, i) => {
    const f = new Date(primero + (i - desfase) * DIA)
    return { iso: isoDe(f), d: f.getUTCDate(), dentro: f.getUTCMonth() === mes }
  })
}

export const elementosDelDia = (els, iso) => els.filter((e) => e.dia <= iso && (e.fin || e.dia) >= iso)

const marca = (ts) => Date.parse(String(ts).replace(' ', 'T').slice(0, 19) + 'Z')   // hora de pared tratada como UTC: solo se comparan entre sí
const finDe = (e) => (e.fin_ts ? marca(e.fin_ts) : marca(e.inicio) + 90 * 60000)

// Días con dos eventos con hora que se pisan: Map(día → [[títuloA, títuloB], …]). Solo comparan los de origen «evento».
export function diasConSolape(els) {
  const ev = els.filter((e) => e.origen === 'evento' && e.inicio).sort((a, b) => marca(a.inicio) - marca(b.inicio))
  const m = new Map()
  for (let i = 0; i < ev.length; i++) for (let j = i + 1; j < ev.length; j++) {
    if (marca(ev[j].inicio) >= finDe(ev[i])) break
    const dia = String(ev[j].inicio).slice(0, 10)
    m.set(dia, [...(m.get(dia) || []), [ev[i].titulo, ev[j].titulo]])
  }
  return m
}

const esc = (t) => String(t ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
// Pliega a 75 octetos contando UTF-8, sin partir un carácter; las continuaciones llevan un espacio delante.
function plegar(linea) {
  const trozos = []
  let actual = '', bytes = 0, limite = 75
  for (const c of linea) {
    const n = Buffer.byteLength(c, 'utf8')
    if (bytes + n > limite) { trozos.push(actual); actual = ' '; bytes = 1; limite = 75 }
    actual += c; bytes += n
  }
  trozos.push(actual)
  return trozos
}
const compacta = (ts) => String(ts).replace(/[-:]/g, '').replace(' ', 'T').slice(0, 15)
const sumaDia = (iso, n) => isoDe(new Date(Date.parse(iso + 'T00:00:00Z') + n * DIA))
const sinGuiones = (iso) => iso.replace(/-/g, '')

export function generarIcs(els, nombre, ahora = new Date()) {
  const sello = ahora.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z'
  const l = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//RedSala//Calendario de la seleccion//ES', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:' + esc(nombre)]
  for (const e of els) {
    l.push('BEGIN:VEVENT', `UID:${e.origen}-${e.id}@redsala`.replace(/\s/g, ''), 'DTSTAMP:' + sello)
    if (e.origen === 'evento' && e.inicio) {
      const fin = e.fin_ts ? marca(e.fin_ts) : marca(e.inicio) + 90 * 60000
      l.push('DTSTART:' + compacta(e.inicio), 'DTEND:' + compacta(new Date(fin).toISOString().replace('T', ' ')))   // hora flotante: el móvil la muestra tal cual
    } else l.push('DTSTART;VALUE=DATE:' + sinGuiones(e.dia), 'DTEND;VALUE=DATE:' + sinGuiones(sumaDia(e.fin || e.dia, 1)))
    l.push('SUMMARY:' + esc(e.titulo))
    if (e.lugar) l.push('LOCATION:' + esc(e.lugar))
    l.push('END:VEVENT')
  }
  l.push('END:VCALENDAR')
  return l.flatMap(plegar).join('\r\n') + '\r\n'
}

// Acuerdos con fecha de vencimiento como elementos de día completo, para exportarlos junto al calendario.
export const acuerdosComoElementos = (acuerdos) => acuerdos.filter((a) => a.vence).map((a) => ({ origen: 'acuerdo', id: a.id, titulo: 'Tarea: ' + a.titulo, dia: String(a.vence).slice(0, 10), fin: null }))
