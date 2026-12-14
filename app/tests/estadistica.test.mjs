import test from 'node:test'
import assert from 'node:assert/strict'
import { resumenCampo, resumenPortero, MIN_MUESTRA, MIN_TIROS } from '../src/estadistica.js'

test('campo: sin muestra suficiente no hay tasa (null, no cero)', () => {
  const r = resumenCampo([{ minutos: 40, goles: 2, asistencias: 1, faltas: 0 }, { minutos: 40, goles: 1, asistencias: 0, faltas: 1 }])
  assert.equal(r.minutos, 80); assert.equal(r.goles, 3); assert.equal(r.suficiente, false)
  assert.equal(r.golesPor40, null); assert.equal(r.asistenciasPor40, null)
})
test('campo: con muestra suficiente la tasa es por 40 minutos', () => {
  const filas = [1, 2, 3].map(() => ({ minutos: 40, goles: 2, asistencias: 1, faltas: 1 }))
  const r = resumenCampo(filas)
  assert.equal(r.minutos, MIN_MUESTRA); assert.equal(r.golesPor40, 2); assert.equal(r.asistenciasPor40, 1)
})
test('campo: los partidos sin minutos cuentan en totales pero no en las tasas', () => {
  const r = resumenCampo([{ minutos: 60, goles: 3, asistencias: 0, faltas: 0 }, { minutos: 60, goles: 0, asistencias: 0, faltas: 0 }, { minutos: null, goles: 4, asistencias: 0, faltas: 0 }])
  assert.equal(r.partidos, 3); assert.equal(r.sinMinutos, 1); assert.equal(r.goles, 7); assert.equal(r.minutos, 120)
  assert.equal(r.golesPor40, 1)                       // 3 goles en 120 min: el partido sin minutos no distorsiona la tasa
})
test('campo: sin partidos todo es no calculable', () => {
  const r = resumenCampo([]); assert.equal(r.partidos, 0); assert.equal(r.golesPor40, null); assert.equal(r.suficiente, false)
})
test('portero: el porcentaje exige tiros suficientes y ignora partidos sin datos', () => {
  const poco = resumenPortero([{ tiros_a_puerta_recibidos: 5, paradas: 4, goles_encajados: 1 }])
  assert.equal(poco.pctParadas, null); assert.equal(poco.suficiente, false)
  const r = resumenPortero([{ tiros_a_puerta_recibidos: 8, paradas: 6, goles_encajados: 2 }, { tiros_a_puerta_recibidos: 12, paradas: 9, goles_encajados: 3 }, { tiros_a_puerta_recibidos: null, paradas: null, goles_encajados: null }])
  assert.equal(r.tiros, 20); assert.equal(r.paradas, 15); assert.equal(r.pctParadas, 75); assert.equal(r.partidos, 3); assert.equal(r.conDatos, 2)
  assert.ok(MIN_TIROS <= 20)
})

test('fútbol sala: los recuentos cuentan solo donde se registraron; sus tasas usan solo esos minutos', () => {
  const filas = [
    { minutos: 40, tiros: 8, tiros_a_puerta: 5, perdidas: 6, recuperaciones: 4 },
    { minutos: 40, tiros: 4, tiros_a_puerta: 3, perdidas: 2, recuperaciones: 2 },
    { minutos: 40, tiros: 0, tiros_a_puerta: 0, perdidas: 4, recuperaciones: 3 },
    { minutos: 40, tiros: null, tiros_a_puerta: null, perdidas: null, recuperaciones: null },          // partido sin recuentos
  ]
  const r = resumenCampo(filas).fs
  assert.equal(r.tiros.partidos, 3); assert.equal(r.tiros.total, 12); assert.equal(r.tiros.minutos, 120)
  assert.equal(r.tiros.por40, 4)                                       // 12 tiros en 120 min (el partido sin dato no cuenta ni en tiros ni en minutos)
  assert.equal(r.perdidas.por40, 4); assert.equal(r.recuperaciones.por40, 3)
  assert.equal(r.pctPuerta, 66.7)                                      // 8 de 12 (≥ 10 tiros)
})
test('fútbol sala: sin registro todo es nulo (no cero); un 0 registrado sí es 0; el % exige tiros suficientes', () => {
  const nada = resumenCampo([{ minutos: 40, tiros: null }]).fs
  assert.equal(nada.tiros.total, null); assert.equal(nada.tiros.por40, null); assert.equal(nada.pctPuerta, null)
  const cero = resumenCampo([{ minutos: 40, perdidas: 0 }]).fs
  assert.equal(cero.perdidas.total, 0); assert.equal(cero.perdidas.por40, null)                      // 0 registrado, pero 40 min < muestra mínima
  const poco = resumenCampo([{ minutos: 40, tiros: 4, tiros_a_puerta: 2 }]).fs
  assert.equal(poco.pctPuerta, null); assert.equal(poco.tirosParaPct, 4)
})
