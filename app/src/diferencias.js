// Comparación de dos textos extraídos de documentos (p. ej. dos versiones). Solo diferencias literales, sin interpretar:
// que una frase cambie no dice si la norma es otra ni cuál prevalece; eso lo valora una persona.
const MAX = 2500

const trocear = (t) => {
  const lineas = String(t || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  // Si el texto viene en párrafos muy largos (PDF), se divide además por frases para que la diferencia sea legible.
  return lineas.flatMap((l) => (l.length > 400 ? l.split(/(?<=[.;:!?])\s+/).filter(Boolean) : [l]))
}

export function compararTextos(a, b) {
  const x = trocear(a), y = trocear(b)
  if (x.length > MAX || y.length > MAX) return { ok: false, motivo: `Los textos son demasiado largos para compararlos aquí (más de ${MAX} líneas o frases). Divide los documentos.` }
  const n = x.length, m = y.length
  const t = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = x[i] === y[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1])
  const partes = []
  let i = 0, j = 0
  while (i < n && j < m) {
    if (x[i] === y[j]) { partes.push({ t: '=', texto: x[i] }); i++; j++ }
    else if (t[i + 1][j] >= t[i][j + 1]) { partes.push({ t: '-', texto: x[i] }); i++ }
    else { partes.push({ t: '+', texto: y[j] }); j++ }
  }
  while (i < n) partes.push({ t: '-', texto: x[i++] })
  while (j < m) partes.push({ t: '+', texto: y[j++] })
  const cuenta = (s) => partes.filter((p) => p.t === s).length
  return { ok: true, partes, iguales: cuenta('='), quitadas: cuenta('-'), anadidas: cuenta('+') }
}
