// Lectura y clasificación de documentos en el navegador. Nada sale del equipo.
// Formatos que se leen DE VERDAD: TXT, MD, CSV, TSV, JSON, HTML, RTF (aproximado), DOCX, XLSX, PPTX, ODT, ODS, PDF con texto y, con OCR LOCAL (Tesseract), imágenes y PDF escaneados.
// NO se leen: DOC/XLS/PPT antiguos, vídeo y audio. Se avisa y se ofrece una alternativa; no se simula.
// La clasificación es POR REGLAS (palabras clave), no inteligencia artificial: es una propuesta que revisa una persona.
import JSZip from 'jszip'

export const TIPOS = [
  { tipo: 'Modelo de juego', destino: 'Metodología / Modelo de juego', claves: ['modelo de juego', 'principios ofensivos', 'principios defensivos', 'identidad de juego', 'subprincipios', 'organización ofensiva', 'organización defensiva'] },
  { tipo: 'Acción a balón parado', destino: 'Acciones a balón parado', claves: ['balón parado', 'abp', 'saque de esquina', 'córner', 'saque de banda', 'falta lateral', 'saque de centro', 'saque de puerta'] },
  { tipo: 'Informe de scouting', destino: 'Expediente del jugador', claves: ['scouting', 'detectado', 'ojeador', 'seguimiento del jugador', 'potencial', 'perfil del jugador', 'fortalezas', 'aspectos de mejora'] },
  { tipo: 'Informe de partido', destino: 'Partidos / Análisis', claves: ['informe de partido', 'resultado final', 'goles', 'alineación', 'minutos jugados', 'asistencias', 'tarjetas', 'estadísticas del partido'] },
  { tipo: 'Informe de rival', destino: 'Scouting de rivales', claves: ['rival', 'equipo rival', 'sistema ofensivo del rival', 'defensa del rival', 'puntos débiles', 'plan de partido'] },
  { tipo: 'Sesión de entrenamiento', destino: 'Biblioteca de tareas / Sesiones', claves: ['sesión de entrenamiento', 'tarea', 'objetivo de la tarea', 'calentamiento', 'vuelta a la calma', 'duración', 'material necesario', 'variantes', 'progresiones'] },
  { tipo: 'Planificación', destino: 'Entrenamientos / Planificación', claves: ['planificación', 'microciclo', 'mesociclo', 'plan anual', 'temporada', 'periodización', 'calendario de entrenamientos'] },
  { tipo: 'Evaluación', destino: 'Expediente del jugador', claves: ['evaluación', 'rúbrica', 'nivel técnico', 'nivel táctico', 'comprensión del juego', 'toma de decisiones', 'valoración'] },
  { tipo: 'Convocatoria', destino: 'Selecciones / Convocatorias', claves: ['convocatoria', 'convocados', 'lista de convocados', 'preselección', 'bajas', 'lista definitiva'] },
  { tipo: 'Plan de concentración', destino: 'Concentraciones', claves: ['concentración', 'alojamiento', 'transporte', 'horarios', 'programa diario', 'hotel', 'logística'] },
  { tipo: 'Manual de metodología', destino: 'Metodología', claves: ['metodología', 'descubrimiento guiado', 'enseñanza', 'aprendizaje', 'fundamentos técnicos', 'fundamentos tácticos', 'formación del jugador'] },
  { tipo: 'Protocolo', destino: 'Documentación / Protocolos', claves: ['protocolo', 'procedimiento', 'normativa interna', 'responsables', 'obligaciones'] },
]
const sinAcentos = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export function clasificar(nombre, texto) {
  const t = sinAcentos(`${nombre}\n${texto}`)
  const pts = TIPOS.map((x) => ({ ...x, puntos: x.claves.filter((c) => t.includes(sinAcentos(c))).length }))
  const orden = pts.sort((a, b) => b.puntos - a.puntos)
  const mejor = orden[0]
  if (!mejor || mejor.puntos === 0) return { tipo: 'Sin clasificar', destino: 'Revisión manual', confianza: 'ninguna', alternativas: [] }
  const confianza = mejor.puntos >= 4 ? 'alta' : mejor.puntos >= 2 ? 'media' : 'baja'
  return { tipo: mejor.tipo, destino: mejor.destino, confianza, coincidencias: mejor.claves.filter((c) => t.includes(sinAcentos(c))), alternativas: orden.slice(1, 3).filter((x) => x.puntos > 0).map((x) => x.tipo) }
}
export const categoriasEn = (texto) => [...new Set([...texto.matchAll(/\bU-?\s?(15|17|18|19|21|23)\b/gi)].map((m) => 'U-' + m[1]))]
export function jugadoresEn(texto, jugadores) {
  const t = sinAcentos(texto)
  return jugadores.filter((j) => { const n = sinAcentos(`${j.nombre} ${j.apellidos}`.trim()); return n.length > 5 && t.includes(n) })
}
export async function huella(buffer) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buffer))].map((b) => b.toString(16).padStart(2, '0')).join('') }

