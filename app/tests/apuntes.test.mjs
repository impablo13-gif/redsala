import test from 'node:test'
import assert from 'node:assert/strict'
import { tareaDeTexto } from '../src/apuntes.js'

const HOY = new Date(2026, 11, 15)          // martes 15 de diciembre de 2026

test('tarea con fecha: mañana, día de la semana y día de mes', () => {
  assert.deepEqual(tareaDeTexto('Revisar vídeo del rival mañana', HOY), { titulo: 'Revisar vídeo del rival mañana', vence: '2026-12-16' })
  assert.equal(tareaDeTexto('Pedir balones el viernes', HOY).vence, '2026-12-18')
  assert.equal(tareaDeTexto('Llamar al club el 20 de diciembre', HOY).vence, '2026-12-20')
})

test('tarea sin fecha, con espacios de más o vacía', () => {
  assert.deepEqual(tareaDeTexto('  Ordenar   el material ', HOY), { titulo: 'Ordenar el material', vence: null })
  assert.equal(tareaDeTexto('   ', HOY), null)
  assert.equal(tareaDeTexto('', HOY), null)
})

test('un texto largo se recorta a 120 caracteres y con dos fechas manda la primera que reconoce el extractor', () => {
  assert.equal(tareaDeTexto('a'.repeat(300), HOY).titulo.length, 120)
  const t = tareaDeTexto('Hablar mañana o el viernes', HOY)
  assert.ok(['2026-12-16', '2026-12-18'].includes(t.vence))
})

test('fechas relativas: en N días, dentro de N semanas, semana que viene, con cifra o en letra', () => {
  assert.equal(tareaDeTexto('Enviar la lista en 3 días', HOY).vence, '2026-12-18')
  assert.equal(tareaDeTexto('Enviar la lista en tres dias', HOY).vence, '2026-12-18')
  assert.equal(tareaDeTexto('Cerrar el viaje dentro de 2 semanas', HOY).vence, '2026-12-29')
  assert.equal(tareaDeTexto('Revisar el plan la semana que viene', HOY).vence, '2026-12-22')
  assert.equal(tareaDeTexto('Revisar el plan la próxima semana', HOY).vence, '2026-12-22')
})

test('el título empieza en mayúscula', () => {
  assert.equal(tareaDeTexto('llamar al médico', HOY).titulo, 'Llamar al médico')
})
