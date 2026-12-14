// Salud en pantalla (sql/43): cuerpo SVG accesible y con lateralidad correcta; flujo autorización → lesión → revocación; el cuerpo técnico solo ve la disponibilidad.
import { describe, it, expect, beforeAll } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import * as db from '../src/db.js'
import { Salud, CuerpoSVG } from '../src/Salud.jsx'

const sel = db.USUARIOS[3], fisio = db.USUARIOS.find((u) => u.rol === 'Fisioterapeuta')
let jugador
const zonas = [
  { id: 'muslo_ant_der', region: 'muslo_ant', nombre: 'Muslo anterior (derecha)', lado: 'der', vistas: ['frontal'] },
  { id: 'muslo_ant_izq', region: 'muslo_ant', nombre: 'Muslo anterior (izquierda)', lado: 'izq', vistas: ['frontal'] },
  { id: 'muslo_post_izq', region: 'muslo_post', nombre: 'Muslo posterior (izquierda)', lado: 'izq', vistas: ['posterior'] },
]

beforeAll(async () => {
  await db.abrirBD()
  jugador = (await db.como(sel.id, (tx) => tx.query("select id from listar_jugadores('u18') limit 1"))).rows[0].id
})

describe('cuerpo SVG', () => {
  it('lateralidad: en vista frontal la derecha del jugador queda a la izquierda del espectador; cada región es un botón con texto y letra de estado', () => {
    const lesiones = [{ id: 'l1', zona_id: 'muslo_ant_izq', estado: 'activa' }]
    const elegidas = []
    render(<CuerpoSVG zonas={zonas} lesiones={lesiones} vista="frontal" seleccionada={null} onSelect={(z) => elegidas.push(z)} />)
    const der = screen.getByRole('button', { name: /Muslo anterior \(derecha\): sin registros/ }), izq = screen.getByRole('button', { name: /Muslo anterior \(izquierda\): 1 registro\(s\), Activa/ })
    expect(Number(der.querySelector('rect').getAttribute('x'))).toBeLessThan(100)
    expect(Number(izq.querySelector('rect').getAttribute('x'))).toBeGreaterThan(100)
    expect(izq.textContent).toContain('!')                                   // letra: el color no es el único indicador
    expect(screen.queryByRole('button', { name: /posterior/i })).toBeNull()   // solo las zonas de la vista
    fireEvent.keyDown(izq, { key: 'Enter' }); fireEvent.click(der)
    expect(elegidas).toEqual(['muslo_ant_izq', 'muslo_ant_der'])
  })
})

describe('pantalla de salud', () => {
  it('sin autorización se pide; con ella se registra una lesión en la zona elegida y se revoca', async () => {
    render(<Salud uid={fisio.id} sel="u18" />)
    const combo = await screen.findByLabelText('Jugador')
    await waitFor(() => expect(combo.querySelectorAll('option').length).toBeGreaterThan(1))
    fireEvent.change(combo, { target: { value: jugador } })
    await screen.findByText('Autorización firmada (obligatoria)')
    expect(screen.queryByText(/Elige una zona del cuerpo/)).toBeNull()        // sin autorización no hay cuerpo ni registro
    await db.registrarAutorizacionSalud(fisio.id, jugador, { firmante: 'Tutor Demo', relacion: 'madre_padre_tutor', disponibilidad: true, ia_externa: false, sha256: 'b'.repeat(64), firmada: '2026-09-01' })
    fireEvent.change(combo, { target: { value: '' } }); fireEvent.change(combo, { target: { value: jugador } })
    await screen.findByText('Elige una zona del cuerpo')
    fireEvent.click(screen.getByRole('tab', { name: 'Posterior' }))
    fireEvent.click(await screen.findByRole('button', { name: /Muslo posterior \(izquierda\): sin registros/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Registrar' }))
    await screen.findByRole('button', { name: /Muslo posterior \(izquierda\): 1 registro\(s\), Activa/ })
    expect(await screen.findByText('Muscular', { selector: 'strong' })).toBeTruthy()   // la tarjeta de la lesión (la opción del selector no cuenta)
    fireEvent.click(screen.getByRole('button', { name: 'Revocar' }))
    await screen.findByText('Autorización firmada (obligatoria)')           // revocada: vuelve a bloquear
    await expect(db.leerLesiones(fisio.id, jugador)).rejects.toThrow(/bloqueados/)
  })

  it('el seleccionador no ve salud: solo disponibilidad, y «sin datos» si el titular no la autorizó', async () => {
    render(<Salud uid={sel.id} sel="u18" />)
    const combo = await screen.findByLabelText('Jugador')
    await waitFor(() => expect(combo.querySelectorAll('option').length).toBeGreaterThan(1))
    fireEvent.change(combo, { target: { value: jugador } })
    await screen.findByText(/Solo el personal sanitario/)
    expect(await screen.findByText(/Sin datos \(sin autorización de disponibilidad\)/)).toBeTruthy()   // la autorización anterior está revocada
    expect(screen.queryByText(/Muscular/)).toBeNull()
    await expect(db.leerLesiones(sel.id, jugador)).rejects.toThrow(/sin permiso/)
  })
})
