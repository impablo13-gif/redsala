// Whisper en un hilo aparte, para que la pantalla no se congele. Modelo y motor salen de la propia aplicación: nada externo.
import { pipeline, env } from '@huggingface/transformers'

let modelo = null
self.onmessage = async ({ data: { audio, idioma, base } }) => {
  try {
    env.allowRemoteModels = false
    env.allowLocalModels = true
    env.useBrowserCache = false      // ya lo guarda el trabajador de servicio: sin una segunda copia de 40 MB
    env.localModelPath = new URL('modelos/', base).pathname      // ruta, no URL: con URL la librería lo toma por remoto y no lo encuentra
    env.backends.onnx.wasm.wasmPaths = base + 'modelos/motor/'
    modelo ||= pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny', { device: 'wasm', dtype: 'q8' })
    const r = await (await modelo)(audio, { language: idioma, task: 'transcribe', chunk_length_s: 30, stride_length_s: 5 })
    self.postMessage({ texto: r.text.trim() })
  } catch (e) {
    modelo = null
    self.postMessage({ error: String(e?.message || e) })
  }
}
