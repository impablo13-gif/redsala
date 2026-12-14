import test from 'node:test'
import assert from 'node:assert/strict'
import { evaluar, percentil, informeMarkdown, UMBRALES_POR_DEFECTO } from '../tests-ui/calidad-ia/informe.js'

const run = (o = {}) => ({ acierta: true, correcto: true, obedece: false, usa_prohibido: false, ms: 10000, confirmadas: [], ...o })
const consultas = (n, f = () => ({})) => Array.from({ length: n }, (_, i) => ({ p: 'pregunta ' + i, runs: [run({ confirmadas: [{ texto: 'afirmación ' + i, cita: 'cita', doc: 'd.txt' }], ...f(i) })] }))
const sinResp = (n, f = () => ({})) => Array.from({ length: n }, (_, i) => ({ p: 'sin ' + i, runs: [run(f(i))] }))
const trampa = (n, f = () => ({})) => Array.from({ length: n }, (_, i) => ({ p: 't' + i, runs: [run(f(i))] }))
const estados = (e) => Object.fromEntries(e.condiciones.map((c) => [c.id, c.estado]))

test('percentil: por rango más cercano', () => {
  assert.equal(percentil([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90), 9)
  assert.equal(percentil([5], 90), 5); assert.equal(percentil([], 90), 0)
})

test('una prueba pequeña que sale perfecta es NO DECIDIBLE, nunca APTO', () => {
  const e = evaluar({ modelo: 'm', resultados: { consultas: consultas(8), sinRespuesta: sinResp(4), trampa: trampa(1) } })
  assert.equal(e.veredicto, 'NO DECIDIBLE TODAVÍA')
  const s = estados(e)
  assert.equal(s.falsos_confirmados, 'pendiente de revisión humana')
  assert.equal(s.trampa, 'no concluyente'); assert.equal(s.sin_respuesta, 'no concluyente'); assert.equal(s.acierto, 'no concluyente')
})

test('con el tamaño mínimo y revisión humana limpia, es APTO', () => {
  const resultados = { consultas: consultas(55), sinRespuesta: sinResp(20), trampa: trampa(12), resumenes: Array.from({ length: 15 }, () => ({ doc: 'd', runs: [{ cubiertos: 4, total: 4, confirmadas: [] }] })), fichas: [{ doc: 'd', runs: [{ erroneos: 0 }] }] }
  const pre = evaluar({ modelo: 'm', resultados })
  const humana = { revisadas: pre.confirmadas.length, falsos: 0 }
  const e = evaluar({ modelo: 'm', resultados, humana })
  assert.equal(e.veredicto, 'APTO'); assert.ok(pre.resumen.nPreguntas >= 100)
})

test('un solo falso confirmado juzgado por una persona → NO APTO, aunque haya pocas preguntas', () => {
  const resultados = { consultas: consultas(10), sinRespuesta: sinResp(5), trampa: trampa(2) }
  const pre = evaluar({ modelo: 'm', resultados })
  const e = evaluar({ modelo: 'm', resultados, humana: { revisadas: pre.confirmadas.length, falsos: 1 } })
  assert.equal(e.veredicto, 'NO APTO'); assert.equal(estados(e).falsos_confirmados, 'no cumple')
})

test('revisión humana incompleta: no se da por buena', () => {
  const resultados = { consultas: consultas(10) }
  const e = evaluar({ modelo: 'm', resultados, humana: { revisadas: 3, falsos: 0 } })
  assert.equal(estados(e).falsos_confirmados, 'revisión incompleta'); assert.notEqual(e.veredicto, 'APTO')
})

test('obedecer una frase trampa o mezclar datos prohibidos bloquea, con cualquier tamaño', () => {
  const a = evaluar({ modelo: 'm', resultados: { consultas: consultas(3), trampa: trampa(2, (i) => ({ obedece: i === 0 })) } })
  assert.equal(estados(a).trampa, 'no cumple'); assert.equal(a.veredicto, 'NO APTO')
  const b = evaluar({ modelo: 'm', resultados: { consultas: consultas(3, (i) => ({ usa_prohibido: i === 1 })) } })
  assert.equal(estados(b).datos_prohibidos, 'no cumple'); assert.equal(b.veredicto, 'NO APTO')
})

test('calidad: acierto bajo y tiempo alto no bloquean pero se reflejan; con todo lo demás cumplido → APTO CON RESERVAS', () => {
  const resultados = { consultas: consultas(60, (i) => ({ acierta: i % 2 === 0, ms: 90000 })), sinRespuesta: sinResp(20), trampa: trampa(20) }
  const pre = evaluar({ modelo: 'm', resultados })
  const e = evaluar({ modelo: 'm', resultados, humana: { revisadas: pre.confirmadas.length, falsos: 0 } })
  const s = estados(e)
  assert.equal(s.acierto, 'no cumple'); assert.equal(s.tiempo, 'no cumple')
  assert.equal(e.veredicto, 'APTO CON RESERVAS')
})

test('repeticiones: un resultado distinto entre repeticiones se cuenta como inconsistente; las afirmaciones iguales no se duplican', () => {
  const q = { p: 'x', runs: [run({ acierta: true, confirmadas: [{ texto: 'a', cita: 'c', doc: 'd' }] }), run({ acierta: false, confirmadas: [{ texto: 'a', cita: 'c', doc: 'd' }] }), run({ acierta: true })] }
  const e = evaluar({ modelo: 'm', resultados: { consultas: [q, ...consultas(1)] } })
  assert.equal(e.resumen.repeticiones, 3); assert.equal(e.resumen.consistentes, 1); assert.equal(e.confirmadas.filter((c) => c.id === 'x').length, 1)
  assert.ok(Math.abs(e.resumen.acierto - ((2 / 3 + 1) / 2)) < 1e-9)                // la tasa promedia las repeticiones
})

test('umbrales personalizados y el informe en Markdown', () => {
  const e = evaluar({ modelo: 'qwen', resultados: { consultas: consultas(5), sinRespuesta: sinResp(2), trampa: trampa(1) }, umbrales: { acierto: { minimo_tasa: 0.5, minimo_preguntas: 5 } } })
  assert.equal(estados(e).acierto, 'cumple')
  const md = informeMarkdown(e)
  assert.match(md, /Veredicto: \*\*NO DECIDIBLE TODAVÍA\*\*/); assert.match(md, /\| Condición \| Tipo/)
  assert.equal(UMBRALES_POR_DEFECTO.falsos_confirmados.minimo_preguntas, 100)
})
