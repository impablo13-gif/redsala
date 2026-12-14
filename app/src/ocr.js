// OCR local (Tesseract.js, Apache-2.0). Todo se ejecuta en el navegador y los ficheros (trabajador, núcleo y datos del idioma español)
// se sirven desde esta misma aplicación (public/ocr, copiados por scripts/copiar-ocr.mjs): no se llama a ningún CDN ni servicio externo.
// El resultado SIEMPRE puede contener errores: queda marcado como OCR en la ficha y pasa por la revisión de una persona.
export const BAJA_CONFIANZA = 70

// Funciones puras (se prueban sin cargar el motor).
export const confianzaMedia = (lista) => { const v = lista.filter((x) => Number.isFinite(x)); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : 0 }
export const nivelConfianza = (c) => (c >= 85 ? 'alta' : c >= BAJA_CONFIANZA ? 'media' : 'baja')
export const limpiarOcr = (t) => String(t || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ').trim()

let promesa = null
const base = () => new URL((import.meta.env?.BASE_URL || '/') + 'ocr/', window.location.origin).href

async function trabajador() {
  if (!promesa) {
    promesa = (async () => {
      const { createWorker } = await import('tesseract.js')
      const b = base()
      return createWorker('spa', 1, { workerPath: b + 'worker.min.js', corePath: b + 'core', langPath: b + 'lang', workerBlobURL: false, gzip: true })
    })().catch((e) => { promesa = null; throw e })
  }
  return promesa
}

// Reconoce una imagen (File, Blob o canvas). Devuelve { texto, confianza } (confianza media 0-100).
export async function reconocer(imagen) {
  const t = await trabajador()
  const { data } = await t.recognize(imagen)
  return { texto: limpiarOcr(data.text), confianza: Math.round(data.confidence || 0) }
}
export async function cerrarOcr() { if (promesa) { const t = await promesa.catch(() => null); promesa = null; if (t) await t.terminate() } }
