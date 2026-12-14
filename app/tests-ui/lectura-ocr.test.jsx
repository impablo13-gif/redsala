// Integración del OCR en la lectura de documentos (con un OCR de prueba inyectado: el motor real se comprueba en el navegador).
import { describe, it, expect } from 'vitest'
import { leerArchivo, MAX_PAGINAS_OCR } from '../src/lectura.js'

const imagen = (n = 'escaneo.png') => new File([new Uint8Array([137, 80, 78, 71])], n, { type: 'image/png' })
const pdfSinTexto = (paginas) => ({
  getDocument: () => ({ promise: Promise.resolve({
    numPages: paginas,
    getPage: async () => ({ getTextContent: async () => ({ items: [] }), getViewport: () => ({ width: 100, height: 100 }), render: () => ({ promise: Promise.resolve() }) }),
    getMetadata: async () => null }) }),
})

describe('OCR en la lectura de documentos', () => {
  it('imagen: se lee con OCR, queda marcada como OCR con su confianza y con aviso de posibles errores', async () => {
    const r = await leerArchivo(imagen(), { ocr: async () => ({ texto: 'Circular 3. Inscripción antes del 15 de octubre.', confianza: 88 }) })
    expect(r.ok).toBe(true)
    expect(r.texto).toMatch(/Circular 3/)
    expect(r.metadatos).toMatchObject({ ocr: true, confianza_ocr: 88 })
    expect(r.aviso).toMatch(/PUEDE CONTENER ERRORES/)
  })

  it('imagen sin texto reconocible: no se incorpora', async () => {
    const r = await leerArchivo(imagen('vacia.jpg'), { ocr: async () => ({ texto: '  ', confianza: 10 }) })
    expect(r.ok).toBe(false); expect(r.aviso).toMatch(/no reconoció texto/)
  })

  it('con el OCR desactivado dice que no se lee y ofrece la alternativa, sin simular', async () => {
    const r = await leerArchivo(imagen(), { ocr: false })
    expect(r.ok).toBe(false); expect(r.aviso).toMatch(/OCR está desactivado/)
  })

  it('si el motor falla, lo cuenta (PDF escaneado) y no deja texto inventado', async () => {
    const r = await leerArchivo(new File([new Uint8Array([37, 80, 68, 70])], 'escaneado.pdf'), { pdfjs: pdfSinTexto(2), ocr: async () => { throw new Error('motor no disponible') } })
    expect(r.ok).toBe(false); expect(r.aviso).toMatch(/no se pudo ejecutar el OCR local \(motor no disponible\)/)
  })

  it('PDF escaneado: pasa cada página por el OCR, promedia la confianza y limita las páginas', async () => {
    let llamadas = 0
    const r = await leerArchivo(new File([new Uint8Array([37, 80, 68, 70])], 'escaneado.pdf'), { pdfjs: pdfSinTexto(20), ocr: async () => { llamadas++; return { texto: `Texto de la página ${llamadas} con contenido suficiente.`, confianza: llamadas % 2 ? 90 : 80 } } })
    expect(llamadas).toBe(MAX_PAGINAS_OCR)
    expect(r.ok).toBe(true)
    expect(r.metadatos).toMatchObject({ ocr: true, paginas_ocr: MAX_PAGINAS_OCR })
    expect(r.texto).toMatch(/--- Página 1 \(OCR\) ---/)
    expect(r.aviso).toMatch(new RegExp(`primeras ${MAX_PAGINAS_OCR} páginas`))
  })

  it('PDF escaneado con el OCR desactivado: lo dice', async () => {
    const r = await leerArchivo(new File([new Uint8Array([37, 80, 68, 70])], 'escaneado.pdf'), { pdfjs: pdfSinTexto(1), ocr: false })
    expect(r.ok).toBe(false); expect(r.aviso).toMatch(/OCR está desactivado/)
  })
})
