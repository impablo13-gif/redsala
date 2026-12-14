// Capa de IA: adaptadores de proveedor (solo LOCALES) y orquestación. Diseño: docs/06_Diseno_capa_de_IA.md
// Sin proveedor configurado no hay respuestas: se dice «no hay proveedor». Nunca se simula una respuesta.
import { configIA, contextoIA, contextoIASalud, cerrarOperacionIA, iniciarClasificacionIA } from './db.js'
import { construirMensajes, analizarSalida, verificar } from './iaNucleo.js'
import { mensajesClasificacion, analizarObjeto, verificarFicha } from './iaFicha.js'

const MSG_RED = 'No se pudo conectar con el servidor local de IA. Comprueba que está en marcha y que permite el origen de esta aplicación (en Ollama, la variable OLLAMA_ORIGINS con el origen exacto, no «*»).'

// Adaptador Ollama (servidor en el propio equipo). El texto sale solo hacia localhost.
export function crearOllama({ url, modelo, fetchFn = (...a) => fetch(...a), timeoutMs = 120000 }) {
  const base = String(url || '').replace(/\/$/, '')
  const llamar = async (ruta, opciones) => {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeoutMs)
    try { return await fetchFn(base + ruta, { ...opciones, signal: ctl.signal }) }
    catch (e) { throw new Error(e?.name === 'AbortError' ? 'El servidor local de IA tardó demasiado en responder.' : MSG_RED) }
    finally { clearTimeout(t) }
  }
  return {
    id: 'ollama',
    async disponible() { try { return (await llamar('/api/tags', { method: 'GET' })).ok } catch { return false } },
    async generar(mensajes) {
      const r = await llamar('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: modelo, messages: mensajes, stream: false, format: 'json', options: { temperature: 0 } }) })
      if (!r.ok) throw new Error(`El servidor local de IA respondió con un error (${r.status}).`)
      const d = await r.json()
      return d?.message?.content || ''
    },
  }
}

// Adaptador Gemini a través de un PROXY propio (scripts/proxy-gemini.mjs o una función en el servidor): la clave de la API vive solo en el entorno del proxy,
// nunca en el navegador ni en la base de datos. El proxy recibe {modelo, mensajes} y devuelve {texto}.
export function crearGemini({ url, modelo, fetchFn = (...a) => fetch(...a), timeoutMs = 60000 }) {
  return {
    id: 'gemini',
    async disponible() {   // el proxy responde Y tiene clave (sin llamar a Google)
      try { const r = await fetchFn(new URL('/salud', url).href, { method: 'GET' }); return r.ok && (await r.json())?.clave === true } catch { return false }
    },
    async generar(mensajes) {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeoutMs)
      try {
        const r = await fetchFn(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ modelo, mensajes }), signal: ctl.signal })
        if (!r.ok) throw new Error(`El proxy de IA respondió con un error (${r.status}). Comprueba la clave y la cuota en el proxy.`)
        return (await r.json())?.texto || ''
      } catch (e) {
        throw new Error(e?.name === 'AbortError' ? 'El proxy de IA tardó demasiado en responder.' : e.message)
      } finally { clearTimeout(t) }
    },
  }
}

const FABRICAS = {
  ollama: (c) => crearOllama({ url: c.url_local || 'http://localhost:11434', modelo: c.modelo }),
  gemini: (c) => crearGemini({ url: c.url_proxy, modelo: c.modelo }),
}
// SOLO PARA PRUEBAS AUTOMÁTICAS: permite inyectar un proveedor de prueba. La aplicación no lo usa.
export const registrarProveedorDePrueba = (id, fabrica) => { FABRICAS[id] = fabrica }

export async function estadoIA(uid) {
  const c = await configIA(uid)
  if (!c.activa || c.proveedor === 'ninguno' || !FABRICAS[c.proveedor]) return { ...c, disponible: false }
  return { ...c, disponible: await FABRICAS[c.proveedor](c).disponible() }
}

