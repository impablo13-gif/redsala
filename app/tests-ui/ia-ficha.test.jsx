// Clasificación con IA al subir: propuesta comprobada contra el texto; no se usa con documentos con jugadores, salud o confidenciales.
import { describe, it, expect, beforeAll } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import * as db from '../src/db.js'
import Documentos from '../src/Documentos.jsx'
import { registrarProveedorDePrueba } from '../src/ia.js'

const sel = db.USUARIOS[3], admin = db.USUARIOS.find((u) => u.rol === 'Administración')
const TEXTO = 'FEDERACIÓN DE PRUEBA DE FÚTBOL\nCircular número 3, temporada 2026/27\nMadrid, 10 de septiembre de 2026\nLos equipos juveniles deben inscribirse antes del 15 de octubre.'
const subir = (files) => fireEvent.change(screen.getByLabelText('Subir documentos', { selector: 'input' }), { target: { files } })
const tarjeta = async (nombre) => (await screen.findByRole('heading', { name: nombre })).closest('.tarjeta')

beforeAll(async () => { await db.abrirBD() })

describe('clasificación con IA al subir', () => {
  it('sin IA activada no aparece el botón', async () => {
    render(<Documentos uid={sel.id} usuario={sel} />)
    subir([new File([TEXTO], 'circular-sin-ia.txt')])
    const t = within(await tarjeta('circular-sin-ia.txt'))
    expect(t.queryByRole('button', { name: 'Proponer ficha con IA' })).toBeNull()
  })

  it('con IA: propone, comprueba contra el texto, rellena solo lo verificado y descarta lo inventado', async () => {
    await db.guardarConfigIA(admin.id, { activa: true, proveedor: 'ollama', modelo: 'modelo-ficha', url_local: 'http://localhost:11434', limite_diario: 20 })
    registrarProveedorDePrueba('ollama', () => ({ id: 'p', disponible: async () => true, generar: async () => JSON.stringify({
      entidad_emisora: 'Federación de Prueba de Fútbol', fecha_documento: '2026-09-10', temporada: '2026-27', ambito: 'nacional', tipo: 'Protocolo',
      pruebas: { entidad_emisora: 'FEDERACIÓN DE PRUEBA DE FÚTBOL', fecha_documento: 'Madrid, 10 de septiembre de 2026', temporada: 'temporada 2026/27', ambito: 'Los equipos juveniles', tipo: 'Texto que no existe en el documento' } }) }))
    render(<Documentos uid={sel.id} usuario={sel} />)
    subir([new File([TEXTO], 'circular-con-ia.txt')])
    const t = within(await tarjeta('circular-con-ia.txt'))
    fireEvent.click(await t.findByRole('button', { name: 'Proponer ficha con IA' }))
    expect((await t.findByRole('status')).textContent).toMatch(/comprobado en el texto/)
    expect(t.getByLabelText('Entidad emisora').value).toBe('Federación de Prueba de Fútbol')
    expect(t.getByLabelText('Fecha del documento').value).toBe('2026-09-10')
    expect(t.getByLabelText('Temporada').value).toBe('2026-27')
    expect(t.getByLabelText('Ámbito').value).toBe('nacional')
    expect(t.getByText(/Descartado: tipo/).textContent).toMatch(/no está literalmente/)         // el tipo con prueba falsa no se aplica
    const ops = await db.como(admin.id, (tx) => tx.query("select tipo, aceptada from ia_operacion where modelo = 'modelo-ficha'"))
    expect(ops.rows[0]).toMatchObject({ tipo: 'clasificacion', aceptada: true })
  })

  it('no se usa la IA con un documento que menciona jugadores por su nombre', async () => {
    const j = (await db.como(sel.id, (tx) => tx.query("select nombre, apellidos from listar_jugadores('u18') limit 1"))).rows[0]
    render(<Documentos uid={sel.id} usuario={sel} />)
    await new Promise((r) => setTimeout(r, 500))          // la lista de jugadores se carga al abrir la pantalla
    subir([new File([`Informe sobre ${j.nombre} ${j.apellidos}: buen cierre de espacios y lectura del juego.`], 'informe-con-jugador.txt')])
    const t = within(await tarjeta('informe-con-jugador.txt'))
    expect((await t.findByText(/La IA no se usa con este documento/)).textContent).toMatch(/menciona jugadores/)
    expect(t.queryByRole('button', { name: 'Proponer ficha con IA' })).toBeNull()
  })

  it('no se usa con un documento marcado como confidencial', async () => {
    render(<Documentos uid={sel.id} usuario={sel} />)
    subir([new File(['Texto normativo sin datos personales sobre la inscripción de equipos.'], 'doc-confidencial.txt')])
    const t = within(await tarjeta('doc-confidencial.txt'))
    await t.findByRole('button', { name: 'Proponer ficha con IA' })
    fireEvent.change(t.getByLabelText(/Confidencialidad/), { target: { value: 'confidencial' } })
    expect((await t.findByText(/La IA no se usa con este documento/)).textContent).toMatch(/confidencial/)
  })

  it('si el servidor local falla, lo dice y no rellena nada', async () => {
    registrarProveedorDePrueba('ollama', () => ({ id: 'p', disponible: async () => false, generar: async () => { throw new Error('servidor caído') } }))
    render(<Documentos uid={sel.id} usuario={sel} />)
    subir([new File(['Texto normativo diferente sin datos personales para este caso de error.'], 'doc-error.txt')])
    const t = within(await tarjeta('doc-error.txt'))
    fireEvent.click(await t.findByRole('button', { name: 'Proponer ficha con IA' }))
    expect((await t.findByRole('alert')).textContent).toMatch(/servidor caído/)
    expect(t.getByLabelText('Entidad emisora').value).toBe('')
  })
})
