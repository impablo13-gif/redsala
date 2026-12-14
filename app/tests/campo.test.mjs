// campo.js: alta por lista y lectura de Toma de Datos.
import test from 'node:test'
import assert from 'node:assert/strict'
import { analizarJugadores, partidosNPA, recuentosNPA, reloj } from '../src/campo.js'

test('alta por lista: fechas, dorsales y duplicados', () => {
  const r = analizarJugadores([['Nombre', 'Apellidos', 'Fecha de nacimiento', 'Dorsal'], ['Ana', 'Uno', '03/02/2010', '7'], ['Bea', 'Dos', '2010-13-01', ''], ['Cris', 'Tres', '2010-01-05', '7'], ['ana', 'uno', '2010-02-03', '']])
  assert.equal(r[0].nacimiento, '2010-02-03'); assert.equal(r[0].error, '')
  assert.match(r[1].error, /Fecha/); assert.match(r[2].error, /repetido/); assert.equal(r[3].duplicado, true)
  assert.throws(() => analizarJugadores([['nombre']]), /Faltan columnas/)
})

test('Toma de Datos: cuenta goles, asistencias y disciplina por dorsal; lo que no tiene dorsal se avisa', () => {
  const texto = JSON.stringify({ formato: 'npa-stats-partido', partido: { date: '2026-12-01', players: [{ id: 'a', number: 7 }, { id: 'b', number: 9 }],
    goalEvents: [{ type: 'for', authorId: 'a', assistId: 'b' }, { type: 'against', authorId: 'b' }, { type: 'for', authorName: 'X' }],
    disciplineEvents: [{ type: 'fouls', playerId: 'a' }, { type: 'foulsReceived', playerId: 'a' }, { type: 'yellow', playerNumber: 9 }] } })
  const { jugadores, sinDorsal } = recuentosNPA(partidosNPA(texto)[0])
  assert.deepEqual(jugadores.map((j) => [j.dorsal, j.goles, j.asistencias, j.faltas, j.amarillas]), [[7, 1, 0, 1, 0], [9, 0, 1, 0, 1]])
  assert.deepEqual(sinDorsal, ['X'])
  assert.throws(() => partidosNPA('{}'), /No encuentro/)
  assert.equal(reloj(65), '01:05')
})
