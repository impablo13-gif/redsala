// Pantallas de la capa de IA: estado sin IA, marcar apto, preguntar con citas verificadas, resumir y configurar.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import * as db from '../src/db.js'
import Documentos from '../src/Documentos.jsx'
import { ConfigIA } from '../src/AsistenteIA.jsx'
import { registrarProveedorDePrueba } from '../src/ia.js'

const sel = db.USUARIOS[3], admin = db.USUARIOS.find((u) => u.rol === 'Administración')
let doc
beforeAll(async () => {
  await db.abrirBD()
  doc = await db.subirDocumento(sel.id, { nombre: 'normativa-ia.txt', mime: 'text/plain', tamano: 10, sha: 'e1'.repeat(32), tipo: 'Protocolo', destino: 'x', contenido: 'El reglamento establece que cada equipo puede inscribir un máximo de doce jugadores en la lista.', paginas: 1, original: new Uint8Array([1]), sel: 'u18' })
  await db.revisarDocumento(sel.id, doc, 'aprobado', 'x', false)
})

describe('IA en pantalla', () => {
  it('con la IA desactivada lo dice y no ofrece preguntar', async () => {
    render(<Documentos uid={sel.id} usuario={sel} />)
    expect((await screen.findByText(/La IA está desactivada/)).textContent).toMatch(/No se envía nada/)
    expect(screen.queryByLabelText('Pregunta para la IA')).toBeNull()
  })

  it('marcar un documento como apto pide confirmación expresa; sin confirmar no se marca', async () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValueOnce(false)
    render(<Documentos uid={sel.id} usuario={sel} />)
    const caja = await screen.findByLabelText('Apto para IA: normativa-ia.txt')
    fireEvent.click(caja)
    expect(confirmar).toHaveBeenCalled()
    expect((await db.listarDocumentos(sel.id)).find((d) => d.id === doc).apto_ia).toBe(false)
    confirmar.mockReturnValueOnce(true)
    fireEvent.click(screen.getByLabelText('Apto para IA: normativa-ia.txt'))
    await waitFor(async () => expect((await db.listarDocumentos(sel.id)).find((d) => d.id === doc).apto_ia).toBe(true))
    expect(await screen.findByRole('button', { name: 'Resumir normativa-ia.txt' })).toBeTruthy()
  })

  it('administración configura la IA local; con ella activa se pregunta y se muestran confirmado y no verificado', async () => {
    const { unmount } = render(<ConfigIA uid={admin.id} />)
    fireEvent.click(await screen.findByLabelText('Activar la IA'))
    fireEvent.change(screen.getByLabelText('Proveedor'), { target: { value: 'ollama' } })
    fireEvent.change(screen.getByLabelText('Modelo'), { target: { value: 'modelo-pantalla' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración de IA' }))
    await screen.findByText('Configuración de IA guardada.')
    unmount()
    registrarProveedorDePrueba('ollama', () => ({ id: 'p', disponible: async () => true, generar: async () => JSON.stringify({ sin_informacion: false, afirmaciones: [
      { texto: 'Cada equipo puede inscribir doce jugadores', citas: [{ fragmento: 1, cita: 'puede inscribir un máximo de doce jugadores' }] },
      { texto: 'Se pueden inscribir veinte jugadores', citas: [{ fragmento: 1, cita: 'puede inscribir un máximo de veinte jugadores' }] }] }) }))
    render(<Documentos uid={sel.id} usuario={sel} />)
    fireEvent.change(await screen.findByLabelText('Pregunta para la IA'), { target: { value: 'máximo de jugadores por equipo' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preguntar' }))
    const conf = await screen.findByText('Confirmado en la fuente')
    const bloque = conf.parentElement
    expect(within(bloque).getByText('Cada equipo puede inscribir doce jugadores')).toBeTruthy()
    expect(bloque.textContent).toMatch(/normativa-ia\.txt v1/)
    fireEvent.click(within(bloque).getByText(/No verificado \(1\)/))
    expect(bloque.textContent).toMatch(/Se pueden inscribir veinte jugadores/)
    expect(bloque.textContent).toMatch(/Compruébalo siempre en el documento original/)
  })

  it('resumir un documento apto muestra el resumen con sus citas', async () => {
    registrarProveedorDePrueba('ollama', () => ({ id: 'p', disponible: async () => true, generar: async () => JSON.stringify({ sin_informacion: false, afirmaciones: [{ texto: 'Máximo de doce jugadores', citas: [{ fragmento: 1, cita: 'un máximo de doce jugadores en la lista' }] }] }) }))
    render(<Documentos uid={sel.id} usuario={sel} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Resumir normativa-ia.txt' }))
    const region = await screen.findByRole('region', { name: 'Resumen de normativa-ia.txt' })
    await within(region).findByText('Máximo de doce jugadores')
  })

  it('una pregunta sin documentos que encajen responde que no hay información', async () => {
    render(<Documentos uid={sel.id} usuario={sel} />)
    fireEvent.change(await screen.findByLabelText('Pregunta para la IA'), { target: { value: 'zzzzqqqq inexistente' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preguntar' }))
    expect((await screen.findByText(/No hay información suficiente/)).closest('.aviso').textContent).toMatch(/No se ha consultado al modelo/)
  })
})