const entidades = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
const xmlATexto = (xml) => entidades(xml.replace(/<\/w:p>|<\/text:p>|<\/text:h>|<\/a:p>/g, '\n').replace(/<w:tab\/>|<\/w:tc>|<\/table:table-cell>/g, '\t').replace(/<[^>]+>/g, ''))
const col = (ref) => ref.replace(/\d+/g, '').split('').reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1

async function leerXlsx(zip) {
  const dp = new DOMParser()
  const compartidas = zip.file('xl/sharedStrings.xml') ? [...dp.parseFromString(await zip.file('xl/sharedStrings.xml').async('string'), 'application/xml').getElementsByTagName('si')].map((si) => [...si.getElementsByTagName('t')].map((t) => t.textContent).join('')) : []
  const hojas = Object.keys(zip.files).filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f)).sort()
  const salida = []
  for (const h of hojas) {
    salida.push(`## Hoja ${h.match(/(\d+)\.xml/)[1]}`)
    const doc = dp.parseFromString(await zip.file(h).async('string'), 'application/xml')
    for (const fila of doc.getElementsByTagName('row')) {
      const celdas = []
      for (const c of fila.getElementsByTagName('c')) {
        const v = c.getElementsByTagName('v')[0]?.textContent ?? c.getElementsByTagName('t')[0]?.textContent ?? ''
        celdas[col(c.getAttribute('r') || 'A1')] = c.getAttribute('t') === 's' ? compartidas[Number(v)] ?? '' : v
      }
      salida.push([...celdas].map((x) => x ?? '').join('\t'))
    }
  }
  return { texto: salida.join('\n'), paginas: hojas.length }
}

