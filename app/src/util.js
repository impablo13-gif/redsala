// Utilidades comunes de la interfaz (antes estaban repetidas en varios ficheros).
export function descargar(contenido, nombre, tipo = 'text/plain;charset=utf-8') {
  const blob = contenido instanceof Blob ? contenido : new Blob([contenido], { type: tipo })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nombre; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
