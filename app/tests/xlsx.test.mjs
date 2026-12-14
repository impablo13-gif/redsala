import test from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { xlsxBlob } from '../src/exportar.js'

test('xlsx: estructura válida, números como números y textos peligrosos como texto', async () => {
  const blob = await xlsxBlob([{ nombre: 'Jugadores', filas: [['Nombre', 'Edad'], ['=CMD()', 17], ['A & B <x>', null]] }, { nombre: 'Otra/hoja?', filas: [['x']] }])
  const z = await JSZip.loadAsync(await blob.arrayBuffer())
  for (const f of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']) assert.ok(z.file(f), f)
  const s1 = await z.file('xl/worksheets/sheet1.xml').async('string')
  assert.match(s1, /<c r="B2"><v>17<\/v><\/c>/)                                  // número real
  assert.match(s1, /t="inlineStr"[^>]*><is><t[^>]*>=CMD\(\)<\/t>/)               // «=» como texto, no fórmula
  assert.match(s1, /A &amp; B &lt;x&gt;/)
  assert.doesNotMatch(s1, /<f>/)
  assert.match(await z.file('xl/workbook.xml').async('string'), /name="Otra hoja "/)   // caracteres no válidos en el nombre de hoja
})
