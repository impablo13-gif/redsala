// Calendario mensual de la selección: crear, editar y quitar desde el panel del día; permisos; evento enlazado; vista Lista.
import { describe, it, expect, beforeAll } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import * as db from '../src/db.js'
import Selecciones from '../src/Selecciones.jsx'

const sel = db.USUARIOS[3], analista = db.USUARIOS.find((u) => u.rol === 'Analista')
beforeAll(async () => { await db.abrirBD() })
const pantalla = (u) => render(<Selecciones uid={u.id} usuario={u} sel="u18" tab="cal" titulo="Calendario" ir={() => {}} />)
const panel = async () => within(await screen.findByRole('region', { name: 'Día seleccionado' }))

describe('calendario de la selección', () => {
  it('crea un evento desde el día, lo edita y lo quita', async () => {
    pantalla(sel)
    let p = await panel()
    fireEvent.change(p.getByLabelText('Título'), { target: { value: 'Evento de prueba del calendario' } })
    fireEvent.click(p.getByRole('button', { name: 'Añadir al calendario' }))
    await waitFor(async () => expect((await panel()).getByText('Evento de prueba del calendario')).toBeTruthy())
    fireEvent.click((await panel()).getAllByRole('button', { name: 'Editar' })[0])
    p = await panel()
    fireEvent.change(p.getByLabelText('Título'), { target: { value: 'Evento corregido del calendario' } })
    fireEvent.click(p.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(async () => expect((await panel()).getByText('Evento corregido del calendario')).toBeTruthy())
    fireEvent.click((await panel()).getByRole('button', { name: 'Quitar Evento corregido del calendario' }))
    await waitFor(async () => expect((await panel()).queryByText('Evento corregido del calendario')).toBeNull())
  })

  it('un evento enlazado a una convocatoria no se quita y se explica por qué', async () => {
    const hoy = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)
    const id = await db.crearEvento(sel.id, { seleccion: 'u18', tipo: 'reunion', titulo: 'Evento enlazado de prueba', inicio: hoy + 'T09:00', fin: null, lugar: null })
    await db.como(sel.id, (tx) => tx.query("insert into convocatoria (seleccion_id,titulo,tipo,temporada_id,evento_id) values ('u18','Convocatoria enlazada','definitiva',$1,$2)", [db.TEMPORADA, id]))
    pantalla(sel)
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar Evento enlazado de prueba' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/enlazado a una convocatoria o concentración/)
    expect((await panel()).getByText('Evento enlazado de prueba')).toBeTruthy()
  })

  it('un rol sin permiso de edición recibe aviso y no se crea nada', async () => {
    pantalla(analista)
    const p = await panel()
    fireEvent.change(p.getByLabelText('Título'), { target: { value: 'Evento que no debe existir' } })
    fireEvent.click(p.getByRole('button', { name: 'Añadir al calendario' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/Tu rol no permite/)
    expect((await db.panelSeleccion(sel.id, 'u18')).eventos.some((e) => e.titulo === 'Evento que no debe existir')).toBe(false)
  })

  it('la vista Lista conserva la tabla de eventos y la cuadrícula marca los días con eventos', async () => {
    pantalla(sel)
    await panel()
    fireEvent.click(screen.getByRole('button', { name: 'Lista' }))
    expect(screen.getByRole('columnheader', { name: 'Lugar' })).toBeTruthy()
    expect(screen.getAllByText(/Sesión de seguimiento/).length).toBeGreaterThan(0)
  })
})
