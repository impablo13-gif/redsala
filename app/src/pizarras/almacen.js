// Almacén local (IndexedDB) de los documentos de pizarras. Mientras la aplicación no esté conectada a la base de datos,
// las pizarras viven SOLO en este navegador: si el navegador borra sus datos, se pierden (por eso existe Exportar/Importar).
// Las pizarras no deben contener nombres de jugadores: usa dorsales o funciones (portero, cierre, ala, pívot).
const NOMBRE = 'fiogal-pizarras', ALMACEN = 'documentos'

function abrir() {
  return new Promise((ok, ko) => {
    const r = indexedDB.open(NOMBRE, 1)
    r.onupgradeneeded = () => r.result.createObjectStore(ALMACEN, { keyPath: 'id' })
    r.onsuccess = () => ok(r.result)
    r.onerror = () => ko(r.error)
  })
}
const tx = async (modo, fn) => {
  const db = await abrir()
  return new Promise((ok, ko) => {
    const t = db.transaction(ALMACEN, modo), s = t.objectStore(ALMACEN), q = fn(s)
    t.oncomplete = () => { db.close(); ok(q && 'result' in q ? q.result : undefined) }
    t.onerror = () => { db.close(); ko(t.error) }
  })
}
export const listar = () => tx('readonly', (s) => s.getAll())
export const guardar = (doc) => tx('readwrite', (s) => s.put(doc))
export const borrar = (id) => tx('readwrite', (s) => s.delete(id))

export function exportarJSON(doc) {
  const blob = new Blob([JSON.stringify({ formato: 'fiogal-pizarras', version: 1, documento: doc })], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = (String(doc.name || 'pizarras').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'pizarras') + '.fiogal-pizarras.json'
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}
export async function leerJSON(file) {
  const j = JSON.parse(await file.text())
  if (j?.formato !== 'fiogal-pizarras' || !j.documento) throw new Error('No es un archivo de pizarras válido')
  return j.documento
}
