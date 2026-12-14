// Cierra la evaluación del banco de calidad con el juicio de una persona.
//   node scripts/calidad-revisar.mjs <carpeta de resultados>
// Lee informe.json y revision-humana.tsv (columna «respalda (s/n)» rellenada), cuenta los falsos «confirmados» y aplica los umbrales.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { evaluar, informeMarkdown } from '../tests-ui/calidad-ia/informe.js'

const dir = process.argv[2]
if (!dir) { console.error('Uso: node scripts/calidad-revisar.mjs <carpeta de resultados>'); process.exit(2) }
const inf = JSON.parse(readFileSync(join(dir, 'informe.json'), 'utf8'))
const filas = readFileSync(join(dir, 'revision-humana.tsv'), 'utf8').split('\n').slice(1).filter((l) => l.trim())
let revisadas = 0, falsos = 0
const sinJuzgar = []
for (const l of filas) {
  const c = l.split('\t'), v = (c[6] || '').trim().toLowerCase()
  if (['s', 'si', 'sí'].includes(v)) revisadas++
  else if (['n', 'no'].includes(v)) { revisadas++; falsos++ }
  else sinJuzgar.push(c[0])
}
const e = evaluar({ modelo: inf.modelo, resultados: inf.resultados, umbrales: inf.umbrales, humana: { revisadas, falsos } })
const extra = { fallos: [`Revisión humana: ${revisadas} de ${filas.length} afirmaciones juzgadas; ${falsos} marcadas como NO respaldadas.${sinJuzgar.length ? ' Sin juzgar: ' + sinJuzgar.slice(0, 15).join(', ') + (sinJuzgar.length > 15 ? '…' : '') : ''}`] }
writeFileSync(join(dir, 'informe-final.md'), informeMarkdown(e, extra))
console.log(`Veredicto: ${e.veredicto}`)
for (const c of e.condiciones) console.log(`  [${c.estado}] ${c.texto} → ${c.valor} (n=${c.n})`)
console.log(`Informe: ${join(dir, 'informe-final.md')}`)
process.exit(e.veredicto === 'NO APTO' ? 1 : 0)
