// Transcripción en el propio equipo: el audio se decodifica aquí y se pasa al hilo de Whisper. No sale a ningún servicio.
const MAX_SEGUNDOS = 300

let hilo = null
export async function transcribir(blob, idioma) {
  const ctx = new AudioContext({ sampleRate: 16000 })
  let audio
  try {
    const b = await ctx.decodeAudioData(await blob.arrayBuffer())
    if (b.duration > MAX_SEGUNDOS) throw new Error('El audio es demasiado largo (máximo 5 minutos).')
    audio = b.getChannelData(0).slice()
    if (b.numberOfChannels > 1) { const c = b.getChannelData(1); for (let i = 0; i < audio.length; i++) audio[i] = (audio[i] + c[i]) / 2 }
  } catch (e) {
    if (/demasiado largo/.test(e.message)) throw e
    throw new Error('Este navegador no puede leer ese formato de audio.')
  } finally { ctx.close() }
  hilo ||= new Worker(new URL('./transcribir.worker.js', import.meta.url), { type: 'module' })
  return new Promise((ok, ko) => {
    hilo.onmessage = ({ data }) => data.error ? ko(new Error('No se pudo transcribir: ' + data.error)) : ok(data.texto)
    hilo.onerror = () => { hilo.terminate(); hilo = null; ko(new Error('No se pudo arrancar la transcripción en este dispositivo.')) }
    hilo.postMessage({ audio, idioma, base: new URL('./', document.baseURI).href }, [audio.buffer])
  })
}