// Devuelve { ok, texto, paginas, metadatos, formato, aviso }.
// PDF con texto (pdf.js, gratuito y de código abierto): se leen TODAS las páginas. Un PDF escaneado (imágenes, sin texto) no se puede leer sin OCR: se avisa y no se simula.
export const MAX_CARACTERES = 400000   // límite de texto por documento en la base de datos
export const MAX_PAGINAS_OCR = 15
const IMAGENES = ['png', 'jpg', 'jpeg', 'webp', 'bmp']
const ocrPorDefecto = async (imagen) => (await import('./ocr.js')).reconocer(imagen)
// Dibuja cada página del PDF en un canvas y la pasa por el OCR (máximo MAX_PAGINAS_OCR páginas).
async function ocrPdf(doc, ocr) {
  const n = Math.min(doc.numPages, MAX_PAGINAS_OCR), partes = [], confs = []
  for (let i = 1; i <= n; i++) {
    const pagina = await doc.getPage(i)
    const vp = pagina.getViewport({ scale: 2 })
    const canvas = document.createElement('canvas'); canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height)
    await pagina.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise
    const r = await ocr(canvas)
    partes.push(`--- Página ${i} (OCR) ---\n` + r.texto); confs.push(r.confianza)
  }
  return { texto: partes.join('\n\n'), confianza: confs.length ? Math.round(confs.reduce((a, b) => a + b, 0) / confs.length) : 0, paginasOcr: n }
}
async function leerPdf(file, base, pdfjs, opciones = {}) {
  if (!pdfjs) {
    pdfjs = await import('pdfjs-dist/build/pdf.min.mjs')
    pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  }
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), useSystemFonts: true }).promise
  const partes = []
  for (let n = 1; n <= doc.numPages; n++) {
    const pagina = await doc.getPage(n)
    const contenido = await pagina.getTextContent()
    let texto = '', yPrev = null
    for (const it of contenido.items) {
      if (typeof it.str !== 'string') continue
      const y = it.transform ? Math.round(it.transform[5]) : null
      if (texto && yPrev !== null && y !== null && Math.abs(y - yPrev) > 3 && !texto.endsWith('\n')) texto += '\n'
      texto += it.str + (it.hasEOL ? '\n' : (it.str && !it.str.endsWith(' ') ? ' ' : ''))
      if (y !== null) yPrev = y
    }
    partes.push(`--- Página ${n} ---\n` + texto.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim())
  }
  const info = await doc.getMetadata().catch(() => null)
  const metadatos = { ...base.metadatos, titulo: info?.info?.Title || null, autor: info?.info?.Author || null, paginas: doc.numPages }
  const util = partes.join('\n\n')
  const sinMarcas = util.replace(/--- Página \d+ ---/g, '').replace(/\s+/g, '')
  if (sinMarcas.length < 25 * doc.numPages) {
    if (opciones.ocr === false) return { ...base, ok: false, paginas: doc.numPages, metadatos, aviso: `PDF de ${doc.numPages} páginas sin texto seleccionable (probablemente escaneado) y el OCR está desactivado.` }
    try {
      const r = await ocrPdf(doc, opciones.ocr || ocrPorDefecto)
      const util2 = r.texto.replace(/--- Página \d+ \(OCR\) ---/g, '').replace(/\s+/g, '')
      if (util2.length < 25) return { ...base, ok: false, paginas: doc.numPages, metadatos, aviso: 'El OCR no reconoció texto en este PDF escaneado.' }
      return { ...base, ok: true, texto: r.texto, paginas: doc.numPages, metadatos: { ...metadatos, ocr: true, confianza_ocr: r.confianza, paginas_ocr: r.paginasOcr }, excede: r.texto.length > MAX_CARACTERES,
        aviso: `OCR local de ${r.paginasOcr} de ${doc.numPages} páginas (confianza media ${r.confianza} %). El texto PUEDE CONTENER ERRORES: revísalo contra el original antes de aprobar.${doc.numPages > r.paginasOcr ? ` Solo se leen las primeras ${MAX_PAGINAS_OCR} páginas.` : ''}` }
    } catch (e) { return { ...base, ok: false, paginas: doc.numPages, metadatos, aviso: 'PDF escaneado: no se pudo ejecutar el OCR local (' + e.message + ').' } }
  }
  const aviso = 'PDF: se extrae el texto de todas las páginas; las tablas pueden perder su estructura y las imágenes y diagramas no se interpretan.' + (util.length > MAX_CARACTERES ? ` El texto (${util.length.toLocaleString('es-ES')} caracteres) supera el límite de ${MAX_CARACTERES.toLocaleString('es-ES')} por documento: divide el PDF en partes.` : '')
  return { ...base, ok: true, texto: util, paginas: doc.numPages, metadatos, aviso, excede: util.length > MAX_CARACTERES }
}

