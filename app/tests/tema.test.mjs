import test from 'node:test'
import assert from 'node:assert/strict'
import { contrasteBlanco, oscurecer, esHex, aplicarTema, DEFECTO } from '../src/tema.js'

test('contraste con blanco: negro 21, blanco 1, amarillo claro insuficiente, rojo de marca suficiente', () => {
  assert.equal(contrasteBlanco('#000000'), 21)
  assert.equal(contrasteBlanco('#FFFFFF'), 1)
  assert.ok(contrasteBlanco('#FFE066') < 4.5)
  assert.ok(contrasteBlanco('#C8102E') >= 4.5)
  assert.equal(contrasteBlanco('rojo'), 0)
})
test('oscurecer y validación de hex', () => {
  assert.equal(oscurecer('#C8102E'), '#A50D26')            // coincide con el segundo color del degradado original
  assert.equal(oscurecer('#000000'), '#000000')
  assert.equal(esHex('#1f4e79'), true); assert.equal(esHex('1f4e79'), false); assert.equal(esHex(null), false)
})
test('aplicarTema fija variables y título, y usa los valores por defecto si falta la configuración', () => {
  const props = {}
  const doc = { title: '', documentElement: { style: { setProperty: (k, v) => { props[k] = v } } } }
  aplicarTema({ nombre: 'Mi organización', color_principal: '#1F4E79', color_acento: '#00A3A3' }, doc)
  assert.deepEqual([doc.title, props['--marca-rojo'], props['--acento']], ['Mi organización', '#1F4E79', '#00A3A3'])
  aplicarTema(null, doc)
  assert.deepEqual([doc.title, props['--marca-rojo']], [DEFECTO.nombre, DEFECTO.color_principal])
})
