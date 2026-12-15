import test from 'node:test'
import assert from 'node:assert/strict'
import { celdasDelMes, elementosDelDia, diasConSolape, generarIcs } from '../src/calendario.js'

test('celdas del mes: lunes primero, semanas completas y días de fuera marcados', () => {
  const dic = celdasDelMes(2026, 11)                         // diciembre 2026 empieza en martes y acaba en jueves
  assert.deepEqual([dic.length, dic[0].iso, dic[0].dentro, dic[1].iso, dic[1].dentro], [35, '2026-11-30', false, '2026-12-01', true])
  assert.equal(dic.at(-1).iso, '2027-01-03')
  const may = celdasDelMes(2026, 4)                          // mayo 2026 empieza en viernes
  assert.deepEqual([may[0].iso, may.length], ['2026-04-27', 35])
  const feb = celdasDelMes(2028, 1)                          // febrero bisiesto, empieza en martes
  assert.ok(feb.some((c) => c.iso === '2028-02-29' && c.dentro))
  const dom = celdasDelMes(2026, 1)                          // febrero 2026: empieza en domingo
  assert.deepEqual([dom[0].iso, dom[6].iso, dom[6].dentro, dom.length], ['2026-01-26', '2026-02-01', true, 35])
})

test('elementos del día: los de varios días aparecen en cada día y los de fecha única solo en la suya', () => {
  const els = [{ id: 1, dia: '2026-12-28', fin: '2026-12-30' }, { id: 2, dia: '2026-12-29', fin: null }, { id: 3, dia: '2026-12-29', fin: '2026-12-29' }]
  assert.deepEqual(elementosDelDia(els, '2026-12-27'), [])
  assert.deepEqual(elementosDelDia(els, '2026-12-29').map((e) => e.id), [1, 2, 3])
  assert.deepEqual(elementosDelDia(els, '2026-12-30').map((e) => e.id), [1])
  assert.deepEqual(elementosDelDia(els, '2026-12-31'), [])
})

test('solapes: dos eventos con hora que se pisan marcan el día; si solo se tocan, no; sin fin se suponen 90 minutos', () => {
  const ev = (id, inicio, fin_ts) => ({ id, origen: 'evento', titulo: 'E' + id, dia: inicio.slice(0, 10), inicio, fin_ts: fin_ts || null })
  const s = diasConSolape([ev(1, '2026-12-21 18:00:00'), ev(2, '2026-12-21 19:00:00'), ev(3, '2026-12-22 10:00:00', '2026-12-22 11:00:00'), ev(4, '2026-12-22 11:00:00')])
  assert.deepEqual([...s.keys()], ['2026-12-21'])
  assert.deepEqual(s.get('2026-12-21'), [['E1', 'E2']])
  assert.equal(diasConSolape([{ origen: 'concentración', dia: '2026-12-21', fin: '2026-12-23' }, ev(1, '2026-12-21 18:00:00')]).size, 0)
})

test('ics: cabecera, un evento con hora y otro de día completo, escapes y líneas de 75 bytes como máximo', () => {
  const ahora = new Date('2026-12-15T10:00:00Z')
  const ics = generarIcs([
    { origen: 'evento', id: 'a', titulo: 'Sesión, táctica; ¡larga!' + ' ñandú'.repeat(20), dia: '2026-12-21', inicio: '2026-12-21 18:00:00', fin_ts: null, lugar: 'Pabellón\ndemo' },
    { origen: 'concentración', id: 'b', titulo: 'Concentración', dia: '2026-12-28', fin: '2026-12-30' },
  ], 'U-18', ahora)
  const lineas = ics.split('\r\n')
  assert.equal(lineas[0], 'BEGIN:VCALENDAR')
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'))
  assert.ok(ics.includes('PRODID:-//RedSala//Calendario de la seleccion//ES'))
  assert.ok(ics.includes('DTSTART:20261221T180000') && ics.includes('DTEND:20261221T193000'))
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20261228') && ics.includes('DTEND;VALUE=DATE:20261231'))
  assert.ok(ics.includes('UID:evento-a@redsala') && ics.includes('DTSTAMP:20261215T100000Z'))
  assert.ok(ics.includes('LOCATION:Pabellón\\ndemo'))
  assert.ok(ics.includes('Sesión\\, táctica\; ¡larga!'.slice(0, 12)))
  for (const l of lineas) assert.ok(Buffer.byteLength(l, 'utf8') <= 75, l)
  assert.equal(ics.replace(/\r\n /g, '').includes('Sesión\\, táctica\\; ¡larga!'), true)
  assert.equal(generarIcs([], 'U-18', ahora).includes('BEGIN:VEVENT'), false)
})

test('ics: punto y coma, coma y barra se escapan en el título y el lugar', () => {
  const ics = generarIcs([{ origen: 'evento', id: 1, dia: '2026-12-20', inicio: '2026-12-20 10:00', titulo: 'Rueda; prensa, sala', lugar: 'A\\B' }], 'Sel', new Date(Date.UTC(2026, 11, 15)))
  assert.match(ics, /SUMMARY:Rueda\\; prensa\\, sala/)
  assert.match(ics, /LOCATION:A\\\\B/)
})

test('acuerdos con fecha pasan al calendario como días completos y los sin fecha se omiten', async () => {
  const { acuerdosComoElementos } = await import('../src/calendario.js')
  assert.deepEqual(acuerdosComoElementos([{ id: 7, titulo: 'Pedir balones', vence: '2026-12-18' }, { id: 8, titulo: 'Sin fecha', vence: null }]),
    [{ origen: 'acuerdo', id: 7, titulo: 'Tarea: Pedir balones', dia: '2026-12-18', fin: null }])
})
