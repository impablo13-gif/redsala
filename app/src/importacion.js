// Importación masiva: expande ZIP y carpetas en una lista de archivos con su ruta original.
// Seguridad: nunca se ejecuta nada; se descartan rutas peligrosas, ZIP anidados, ejecutables, archivos ocultos y se acotan el número y el tamaño.
// Un archivo descartado aparece en «omitidos» con el motivo: no desaparece en silencio.
import JSZip from 'jszip'

export const LIMITES = { archivos: 200, bytesArchivo: 8_000_000, bytesTotal: 80_000_000 }
const EJECUTABLES = ['exe', 'dll', 'bat', 'cmd', 'com', 'msi', 'ps1', 'vbs', 'js', 'jar', 'sh', 'scr', 'lnk', 'apk', 'app', 'dmg', 'iso']
const ext = (n) => (n.includes('.') ? n.split('.').pop().toLowerCase() : '')

// Devuelve un motivo si la ruta no debe importarse, o null si es válida.
export function motivoDeDescarte(ruta) {
  const r = String(ruta || '')
  if (!r || r.endsWith('/')) return 'carpeta'
  if (/^([a-z]:)?[\\/]/i.test(r) || r.split(/[\\/]/).includes('..')) return 'ruta peligrosa'
  const partes = r.split(/[\\/]/), nombre = partes[partes.length - 1]
  if (partes.includes('__MACOSX') || nombre === '.DS_Store' || nombre === 'Thumbs.db' || nombre.startsWith('~$') || nombre.startsWith('.')) return 'archivo oculto o temporal'
  const e = ext(nombre)
  if (EJECUTABLES.includes(e)) return 'ejecutable o script: no se importa'
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(e)) return e === 'zip' ? 'ZIP anidado: sácalo y súbelo aparte' : 'formato comprimido no compatible'
  return null
}
const limpia = (ruta) => String(ruta).replace(/\\/g, '/').replace(/^\.\//, '')
const base = (ruta) => ruta.split('/').pop()

export async function expandirZip(file, lim = LIMITES) {
  const archivos = [], omitidos = []
  let total = 0
  const zip = await JSZip.loadAsync(await file.arrayBuffer())
  for (const nombre of Object.keys(zip.files).sort()) {
    const ent = zip.files[nombre]
    if (ent.dir) continue
    const ruta = limpia(nombre), m = motivoDeDescarte(ruta)
    if (m) { omitidos.push({ ruta, motivo: m }); continue }
    if (archivos.length >= lim.archivos) { omitidos.push({ ruta, motivo: `supera el máximo de ${lim.archivos} archivos` }); continue }
    const declarado = ent._data?.uncompressedSize
    if (declarado != null && declarado > lim.bytesArchivo) { omitidos.push({ ruta, motivo: 'archivo demasiado grande' }); continue }
    if (declarado != null && total + declarado > lim.bytesTotal) { omitidos.push({ ruta, motivo: 'se supera el tamaño total permitido' }); continue }
    const datos = await ent.async('uint8array')
    if (datos.length > lim.bytesArchivo) { omitidos.push({ ruta, motivo: 'archivo demasiado grande' }); continue }
    if (total + datos.length > lim.bytesTotal) { omitidos.push({ ruta, motivo: 'se supera el tamaño total permitido' }); continue }
    total += datos.length
    archivos.push({ file: new File([datos], base(ruta)), ruta })
  }
  return { archivos, omitidos, origen: file.name }
}

// Archivos elegidos con «seleccionar carpeta» (webkitRelativePath conserva la estructura).
export function desdeCarpeta(files, lim = LIMITES) {
  const archivos = [], omitidos = []
  let total = 0
  for (const f of files) {
    const ruta = limpia(f.webkitRelativePath || f.name), m = motivoDeDescarte(ruta)
    if (m) { omitidos.push({ ruta, motivo: m }); continue }
    if (f.size > lim.bytesArchivo) { omitidos.push({ ruta, motivo: 'archivo demasiado grande' }); continue }
    if (archivos.length >= lim.archivos) { omitidos.push({ ruta, motivo: `supera el máximo de ${lim.archivos} archivos` }); continue }
    if (total + f.size > lim.bytesTotal) { omitidos.push({ ruta, motivo: 'se supera el tamaño total permitido' }); continue }
    total += f.size
    archivos.push({ file: f, ruta })
  }
  return { archivos, omitidos }
}

// Punto único de entrada: acepta una mezcla de archivos sueltos, ZIP y carpetas.
export async function prepararEntrada(files, lim = LIMITES) {
  const todos = [...files], archivos = [], omitidos = []
  const sueltos = []
  for (const f of todos) {
    if (ext(f.name) === 'zip' && !f.webkitRelativePath) { const r = await expandirZip(f, lim); archivos.push(...r.archivos); omitidos.push(...r.omitidos) }
    else sueltos.push(f)
  }
  const c = desdeCarpeta(sueltos, lim)
  return { archivos: [...archivos, ...c.archivos], omitidos: [...omitidos, ...c.omitidos] }
}
