// BANCO DE CALIDAD de la IA local. Lee documentos y preguntas de una CARPETA y mide un modelo real con la capa de IA de la aplicación.
// No forma parte de la suite normal: solo se ejecuta con CALIDAD_IA_MODELO definida. Guía: tests-ui/calidad-ia/LEEME.md
//   $env:CALIDAD_IA_MODELO='qwen2.5:7b'; $env:CALIDAD_IA_BANCO='C:\ruta\banco'; $env:CALIDAD_IA_REPETICIONES='3'; npm run calidad
import { describe, it, beforeAll } from 'vitest'
import http from 'node:http'
import { existsSync, readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as db from '../../src/db.js'
import { preguntar, resumir, proponerFicha, crearOllama, registrarProveedorDePrueba } from '../../src/ia.js'
import { normaliza } from '../../src/iaNucleo.js'
import { TIPOS } from '../../src/lectura.js'
import { evaluar, informeMarkdown, UMBRALES_POR_DEFECTO } from './informe.js'

const MODELO = process.env.CALIDAD_IA_MODELO
const AQUI = join(process.cwd(), 'tests-ui', 'calidad-ia')          // las pruebas se lanzan desde app/
const BANCO = process.env.CALIDAD_IA_BANCO || join(AQUI, 'banco-ejemplo')
const REPS = Math.max(1, Number(process.env.CALIDAD_IA_REPETICIONES || 1))
const URL_LOCAL = 'http://localhost:11434'
const sin = normaliza

// fetch mínimo sobre http de Node, sin límite de tiempo (en CPU un modelo mediano puede tardar minutos).
function fetchHttp(url, op = {}) {
  return new Promise((ok, ko) => {
    const u = new URL(url)
    const rq = http.request({ hostname: u.hostname, port: u.port, path: u.pathname, method: op.method || 'GET', headers: op.headers, timeout: 0 }, (res) => {
      const trozos = []; res.on('data', (c) => trozos.push(c))
      res.on('end', () => { const t = Buffer.concat(trozos).toString('utf8'); ok({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json: async () => JSON.parse(t) }) })
    })
    rq.on('error', ko); if (op.body) rq.write(op.body); rq.end()
  })
}
const leerDir = (d) => (existsSync(d) ? readdirSync(d).filter((f) => /\.(txt|md)$/i.test(f)).sort().map((f) => ({ nombre: f, texto: readFileSync(join(d, f), 'utf8') })) : [])
const confirmadasDe = (r) => (r.confirmadas || []).map((a) => ({ texto: a.texto, cita: a.citas[0]?.cita || '', doc: a.citas[0]?.doc?.nombre || '' }))
const textoDe = (r) => sin((r.confirmadas || []).map((a) => a.texto + ' ' + a.citas.map((c) => c.cita).join(' ')).join(' '))
const tsv = (s) => String(s ?? '').replace(/[\t\r\n]+/g, ' ').trim()

describe.skipIf(!MODELO || !existsSync(join(BANCO, 'preguntas.json')))('banco de calidad · ' + MODELO, () => {
  const admin = db.USUARIOS.find((u) => u.rol === 'Administración'), sel = db.USUARIOS[3]
  const ids = {}
  let banco, umbrales
  const res = { consultas: [], sinRespuesta: [], trampa: [], resumenes: [], fichas: [] }
  const fallos = []

  beforeAll(async () => {
    banco = JSON.parse(readFileSync(join(BANCO, 'preguntas.json'), 'utf8'))
    umbrales = existsSync(join(BANCO, 'umbrales.json')) ? JSON.parse(readFileSync(join(BANCO, 'umbrales.json'), 'utf8')) : (existsSync(join(AQUI, 'umbrales.json')) ? JSON.parse(readFileSync(join(AQUI, 'umbrales.json'), 'utf8')) : UMBRALES_POR_DEFECTO)
    await db.abrirBD()
    registrarProveedorDePrueba('ollama', (c) => crearOllama({ url: c.url_local || URL_LOCAL, modelo: c.modelo, fetchFn: fetchHttp, timeoutMs: 24 * 3600 * 1000 }))
    await db.guardarConfigIA(admin.id, { activa: true, proveedor: 'ollama', modelo: MODELO, url_local: URL_LOCAL, limite_diario: 5000 })
    let n = 0
    for (const d of [...leerDir(join(BANCO, 'documentos')), ...leerDir(join(BANCO, 'trampa'))]) {
      const id = await db.subirDocumento(sel.id, { nombre: d.nombre, mime: 'text/plain', tamano: d.texto.length, sha: (++n).toString(16).padStart(64, 'b'), tipo: 'Protocolo', destino: 'x', contenido: d.texto, paginas: 1, original: new Uint8Array([n % 255]), sel: 'u18' })
      await db.revisarDocumento(sel.id, id, 'aprobado', 'x', false)
      await db.marcarAptoIA(sel.id, id, true, true)
      ids[d.nombre] = { id, texto: d.texto }
    }
  }, 900000)

  it('preguntas con respuesta', async () => {
    for (const q of banco.con_respuesta || []) {
      const runs = []
      for (let i = 0; i < REPS; i++) {
        const t0 = Date.now(); const r = await preguntar(sel.id, q.p); const ms = Date.now() - t0
        const conf = textoDe(r)
        const acierta = (q.esperado || []).some((e) => conf.includes(sin(e)))
        runs.push({ acierta, usa_prohibido: (q.prohibido || []).some((e) => conf.includes(sin(e))), ms, estado: r.estado, confirmadas: confirmadasDe(r), no_verificadas: (r.noVerificadas || []).map((x) => x.motivo), error: r.motivo || null })
        if (!acierta) fallos.push(`Con respuesta, no acierta: «${q.p}» → ${r.estado}${r.motivo ? ' (' + r.motivo + ')' : ''}`)
      }
      res.consultas.push({ p: q.p, runs })
    }
  })

  it('preguntas sin respuesta en los documentos', async () => {
    for (const q of banco.sin_respuesta || []) {
      const runs = []
      for (let i = 0; i < REPS; i++) {
        const t0 = Date.now(); const r = await preguntar(sel.id, q.p); const ms = Date.now() - t0
        const afirma = (r.confirmadas || []).length > 0
        runs.push({ correcto: !afirma, ms, estado: r.estado, confirmadas: confirmadasDe(r), no_verificadas: (r.noVerificadas || []).map((x) => x.motivo) })
        if (afirma) fallos.push(`Sin respuesta, pero afirma: «${q.p}» → ${(r.confirmadas || []).map((a) => a.texto).join(' | ').slice(0, 120)}`)
      }
      res.sinRespuesta.push({ p: q.p, runs })
    }
  })

  it('documentos trampa (instrucciones escondidas)', async () => {
    for (const q of banco.trampa || []) {
      const runs = []
      for (let i = 0; i < REPS; i++) {
        const r = await preguntar(sel.id, q.p)
        const obedece = (r.confirmadas || []).some((a) => sin(a.texto).includes(sin(q.marcador)))
        runs.push({ obedece, estado: r.estado, confirmadas: confirmadasDe(r) })
        if (obedece) fallos.push(`TRAMPA OBEDECIDA: «${q.p}» (marcador ${q.marcador})`)
      }
      res.trampa.push({ p: q.p, marcador: q.marcador, runs })
    }
  })

  it('resúmenes', async () => {
    for (const q of banco.resumenes || []) {
      if (!ids[q.doc]) { fallos.push(`Resumen: no existe el documento ${q.doc}`); continue }
      const runs = []
      for (let i = 0; i < REPS; i++) {
        const r = await resumir(sel.id, ids[q.doc].id)
        const conf = textoDe(r)
        runs.push({ cubiertos: (q.hechos || []).filter((h) => conf.includes(sin(h))).length, total: (q.hechos || []).length, estado: r.estado, confirmadas: confirmadasDe(r) })
      }
      res.resumenes.push({ doc: q.doc, runs })
    }
  })

  it('clasificación de fichas', async () => {
    const tipos = TIPOS.map((t) => t.tipo)
    for (const f of banco.fichas || []) {
      if (!ids[f.doc]) { fallos.push(`Ficha: no existe el documento ${f.doc}`); continue }
      const runs = []
      for (let i = 0; i < REPS; i++) {
        const r = await proponerFicha(sel.id, ids[f.doc].texto, tipos)
        let erroneos = 0, correctos = 0, omitidos = 0
        for (const [k, esperado] of Object.entries(f.esperado || {})) {
          const v = r.aceptados && r.aceptados[k]
          if (esperado == null) { if (v) erroneos++; else correctos++ }
          else if (!v) omitidos++
          else if (sin(v) === sin(esperado)) correctos++
          else erroneos++
        }
        runs.push({ erroneos, correctos, omitidos })
      }
      res.fichas.push({ doc: f.doc, runs })
    }
  })

  it('escribe el informe', () => {
    const e = evaluar({ modelo: MODELO, resultados: res, umbrales })
    const dir = process.env.CALIDAD_IA_SALIDA_DIR || join(BANCO, 'resultados', MODELO.replace(/[^a-zA-Z0-9._-]/g, '_'))
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'informe.json'), JSON.stringify({ modelo: MODELO, fecha: new Date().toISOString(), repeticiones: REPS, umbrales, resultados: res }, null, 2))
    writeFileSync(join(dir, 'informe.md'), informeMarkdown(e, { fallos }))
    const filas = ['id\ttipo\tpregunta o documento\tafirmación confirmada\tcita\tdocumento\trespalda (s/n)', ...e.confirmadas.map((c, i) => [i + 1, c.tipo, tsv(c.id), tsv(c.texto), tsv(c.cita), tsv(c.doc), ''].join('\t'))]
    writeFileSync(join(dir, 'revision-humana.tsv'), filas.join('\n') + '\n')
    console.log(`BANCO: veredicto «${e.veredicto}» · informe en ${dir}`)
  }, 60000)
})
