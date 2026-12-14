// RedSala como aplicación de escritorio: sirve la versión compilada (`npm run build`) y la abre en Edge sin barra del navegador.
// Puerto fijo: los datos viven en el navegador ligados a esta dirección.
import { preview } from 'vite'
import { spawn } from 'node:child_process'

const url = 'http://localhost:8780/'
try {
  await preview({ preview: { port: 8780, strictPort: true } })
} catch (e) {
  // puerto ocupado: solo seguimos si lo que responde ahí es RedSala
  const html = await fetch(url).then((r) => r.text()).catch(() => '')
  if (!html.includes('<title>RedSala</title>')) throw e
}
if (!process.argv.includes('--sin-ventana')) spawn('cmd', ['/c', 'start', '', 'msedge', `--app=${url}`], { stdio: 'ignore' })