// Resumen de las lesiones de UN jugador. Los datos salen de contexto_ia_salud (solo personal sanitario, con autorización firmada, seudonimizados).
// Es un borrador: no diagnostica ni recomienda tratamientos ni decisiones de selección.
const SISTEMA_SALUD = 'Resume en español, en 3 a 5 frases, SOLO los registros que recibes (lista JSON de lesiones seudonimizadas de un jugador). No diagnostiques, no recomiendes tratamientos ni decisiones de convocatoria, no inventes datos ni fechas. Responde solo con JSON: {"resumen":"..."}.'
export async function resumirSalud(uid, jid) {
  const c = await configIA(uid)
  if (!c.activa || c.proveedor === 'ninguno' || !FABRICAS[c.proveedor]) return { estado: 'sin_proveedor' }
  let fr
  try { fr = await contextoIASalud(uid, jid) } catch (e) { return { estado: 'error', motivo: e.message } }   // la base de datos exige autorización firmada y permisos
  if (!fr.length) return { estado: 'sin_informacion' }
  const op = fr[0].op_id
  try {
    const salida = await FABRICAS[c.proveedor](c).generar([{ role: 'system', content: SISTEMA_SALUD }, { role: 'user', content: JSON.stringify(fr.map(({ op_id, ...x }) => x)) }])
    const texto = String(JSON.parse(salida)?.resumen || '').trim()
    if (!texto) { await cerrarOperacionIA(uid, op, false, 'respuesta sin resumen'); return { estado: 'error', motivo: 'La IA no devolvió un resumen válido.' } }
    await cerrarOperacionIA(uid, op, true)
    return { estado: 'ok', texto, proveedor: c.proveedor, modelo: c.modelo }
  } catch (e) {
    await cerrarOperacionIA(uid, op, false, String(e.message).slice(0, 190))
    return { estado: 'error', motivo: e.message }
  }
}

async function ejecutar(uid, tipo, pregunta, docId) {
  const c = await configIA(uid)
  if (!c.activa || c.proveedor === 'ninguno' || !FABRICAS[c.proveedor]) return { estado: 'sin_proveedor' }
  const fr = await contextoIA(uid, tipo, pregunta, docId)          // registra la operación y aplica el límite diario
  if (!fr.length) return { estado: 'sin_informacion' }              // sin fragmentos: NO se consulta al modelo
  const op = fr[0].op_id
  try {
    const salida = await FABRICAS[c.proveedor](c).generar(construirMensajes(tipo, pregunta, fr))
    const a = analizarSalida(salida)
    if (!a.ok) { await cerrarOperacionIA(uid, op, false, a.motivo); return { estado: 'error', motivo: a.motivo } }
    const v = verificar(a.datos, fr, pregunta || '')
    await cerrarOperacionIA(uid, op, v.confirmadas.length > 0, v.confirmadas.length ? null : 'sin citas verificadas')
    if (v.sinInformacion) return { estado: 'sin_informacion', modelo: c.modelo }
    return { estado: 'ok', modelo: c.modelo, proveedor: c.proveedor, ...v, fragmentos: fr }
  } catch (e) {
    await cerrarOperacionIA(uid, op, false, String(e.message).slice(0, 190))
    return { estado: 'error', motivo: e.message }
  }
}
// Clasificación al subir (propuesta revisable). Solo para documentos SIN datos personales: lo comprueba quien llama (pantalla); la base de datos
// exige IA activa y aplica el límite diario. El texto no se guarda ni se registra.
export async function proponerFicha(uid, texto, tipos = []) {
  const c = await configIA(uid)
  if (!c.activa || c.proveedor === 'ninguno' || !FABRICAS[c.proveedor]) return { estado: 'sin_proveedor' }
  const op = await iniciarClasificacionIA(uid)
  try {
    const a = analizarObjeto(await FABRICAS[c.proveedor](c).generar(mensajesClasificacion(texto, tipos)))
    if (!a.ok) { await cerrarOperacionIA(uid, op, false, a.motivo); return { estado: 'error', motivo: a.motivo } }
    const v = verificarFicha(a.datos, texto, tipos)
    const n = Object.keys(v.aceptados).length
    await cerrarOperacionIA(uid, op, n > 0, n ? null : 'ninguna propuesta verificada')
    return { estado: 'ok', modelo: c.modelo, ...v }
  } catch (e) { await cerrarOperacionIA(uid, op, false, String(e.message).slice(0, 190)); return { estado: 'error', motivo: e.message } }
}
export const preguntar = (uid, pregunta) => ejecutar(uid, 'consulta', pregunta, null)
export const resumir = (uid, docId) => ejecutar(uid, 'resumen', null, docId)
