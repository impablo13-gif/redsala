// Proxy local hacia la API de Gemini. La clave NO está en el navegador, ni en la base de datos, ni en el repositorio: solo en la variable de entorno GEMINI_API_KEY de este proceso.
// Uso (PowerShell):  $env:GEMINI_API_KEY = '<tu clave>'; node scripts/proxy-gemini.mjs
// Escucha solo en 127.0.0.1, solo acepta el origen de la aplicación, valida el modelo y no guarda ni registra el contenido de las peticiones.
// NO PROBADO contra la API real (no hay clave en el proyecto): la traducción de formato está probada con una respuesta simulada (tests/proxy-gemini.test.mjs).
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

const MODELO_VALIDO = /^[a-z0-9][a-z0-9.\-]{1,60}$/

// {modelo, mensajes:[{role,content}]} → cuerpo de generateContent
export function aGemini({ mensajes }) {
  const sistema = mensajes.filter((m) => m.role === 'system').map((m) => m.content).join('\n')
  const cuerpo = {
    contents: mensajes.filter((m) => m.role !== 'system').map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(m.content) }] })),
    generationConfig: { temperature: 0, responseMimeType: 'application/json' },
  }
  if (sistema) cuerpo.systemInstruction = { parts: [{ text: sistema }] }
  return cuerpo
}
// respuesta de generateContent → texto (cadena vacía si no hay candidato: p. ej. bloqueo de seguridad)
export const deGemini = (r) => (r?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('')

export function crearProxy({ clave, origen = 'http://localhost:5173', fetchFn = fetch }) {
  return createServer(async (req, res) => {
    const cab = { 'Access-Control-Allow-Origin': origen, 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' }
    const fin = (c, o) => { res.writeHead(c, { ...cab, 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)) }
    if (req.method === 'OPTIONS') { res.writeHead(204, cab); return res.end() }
    if (req.method === 'GET' && req.url === '/salud') return fin(200, { ok: true, clave: Boolean(clave) })   // comprobación local: no llama a Google ni revela la clave
    if (req.method !== 'POST') return fin(405, { error: 'método no permitido' })
    if (req.headers.origin && req.headers.origin !== origen) return fin(403, { error: 'origen no permitido' })
    let texto = ''
    for await (const t of req) { texto += t; if (texto.length > 200000) return fin(413, { error: 'petición demasiado grande' }) }
    let p
    try { p = JSON.parse(texto) } catch { return fin(400, { error: 'JSON no válido' }) }
    if (!MODELO_VALIDO.test(String(p?.modelo)) || !Array.isArray(p?.mensajes) || !p.mensajes.length) return fin(400, { error: 'modelo o mensajes no válidos' })
    try {
      const r = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/models/${p.modelo}:generateContent`,
        { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': clave }, body: JSON.stringify(aGemini(p)) })
      if (!r.ok) return fin(502, { error: `Gemini respondió ${r.status}` })   // sin reenviar el cuerpo del error
      return fin(200, { texto: deGemini(await r.json()) })
    } catch { return fin(502, { error: 'no se pudo contactar con Gemini' }) }
  })
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  if (!process.env.GEMINI_API_KEY) { console.error('Falta la variable de entorno GEMINI_API_KEY.'); process.exit(1) }
  const puerto = Number(process.env.PROXY_PUERTO) || 8787
  crearProxy({ clave: process.env.GEMINI_API_KEY, origen: process.env.ORIGEN_PERMITIDO || 'http://localhost:5173' }).listen(puerto, '127.0.0.1', () => console.log(`Proxy de Gemini en http://127.0.0.1:${puerto} (origen permitido: ${process.env.ORIGEN_PERMITIDO || 'http://localhost:5173'})`))
}
