// Entrenamiento en una pantalla: marcar asistencia, anotar RPE y que un ausente no admita RPE.
import { describe, it, expect, beforeAll } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import * as db from '../src/db.js'
import { Entreno } from '../src/Entreno.jsx'

const sel = db.USUARIOS[3]
let mia
beforeAll(async () => {
  await db.abrirBD()
  mia = await db.crearSesion(sel.id, { seleccion: 'u18', objetivo: 'Presión alta', duracion: 70 })
})

describe('entrenamiento de hoy', () => {
  it('se marca quién vino y su RPE sin salir de la pantalla', async () => {
    render(<Entreno uid={sel.id} sel="u18" ir={() => {}} />)
    await screen.findByRole('option', { name: /Presión alta/ })
    fireEvent.change(screen.getByLabelText('Sesión'), { target: { value: mia } })
    const grupo = (await screen.findAllByRole('group', { name: /^Asistencia de / }))[0]
    const fila = grupo.closest('li')
    fireEvent.click(within(grupo).getByRole('button', { name: /Vino/ }))
    await waitFor(() => expect(within(grupo).getByRole('button', { name: /Vino/ }).getAttribute('aria-pressed')).toBe('true'))
    const rpe = await waitFor(() => within(fila).getByLabelText(/^RPE de /))
    fireEvent.change(rpe, { target: { value: '6' } }); fireEvent.focusOut(rpe)
    await waitFor(async () => expect((await db.rpeSesion(sel.id, mia)).some((x) => x.rpe === 6 && x.minutos === 70)).toBe(true))
    fireEvent.click(within(grupo).getByRole('button', { name: /Faltó/ }))
    await waitFor(() => expect(within(fila).getByLabelText(/^RPE de /).disabled).toBe(true))
    const motivo = within(fila).getByLabelText(/^Motivo de /)
    fireEvent.change(motivo, { target: { value: 'Lesión de rodilla' } }); fireEvent.focusOut(motivo)       // sin filtro de salud
    await waitFor(async () => expect((await db.leerAsistencia(sel.id, mia)).some((x) => x.motivo === 'Lesión de rodilla')).toBe(true))
    fireEvent.click(within(grupo).getByRole('button', { name: /Vino/ }))
    await waitFor(async () => expect((await db.leerAsistencia(sel.id, mia)).every((x) => !x.motivo)).toBe(true))
  })
})
