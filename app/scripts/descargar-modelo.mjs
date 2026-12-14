// Descarga el modelo de transcripción (Whisper tiny, Apache-2.0) a public/modelos para servirlo desde la propia aplicación:
// al usarla no se llama a ningún servicio externo. También copia el motor (onnxruntime) desde node_modules.
// Uso: npm run modelo. Revisión fijada y ficheros grandes comprobados por sha256.
import { mkdirSync, writeFileSync, existsSync, readFileSync, copyFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const app = join(dirname(fileURLToPath(import.meta.url)), '..')
const REVISION = '5332fcc35e32a33b86612b9a57a89be7906102b1'
const BASE = `https://huggingface.co/Xenova/whisper-tiny/resolve/${REVISION}/`
const destino = join(app, 'public', 'modelos', 'Xenova', 'whisper-tiny')
const FICHEROS = ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json',
  'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx']

// sha256 publicado por Hugging Face para los ficheros grandes.
const lista = await (await fetch(`https://huggingface.co/api/models/Xenova/whisper-tiny/revision/${REVISION}?blobs=true`)).json()
const huella = Object.fromEntries(lista.siblings.filter((f) => f.lfs).map((f) => [f.rfilename, f.lfs.sha256]))

for (const f of FICHEROS) {
  const ruta = join(destino, f)
  if (!existsSync(ruta)) {
    const r = await fetch(BASE + f)
    if (!r.ok) throw new Error(`${f}: ${r.status}`)
    mkdirSync(dirname(ruta), { recursive: true })
    writeFileSync(ruta, Buffer.from(await r.arrayBuffer()))
  }
  const datos = readFileSync(ruta)
  if (huella[f] && createHash('sha256').update(datos).digest('hex') !== huella[f]) throw new Error(`${f}: la huella no coincide; bórralo y repite`)
  console.log(f, datos.length, huella[f] ? 'sha256 ok' : '')
}

// El motor: la versión de onnxruntime-web que usa la librería.
const desde = createRequire(createRequire(join(app, 'package.json')).resolve('@huggingface/transformers'))
const motor = dirname(desde.resolve('onnxruntime-web'))
const salida = join(app, 'public', 'modelos', 'motor')
mkdirSync(salida, { recursive: true })
for (const f of readdirSync(motor).filter((f) => /^ort-wasm-simd-threaded(\.asyncify|\.jsep)?\.(wasm|mjs)$/.test(f))) { copyFileSync(join(motor, f), join(salida, f)); console.log('motor/' + f) }
