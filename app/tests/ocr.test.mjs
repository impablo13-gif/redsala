import test from 'node:test'
import assert from 'node:assert/strict'
import { confianzaMedia, nivelConfianza, limpiarOcr, BAJA_CONFIANZA } from '../src/ocr.js'

test('confianza media: ignora valores no numéricos y redondea', () => {
  assert.equal(confianzaMedia([90, 80, 70]), 80)
  assert.equal(confianzaMedia([91, NaN, undefined, 90]), 91)
  assert.equal(confianzaMedia([]), 0)
})
test('nivel de confianza: baja por debajo del umbral, media y alta', () => {
  assert.equal(BAJA_CONFIANZA, 70)
  assert.deepEqual([60, 70, 84, 85, 99].map(nivelConfianza), ['baja', 'media', 'media', 'alta', 'alta'])
})
test('limpieza: quita espacios sobrantes y líneas en blanco repetidas', () => {
  assert.equal(limpiarOcr('Hola   mundo  \n\n\n\nOtra   línea \n'), 'Hola mundo\n\nOtra línea')
  assert.equal(limpiarOcr(null), '')
})
