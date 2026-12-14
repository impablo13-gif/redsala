// Copia a public/ocr los ficheros que necesita el OCR local, para que la aplicación no dependa de ningún CDN.
// Se ejecuta antes de «dev» y «build». Orígenes: tesseract.js (Apache-2.0), tesseract.js-core (Apache-2.0), @tesseract.js-data/spa (MIT).
import { mkdirSync, copyFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
const nm = join(raiz, 'node_modules')
const destino = join(raiz, 'public', 'ocr')
const ficheros = [
  ['tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['tesseract.js-core/tesseract-core-lstm.wasm.js', 'core/tesseract-core-lstm.wasm.js'],
  ['tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'core/tesseract-core-simd-lstm.wasm.js'],
  ['tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js', 'core/tesseract-core-relaxedsimd-lstm.wasm.js'],
  ['@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz', 'lang/spa.traineddata.gz'],
]
let copiados = 0
for (const [o, d] of ficheros) {
  const desde = join(nm, o), hasta = join(destino, d)
  if (!existsSync(desde)) { console.warn('OCR: falta ' + o + ' (¿npm install?). El OCR no estará disponible.'); continue }
  mkdirSync(dirname(hasta), { recursive: true })
  copyFileSync(desde, hasta); copiados++
}
console.log(`OCR local: ${copiados}/${ficheros.length} ficheros en public/ocr`)