export async function leerArchivo(file, opciones = {}) {
  const ext = (file.name.split('.').pop() || '').toLowerCase()
  const base = { ok: false, texto: '', paginas: 0, metadatos: { extension: ext }, formato: ext.toUpperCase() }
  try {
    if (['txt', 'md', 'csv', 'tsv', 'json', 'html', 'htm'].includes(ext)) {
      let texto = await file.text()
      if (['html', 'htm'].includes(ext)) texto = entidades(texto.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<\/(p|div|h\d|li|tr)>/gi, '\n').replace(/<[^>]+>/g, ''))
      return { ...base, ok: true, texto, paginas: 1 }
    }
    if (ext === 'rtf') {
      const crudo = await file.text()
      return { ...base, ok: true, paginas: 1, texto: crudo.replace(/\\par[d]?/g, '\n').replace(/\\'([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\[a-z]+-?\d* ?/gi, '').replace(/[{}]/g, ''), aviso: 'RTF: el texto es aproximado (se descartan formatos y tablas).' }
    }
    if (['docx', 'pptx', 'xlsx', 'odt', 'ods'].includes(ext)) {
      const zip = await JSZip.loadAsync(await file.arrayBuffer())
      const meta = zip.file('docProps/core.xml') ? await zip.file('docProps/core.xml').async('string') : ''
      const metadatos = { ...base.metadatos, titulo: (meta.match(/<dc:title>([^<]*)/) || [])[1] || null, autor: (meta.match(/<dc:creator>([^<]*)/) || [])[1] || null }
      if (ext === 'docx') { if (!zip.file('word/document.xml')) throw new Error('El DOCX no contiene word/document.xml'); const t = xmlATexto(await zip.file('word/document.xml').async('string')); return { ...base, ok: true, texto: t, paginas: 1, metadatos, aviso: 'DOCX: se extrae el texto y las tablas; las imágenes y diagramas no se interpretan.' } }
      if (ext === 'xlsx') { const r = await leerXlsx(zip); return { ...base, ok: true, ...r, metadatos } }
      if (ext === 'pptx') { const ds = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).sort((a, b) => Number(a.match(/\d+/)) - Number(b.match(/\d+/))); const partes = []; for (const d of ds) partes.push(`## Diapositiva ${d.match(/(\d+)\.xml/)[1]}\n` + xmlATexto(await zip.file(d).async('string'))); return { ...base, ok: true, texto: partes.join('\n'), paginas: ds.length, metadatos, aviso: 'PPTX: solo texto; imágenes y diagramas no se interpretan.' } }
      const f = zip.file('content.xml'); if (!f) throw new Error('El archivo no contiene content.xml'); return { ...base, ok: true, texto: xmlATexto(await f.async('string')), paginas: 1, metadatos }
    }
    if (ext === 'pdf') return await leerPdf(file, base, opciones.pdfjs, opciones)
    if (IMAGENES.includes(ext) && opciones.ocr !== false) {
      const r = await (opciones.ocr || ocrPorDefecto)(file)
      if (r.texto.replace(/\s+/g, '').length < 10) return { ...base, ok: false, paginas: 1, aviso: 'El OCR no reconoció texto en la imagen.' }
      return { ...base, ok: true, texto: r.texto, paginas: 1, metadatos: { ...base.metadatos, ocr: true, confianza_ocr: r.confianza },
        aviso: `OCR local (confianza media ${r.confianza} %). El texto PUEDE CONTENER ERRORES: revísalo contra la imagen antes de aprobar.` }
    }
  } catch (e) { return { ...base, aviso: 'No se pudo abrir el archivo: ' + e.message } }
  const alt = { doc: 'DOC antiguo: guárdalo como DOCX.', xls: 'XLS antiguo: guárdalo como XLSX o CSV.', ppt: 'PPT antiguo: guárdalo como PPTX.' }[ext]
  return { ...base, aviso: alt || (['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic'].includes(ext) ? 'Imagen: el OCR está desactivado. Alternativa: transcribe el texto a un TXT.' : ['mp4', 'mov', 'avi', 'mkv', 'mp3', 'wav', 'm4a'].includes(ext) ? 'Audio/vídeo: no hay transcripción en esta versión. Alternativa: sube la transcripción como TXT.' : `Formato .${ext} no compatible. Alternativa: conviértelo a DOCX, TXT o CSV.`) }
}
