import test from 'node:test'
import assert from 'node:assert/strict'
import { lineasHoy, pendientes, agruparPendientes } from '../src/hoy.js'

const HOY = '2026-12-15'
const vacioP = { proximos: [], concentracion: null, incidencias: [], revisiones: [] }
const vacioS = { borradores: 0, vencidas: 0, agenda: [], acuerdos: [] }

test('sin nada pendiente no hay líneas', () => {
  assert.deepEqual(lineasHoy(vacioP, vacioS, HOY), [])
  assert.deepEqual(lineasHoy(vacioP, null, HOY), [])
})

test('líneas: evento de hoy, concentración próxima y recuentos con su plural y su ruta', () => {
  const p = { ...vacioP,
    proximos: [{ id: 1, tipo: 'entrenamiento', titulo: 'Sesión', inicio: '2026-12-15 18:00:00' }, { id: 2, tipo: 'partido', titulo: 'Amistoso', inicio: '2026-12-20 12:00:00' }, { id: 3, tipo: 'reunion', titulo: 'Lejos', inicio: '2027-02-01 10:00:00' }],
    concentracion: { titulo: 'Concentración de enero', estado: 'planificada', inicio: '2026-12-30' },
    incidencias: [{}, {}] }
  const s = { ...vacioS, borradores: 1, vencidas: 3, agenda: [{ fecha: '2026-12-16' }], acuerdos: [{ vence: '2026-12-14' }, { vence: '2026-12-15' }, { vence: '2026-12-30' }, { vence: null }] }
  const l = Object.fromEntries(lineasHoy(p, s, HOY).map((x) => [x.clave, x]))
  assert.deepEqual([l.hoy1.texto, l.hoy1.ruta], ['Hoy 18:00 · Sesión', 'entreno'])
  assert.deepEqual([l.part.texto, l.part.ruta], ['Partido «Amistoso» en 5 días', 'part'])
  assert.equal(l.hoy3, undefined)
  assert.deepEqual([l.conc.texto, l.conc.ruta], ['Concentración «Concentración de enero» en 15 días', 'conc'])
  assert.equal(l.borradores.texto, '1 convocatoria en borrador')
  assert.equal(l.vencidas.texto, '3 revisiones vencidas')
  assert.equal(l.agenda.texto, '1 observación en la agenda de esta semana')
  assert.equal(l.acuerdos.texto, '2 acuerdos vencen hoy o ya vencieron')
  assert.equal(l.incidencias.texto, '2 incidencias abiertas')
})

test('una concentración en curso se muestra como tal y una a más de 30 días no sale', () => {
  const en = lineasHoy({ ...vacioP, concentracion: { titulo: 'X', estado: 'en_curso', inicio: '2026-12-14' } }, vacioS, HOY)
  assert.equal(en[0].texto, 'Concentración «X» en curso')
  assert.deepEqual(lineasHoy({ ...vacioP, concentracion: { titulo: 'X', estado: 'planificada', inicio: '2027-03-01' } }, vacioS, HOY), [])
})

test('agrupar: límites de fecha y orden dentro de cada grupo', () => {
  const it = (id, fecha) => ({ id, fecha })
  const g = agruparPendientes([it('c', '2026-12-22'), it('d', '2026-12-23'), it('s', null), it('v', '2026-12-14'), it('h', '2026-12-15'), it('b', '2026-12-16'), it('a', '2026-12-16')], HOY)
  assert.deepEqual(g.map(([k]) => k), ['vencidas', 'hoy', 'semana', 'despues', 'sinFecha'])
  assert.deepEqual(g.map(([, , xs]) => xs.map((x) => x.id)), [['v'], ['h'], ['b', 'a', 'c'], ['d'], ['s']])
  assert.deepEqual(agruparPendientes([], HOY), [])
})

test('pendientes reúne acuerdos, agenda y revisiones con su ruta y sin errores si falta un origen', () => {
  const p = { ...vacioP, revisiones: [{ jugador: 'Ana', fecha: '2026-12-10' }] }
  const s = { ...vacioS, acuerdos: [{ id: 7, titulo: 'Ver vídeo', vence: '2026-12-15', responsable: 'Lucía' }], agenda: [{ id: 9, jugador: 'Pablo', fecha: '2026-12-16', lugar: 'Pabellón' }] }
  const r = pendientes(p, s)
  assert.deepEqual(r.map((x) => [x.tipo, x.ruta]), [['Acuerdo', 'acuerdos'], ['Observación', 'agenda'], ['Revisión', 'agenda']])
  assert.equal(r[0].acuerdoId, 7)
  assert.deepEqual(pendientes(vacioP, null), [])
})

test('posponer: lo vencido o de hoy pasa a mañana; lo futuro se retrasa un día', async () => {
  const { posponer } = await import('../src/hoy.js')
  assert.equal(posponer('2026-12-10', '2026-12-15'), '2026-12-16')
  assert.equal(posponer('2026-12-15', '2026-12-15'), '2026-12-16')
  assert.equal(posponer('2026-12-20', '2026-12-15'), '2026-12-21')
  assert.equal(posponer(null, '2026-12-15'), '2026-12-16')
  assert.equal(posponer('2026-12-31', '2026-12-15'), '2027-01-01')
})
