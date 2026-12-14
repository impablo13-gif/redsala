import { describe, it, expect, beforeAll } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import * as db from '../src/db.js'
import Fuentes from '../src/Fuentes.jsx'

const sel = db.USUARIOS[3], admin = db.USUARIOS.find((u) => u.rol === 'Administración')
beforeAll(async () => { await db.abrirBD() })

describe('directorio de fuentes oficiales', () => {
  it('lista la RFEF y las 19 territoriales con enlaces externos seguros y fecha de comprobación', async () => {
    render(<Fuentes uid={sel.id} usuario={sel} />)
    await screen.findByText('Real Federación Española de Fútbol')
    expect(document.querySelectorAll('tbody tr').length).toBe(20)
    const enlaces = [...document.querySelectorAll('tbody a')]
    expect(enlaces.length).toBeGreaterThan(40)
    for (const a of enlaces) { expect(a.getAttribute('rel')).toBe('noopener noreferrer'); expect(a.getAttribute('href')).toMatch(/^https?:\/\//) }
    expect(document.body.textContent).toMatch(/Es un directorio, no un buscador en vivo/)
    expect(document.body.textContent).toMatch(/2026-11-21/)
  })

  it('filtra por tipo de enlace y por nombre; un tipo no localizado no aparece como inventado', async () => {
    render(<Fuentes uid={sel.id} usuario={sel} />)
    await screen.findByText('Real Federación Española de Fútbol')
    fireEvent.change(screen.getByLabelText('Buscar federación'), { target: { value: 'gallega' } })
    expect(document.querySelectorAll('tbody tr').length).toBe(1)
    fireEvent.change(screen.getByLabelText('Buscar federación'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('Con enlace de tipo'), { target: { value: 'licencias' } })
    expect(document.querySelectorAll('tbody tr').length).toBeLessThan(5)
    fireEvent.change(screen.getByLabelText('Buscar federación'), { target: { value: 'madrid' } })
    expect(screen.getByText('Ninguna fuente coincide.')).toBeTruthy()
  })

  it('solo administración ve el botón de nueva comprobación, y la registra', async () => {
    const { unmount } = render(<Fuentes uid={sel.id} usuario={sel} />)
    await screen.findByText('Real Federación Española de Fútbol')
    expect(screen.queryAllByRole('button', { name: 'Comprobada hoy' }).length).toBe(0)
    unmount()
    render(<Fuentes uid={admin.id} usuario={admin} />)
    const fila = (await screen.findByText('Real Federación Melillense de Fútbol')).closest('tr')
    fireEvent.click(within(fila).getByRole('button', { name: 'Comprobada hoy' }))
    await waitFor(() => expect(within(screen.getByText('Real Federación Melillense de Fútbol').closest('tr')).getByText(/Comprobación manual por administración/)).toBeTruthy())
  })
})
