// Proxy de Gemini: traducción de formato, validación, origen y que la clave solo viaja en la cabecera hacia Google. Con respuesta simulada: no usa la API real.
import test from 'node:test'
import assert from 'node:assert/strict'
import { aGemini, deGemini, crearProxy } from '../scripts/proxy-gemini.mjs'

test('aGemini separa la instrucción de sistema y pide JSON determinista', () => {
  const c = aGemini({ mensajes: [{ role: 'system', content: 'Sé breve' }, { role: 'user', content: 'hola' }] })
  assert.deepEqual(c.systemInstruction, { parts: [{ text: 'Sé breve' }] })
  assert.deepEqual(c.contents, [{ role: 'user', parts: [{ text: 'hola' }] }])
  assert.deepEqual([c.generationConfig.temperature, c.generationConfig.responseMimeType], [0, 'application/json'])
})

test('deGemini une las partes y devuelve vacío si no hay candidato', () => {
  assert.equal(deGemini({ candidates: [{ content: { parts: [{ text: '{"a":' }, { text: '1}' }] } }] }), '{"a":1}')
  assert.equal(deGemini({ promptFeedback: { blockReason: 'SAFETY' } }), '')
})

async function llamar(cuerpo, cab = {}) {
  const llamadas = []
  const srv = crearProxy({ clave: 'CLAVE-DE-PRUEBA', origen: 'http://localhost:5173', fetchFn: async (url, o) => { llamadas.push({ url, o }); return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"resumen":"ok"}' }] } }] }) } } })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  try {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...cab }, body: JSON.stringify(cuerpo) })
    return { estado: r.status, cuerpo: await r.json(), llamadas }
  } finally { srv.close() }
}

test('petición válida: llama a Google con la clave en cabecera y devuelve solo el texto', async () => {
  const r = await llamar({ modelo: 'gemini-2.0-flash', mensajes: [{ role: 'user', content: 'x' }] })
  assert.equal(r.estado, 200)
  assert.deepEqual(r.cuerpo, { texto: '{"resumen":"ok"}' })
  assert.match(r.llamadas[0].url, /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-2\.0-flash:generateContent$/)
  assert.equal(r.llamadas[0].o.headers['x-goog-api-key'], 'CLAVE-DE-PRUEBA')
  assert.ok(!r.llamadas[0].url.includes('CLAVE-DE-PRUEBA'))                       // la clave no va en la URL
  assert.ok(!JSON.stringify(r.cuerpo).includes('CLAVE-DE-PRUEBA'))                 // ni vuelve al navegador
})

test('rechaza modelo inventado (inyección en la ruta), mensajes vacíos y orígenes ajenos; sin llamar a Google', async () => {
  for (const c of [{ modelo: '../../otra', mensajes: [{ role: 'user', content: 'x' }] }, { modelo: 'gemini-2.0-flash', mensajes: [] }, { modelo: 'a b', mensajes: [{ role: 'user', content: 'x' }] }]) {
    const r = await llamar(c); assert.equal(r.estado, 400); assert.equal(r.llamadas.length, 0)
  }
  const aj = await llamar({ modelo: 'gemini-2.0-flash', mensajes: [{ role: 'user', content: 'x' }] }, { Origin: 'https://sitio-malo.example' })
  assert.equal(aj.estado, 403); assert.equal(aj.llamadas.length, 0)
})

test('/salud: dice si el proxy tiene clave sin revelarla y sin llamar a Google', async () => {
  for (const [clave, esperado] of [['CLAVE-DE-PRUEBA', true], ['', false]]) {
    const llamadas = []
    const srv = crearProxy({ clave, fetchFn: async (...a) => { llamadas.push(a); return { ok: true, json: async () => ({}) } } })
    await new Promise((r) => srv.listen(0, '127.0.0.1', r))
    try {
      const r = await fetch(`http://127.0.0.1:${srv.address().port}/salud`)
      const t = await r.text()
      assert.equal(r.status, 200)
      assert.deepEqual(JSON.parse(t), { ok: true, clave: esperado })
      assert.ok(!t.includes('CLAVE-DE-PRUEBA'))        // la clave nunca sale
      assert.equal(llamadas.length, 0)                 // no se contacta con Google
    } finally { srv.close() }
  }
})
