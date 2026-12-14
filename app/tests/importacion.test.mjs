import test from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { expandirZip, desdeCarpeta, prepararEntrada, motivoDeDescarte } from '../src/importacion.js'
import { compararTextos } from '../src/diferencias.js'

const zipDe = async (entradas) => {
  const z = new JSZip()
  for (const [n, c] of Object.entries(entradas)) z.file(n, c)
  return new File([await z.generateAsync({ type: 'uint8array' })], 'paquete.zip')
}

test('ZIP: expande conservando la ruta y descarta con motivo lo peligroso, oculto, ejecutable y anidado', async () => {
  const f = await zipDe({
    'normativa/circular1.txt': 'uno', 'normativa/sub/circular2.txt': 'dos', '__MACOSX/x.txt': 'x', '.oculto.txt': 'x', 'programa.exe': 'MZ', 'script.ps1': 'x',
    'otro.zip': 'PK', 'normativa/~$temporal.docx': 'x',
  })
  const r = await expandirZip(f)
  assert.deepEqual(r.archivos.map((a) => a.ruta), ['normativa/circular1.txt', 'normativa/sub/circular2.txt'])
  assert.equal(await r.archivos[1].file.text(), 'dos'); assert.equal(r.archivos[1].file.name, 'circular2.txt')
  const m = Object.fromEntries(r.omitidos.map((o) => [o.ruta, o.motivo]))
  assert.match(m['programa.exe'], /ejecutable/); assert.match(m['script.ps1'], /ejecutable/); assert.match(m['otro.zip'], /ZIP anidado/)
  assert.match(m['__MACOSX/x.txt'], /oculto/); assert.match(m['.oculto.txt'], /oculto/); assert.match(m['normativa/~$temporal.docx'], /temporal/)
})

test('rutas peligrosas: absolutas y con «..» se rechazan', () => {
  for (const r of ['../fuera.txt', 'a/../../b.txt', '/etc/passwd', 'C:\\windows\\x.txt']) assert.equal(motivoDeDescarte(r), 'ruta peligrosa', r)
  assert.equal(motivoDeDescarte('carpeta/ok.pdf'), null)
})

test('límites: número de archivos, tamaño por archivo y tamaño total', async () => {
  const f = await zipDe({ 'a.txt': 'aaaa', 'b.txt': 'bbbb', 'c.txt': 'cccc', '0-grande.txt': 'x'.repeat(50) })
  const r = await expandirZip(f, { archivos: 2, bytesArchivo: 10, bytesTotal: 100 })
  assert.deepEqual(r.archivos.map((a) => a.ruta), ['a.txt', 'b.txt'])
  const o = Object.fromEntries(r.omitidos.map((x) => [x.ruta, x.motivo]))
  assert.match(o['c.txt'], /máximo de 2/); assert.match(o['0-grande.txt'], /demasiado grande/)
  const t = await expandirZip(await zipDe({ 'a.txt': 'aaaaaa', 'b.txt': 'bbbbbb' }), { archivos: 10, bytesArchivo: 10, bytesTotal: 8 })
  assert.equal(t.archivos.length, 1); assert.match(t.omitidos[0].motivo, /tamaño total/)
})

test('carpeta y mezcla: se conserva webkitRelativePath y se mezclan sueltos, carpeta y ZIP', async () => {
  const a = new File(['x'], 'a.txt'); Object.defineProperty(a, 'webkitRelativePath', { value: 'miCarpeta/sub/a.txt' })
  const b = new File(['MZ'], 'virus.exe'); Object.defineProperty(b, 'webkitRelativePath', { value: 'miCarpeta/virus.exe' })
  const c = desdeCarpeta([a, b])
  assert.deepEqual(c.archivos.map((x) => x.ruta), ['miCarpeta/sub/a.txt']); assert.match(c.omitidos[0].motivo, /ejecutable/)
  const suelto = new File(['s'], 'suelto.txt')
  const r = await prepararEntrada([suelto, await zipDe({ 'z/uno.txt': '1' })])
  assert.deepEqual(r.archivos.map((x) => x.ruta).sort(), ['suelto.txt', 'z/uno.txt'])
})

test('comparar textos: marca lo igual, lo quitado y lo añadido sin interpretar', () => {
  const r = compararTextos('Inscripción antes del 15 de octubre.\nMáximo doce jugadores.\nSin cambios.', 'Inscripción antes del 30 de octubre.\nMáximo doce jugadores.\nSin cambios.\nNueva disposición.')
  assert.equal(r.ok, true)
  assert.deepEqual([r.iguales, r.quitadas, r.anadidas], [2, 1, 2])
  assert.deepEqual(r.partes.filter((p) => p.t === '-').map((p) => p.texto), ['Inscripción antes del 15 de octubre.'])
  assert.deepEqual(compararTextos('igual', 'igual').partes, [{ t: '=', texto: 'igual' }])
  assert.equal(compararTextos('a\n'.repeat(3000), 'b').ok, false)
})
