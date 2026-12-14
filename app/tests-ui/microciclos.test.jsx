// Microciclos y RPE en pantalla (sql/44): crear, configurar un día, añadir sesión, registrar RPE (semáforo «sin umbrales») y que el analista solo ve la estructura.
import { describe, it, expect, beforeAll } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import * as db from '../src/db.js'
import { Microciclos } from '../src/Microciclos.jsx'

const sel = db.USUARIOS[3], analista = db.USUARIOS.find((u) => u.rol === 'Analista')

beforeAll(async () => { await db.abrirBD() })

describe('microciclos', () => {
  it('el seleccionador crea un microciclo, define un día, añade una sesión y registra RPE; sin umbrales el semáforo no inventa nada', async () => {
    render(<Microciclos uid={sel.id} sel="u18" />)
    fireEvent.change(await screen.findByLabelText('Nombre'), { target: { value: 'Concentración de octubre' } })
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-10-05' } })
    fireEvent.change(screen.getByLabelText(/^Hasta/), { target: { value: '2026-10-08' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear' }))
    const tipo = (await screen.findAllByLabelText(/^Tipo de día/))[0]
    expect(await screen.findAllByLabelText(/^Tipo de día/)).toHaveLength(4)                    // una tarjeta por día del microciclo
    fireEvent.change(tipo, { target: { value: 'entrenamiento' } })
    await waitFor(() => expect(screen.getAllByText(/◐ Entrenamiento/).length).toBe(1))
    fireEvent.change(screen.getAllByLabelText(/^Franja/)[0], { target: { value: 'manana' } })
    fireEvent.click(screen.getByRole('button', { name: 'Añadir' }))
    fireEvent.click(await screen.findByRole('button', { name: 'RPE' }))
    const rpe = (await screen.findAllByLabelText(/^RPE de /))[0]
    fireEvent.change(rpe, { target: { value: '7' } })
    fireEvent.click(rpe.closest('tr').querySelector('button'))
    await waitFor(() => expect(screen.getByText(/Sin umbrales \(RPE 7\)/)).toBeTruthy())     // valor visible, sin semáforo inventado
  })

  it('el analista ve la estructura del microciclo pero no las cargas ni el RPE', async () => {
    render(<Microciclos uid={analista.id} sel="u18" />)
    const combo = await screen.findByLabelText('Microciclo')
    await waitFor(() => expect(combo.querySelectorAll('option').length).toBeGreaterThan(1))
    fireEvent.change(combo, { target: { value: combo.querySelectorAll('option')[1].value } })
    await screen.findByText(/Tu rol ve la estructura del microciclo, no las cargas/)
    expect(screen.queryByRole('button', { name: 'RPE' })).toBeNull()
    await expect(db.rpeSesion(analista.id, '00000000-0000-0000-0000-000000000000')).rejects.toThrow(/sin permiso/)
  })
})
