import test from 'node:test'
import assert from 'node:assert/strict'
import { leerCSVPartidos, partirCSV, analizarCSV } from '../src/csv.js'

test('CSV con punto y coma, BOM y varios partidos: agrupa por fecha y rival', () => {
  const t = '\uFEFFFecha;Rival;Dorsal;Minutos;Goles;Asistencias\n2026-10-03;Rival A;7;30;2;1\n2026-10-03;Rival A;9;25;0;0\n2026-10-10;Rival B;7;40;1;0\n'
  const r = leerCSVPartidos(t)
  assert.equal(r.partidos.length, 2); assert.equal(r.errores.length, 0)
  const a = r.partidos.find((p) => p.rival === 'Rival A')
  assert.equal(a.jug.length, 2); assert.equal(a.jug[0].dorsal, 7); assert.equal(a.jug[0].goles, 2)
  assert.equal(a.jug[0].tiros, null); assert.equal(a.jug[0].perdidas, null)       // lo que no viene queda vacío, no cero
})
test('CSV con comas y comillas; porteros con tiros y paradas', () => {
  const r = leerCSVPartidos('fecha,rival,dorsal,tiros_recibidos,paradas,encajados\n2026-11-01,"Club, de prueba",1,10,8,2\n')
  assert.equal(r.partidos[0].rival, 'Club, de prueba'); assert.deepEqual([r.partidos[0].jug[0].tiros_recibidos, r.partidos[0].jug[0].paradas, r.partidos[0].jug[0].encajados], [10, 8, 2])
})
test('filas inválidas se ignoran con aviso; nunca se corrigen por su cuenta', () => {
  const r = leerCSVPartidos('fecha;rival;dorsal;minutos;paradas;tiros_recibidos\n2026-10-03;A;7;70;;\n2026-10-03;A;8;20;;\nfecha-mala;A;9;20;;\n2026-10-03;A;10;20;5;3\n')
  assert.equal(r.partidos[0].jug.length, 1); assert.equal(r.errores.length, 3)
  assert.match(r.errores.join(' '), /minutos mayor que 60/); assert.match(r.errores.join(' '), /fecha no válida/); assert.match(r.errores.join(' '), /paradas no pueden superar/)
})
test('faltan columnas obligatorias o datos: error claro', () => {
  assert.throws(() => leerCSVPartidos('fecha;rival\n2026-10-03;A\n'), /Falta la columna «dorsal»/)
  assert.throws(() => leerCSVPartidos('fecha;rival;dorsal\n'), /al menos una fila/)
  assert.equal(partirCSV('a;b\n1;2').length, 2)
})

test('columnas de fútbol sala: tiros, tiros a puerta, pérdidas y recuperaciones; coherencia entre tiros y tiros a puerta', () => {
  const r = leerCSVPartidos('fecha;rival;dorsal;tiros;tiros_puerta;perdidas;recuperaciones\n2026-10-03;A;7;6;4;5;3\n2026-10-03;A;8;2;3;;\n')
  assert.deepEqual([r.partidos[0].jug[0].tiros, r.partidos[0].jug[0].tiros_a_puerta, r.partidos[0].jug[0].perdidas, r.partidos[0].jug[0].recuperaciones], [6, 4, 5, 3])
  assert.equal(r.partidos[0].jug.length, 1); assert.match(r.errores[0], /tiros a puerta no pueden superar los tiros/)
})

test('formato de otro club: se detectan las columnas que faltan y se puede emparejar a mano', () => {
  const t = 'Date;Opponent;Shirt;Min;G\n2026-10-03;Rival A;7;40;2\n'
  const an = analizarCSV(t)
  assert.deepEqual(an.faltan.sort(), ['dorsal', 'rival'])        // «Date» sí se reconoce como fecha
  assert.throws(() => leerCSVPartidos(t), /Falta la columna/)
  const r = leerCSVPartidos(t, { fecha: 0, rival: 1, dorsal: 2, minutos: 3, goles: 4 })
  assert.equal(r.partidos[0].rival, 'Rival A'); assert.deepEqual([r.partidos[0].jug[0].dorsal, r.partidos[0].jug[0].minutos, r.partidos[0].jug[0].goles], [7, 40, 2])
  assert.equal(r.partidos[0].jug[0].asistencias, 0)                              // columna sin emparejar: 0 en los campos que son contadores del jugador
  assert.equal(analizarCSV('fecha;rival;dorsal\n').faltan.length, 0)
})
