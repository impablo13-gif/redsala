// Centro documental v2 en pantalla: ZIP y carpeta, fuente externa trazable, búsqueda con fragmentos, vigencia y comparador.
import { describe, it, expect, beforeAll } from 'vitest'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import JSZip from 'jszip'
import * as db from '../src/db.js'
import Documentos from '../src/Documentos.jsx'

const uid = db.USUARIOS[3].id
const usuario = db.USUARIOS[3]
beforeAll(async () => { await db.abrirBD() })

const zipDe = async (entradas) => {
  const z = new JSZip()
  for (const [n, c] of Object.entries(entradas)) z.file(n, c)
  return new File([await z.generateAsync({ type: 'uint8array' })], 'paquete.zip')
}
const subir = (etiqueta, files) => fireEvent.change(screen.getByLabelText(etiqueta, { selector: 'input' }), { target: { files } })

describe('centro documental v2', () => {
  it('ZIP: se expande, conserva la ruta y avisa de lo que no importa (ejecutable)', async () => {
    render(<Documentos uid={uid} usuario={usuario} />)
    subir('Subir documentos', [await zipDe({ 'normativa/circular-a.txt': 'La circular A regula la inscripción de equipos juveniles.', 'normativa/circular-b.txt': 'La circular B fija el calendario.', 'programa.exe': 'MZ' })])
    await screen.findByRole('heading', { name: 'circular-a.txt' })
    await screen.findByRole('heading', { name: 'circular-b.txt' })
    expect((await screen.findByRole('status')).textContent).toMatch(/programa\.exe.*ejecutable/)
    expect(document.body.textContent).toMatch(/Ruta original: normativa\/circular-a\.txt/)
  })

  it('fuente externa: no se aprueba sin enlace y fecha de consulta; luego se busca con fragmento y enlace', async () => {
    render(<Documentos uid={uid} usuario={usuario} />)
    subir('Subir documentos', [new File(['El reglamento externo establece que la inscripción de equipos cierra el 15 de octubre.'], 'externo.txt')])
    const tarjeta = (await screen.findByRole('heading', { name: 'externo.txt' })).closest('.tarjeta')
    const t = within(tarjeta)
    fireEvent.click(t.getByLabelText(/fuente externa/))
    const aprobar = t.getByRole('button', { name: 'Aprobar e incorporar' })
    expect(aprobar.disabled).toBe(true)
    fireEvent.change(t.getByLabelText(/Enlace de origen/), { target: { value: 'https://ejemplo.invalid/reglamento.pdf' } })
    expect(aprobar.disabled).toBe(true)
    fireEvent.change(t.getByLabelText(/Fecha en que se consultó/), { target: { value: '2026-11-21' } })
    expect(aprobar.disabled).toBe(false)
    fireEvent.click(aprobar)
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'externo.txt' })).toBeNull())
    fireEvent.change(screen.getByLabelText('Texto a buscar'), { target: { value: 'inscripciones equipos' } })
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }))
    const enlace = await screen.findByRole('link', { name: 'https://ejemplo.invalid/reglamento.pdf' })
    expect(enlace.closest('li').textContent).toMatch(/consultada el 2026-11-21/)
    expect(enlace.closest('li').querySelector('mark')).toBeTruthy()        // el término aparece marcado dentro de un fragmento literal
  })

  it('buscar algo que no existe: lo dice, no inventa', async () => {
    render(<Documentos uid={uid} usuario={usuario} />)
    fireEvent.change(await screen.findByLabelText('Texto a buscar'), { target: { value: 'zzzzqqqq' } })
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }))
    expect((await screen.findByText(/No hay documentos que coincidan/)).textContent).toMatch(/No se ha inventado nada/)
  })

  it('vigencia: la cambia una persona (no se deduce) y el comparador muestra diferencias literales sin interpretar', async () => {
    const a = await db.subirDocumento(uid, { nombre: 'reg-v1.txt', mime: 'text/plain', tamano: 10, sha: 'c1'.repeat(32), tipo: 'Protocolo', destino: 'x', contenido: 'Máximo doce jugadores.\nInscripción antes del 15 de octubre.', paginas: 1, original: new Uint8Array([1]) })
    await db.revisarDocumento(uid, a, 'aprobado', 'x', false)
    const b = await db.subirDocumento(uid, { nombre: 'reg-v2.txt', mime: 'text/plain', tamano: 10, sha: 'c2'.repeat(32), tipo: 'Protocolo', destino: 'x', contenido: 'Máximo doce jugadores.\nInscripción antes del 30 de octubre.', paginas: 1, original: new Uint8Array([2]), reemplaza: a })
    await db.revisarDocumento(uid, b, 'aprobado', 'x', false)
    render(<Documentos uid={uid} usuario={usuario} />)
    const sel = await screen.findByLabelText('Vigencia de reg-v1.txt')
    expect(sel.value).toBe('sin_comprobar')
    fireEvent.change(sel, { target: { value: 'sustituido' } })
    await waitFor(() => expect(screen.getByLabelText('Vigencia de reg-v1.txt').value).toBe('sustituido'))
    expect(screen.getByLabelText('Vigencia de reg-v2.txt').value).toBe('sin_comprobar')         // la versión nueva no pasa a «vigente» por sí sola
    fireEvent.change(screen.getByLabelText('Documento A'), { target: { value: a } })
    fireEvent.change(screen.getByLabelText('Documento B'), { target: { value: b } })
    fireEvent.click(screen.getByRole('button', { name: 'Comparar' }))
    await screen.findByText(/Son diferencias literales/)
    expect(document.body.textContent).toMatch(/Solo en A:\s*Inscripción antes del 15 de octubre/)
    expect(document.body.textContent).toMatch(/Solo en B:\s*Inscripción antes del 30 de octubre/)
  })
})
