// Apunte rápido: barra de tarea en «Hoy» y ventana «＋ Apuntar» (un jugador / varias cosas).
import { describe, it, expect, beforeAll } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import * as db from '../src/db.js'
import { Hoy } from '../src/Paneles.jsx'
import App from '../src/App.jsx'

const sel = db.USUARIOS[3], desactivado = db.USUARIOS.find((u) => u.rol === 'Desactivado')
beforeAll(async () => { await db.abrirBD() })
const acuerdos = async (t) => (await db.listarAcuerdos(sel.id, 'u18')).filter((a) => a.titulo === t)

describe('apunte rápido', () => {
  it('la barra de «Hoy» crea un acuerdo con la fecha del texto y aparece en pendientes', async () => {
    render(<Hoy uid={sel.id} usuario={sel} sel="u18" ir={() => {}} />)
    fireEvent.change(await screen.findByLabelText('Apunta una tarea'), { target: { value: 'Tarea rápida de prueba mañana' } })
    fireEvent.click(screen.getByRole('button', { name: 'Añadir' }))
    await screen.findByRole('checkbox', { name: 'Marcar como hecho: Tarea rápida de prueba mañana' })
    const [a] = await acuerdos('Tarea rápida de prueba mañana')
    expect(a.vence).toBeTruthy()
    expect(a.responsable_id).toBe(sel.id)
    expect(screen.getByLabelText('Apunta una tarea').value).toBe('')
  })

  it('sin texto el botón está desactivado y un usuario sin permiso recibe aviso sin crear nada', async () => {
    render(<Hoy uid={desactivado.id} usuario={desactivado} sel="u18" ir={() => {}} />)
    const caja = await screen.findByLabelText('Apunta una tarea')
    expect(screen.getByRole('button', { name: 'Añadir' }).disabled).toBe(true)
    fireEvent.change(caja, { target: { value: 'Tarea que no debe existir' } })
    fireEvent.click(screen.getByRole('button', { name: 'Añadir' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/no puede crear tareas|permission|row-level/i)
    expect(await acuerdos('Tarea que no debe existir')).toEqual([])
  })

  it('«＋ Apuntar» abre la ventana, enseña las dos pestañas y guarda una tarea dictada o escrita', async () => {
    window.location.hash = '/hoy'
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /＋ Apuntar/ }, { timeout: 20000 }))
    const v = within(await screen.findByRole('dialog', { name: 'Apuntar' }))
    expect(v.getByRole('button', { name: 'Un jugador' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(v.getByRole('button', { name: 'Varias cosas / voz' }))
    fireEvent.change(v.getByLabelText('Texto'), { target: { value: 'Hay que pedir balones para el entreno.' } })
    fireEvent.click(v.getByRole('button', { name: 'Proponer anotaciones' }))
    expect(v.getByRole('checkbox', { name: /Guardar esta/ }).checked).toBe(true)
    fireEvent.click(v.getByRole('button', { name: 'Guardar 1 marcadas' }))
    await v.findByText('Guardado: 1.')
    expect((await acuerdos('Hay que pedir balones para el entreno')).length).toBe(1)
  })
})
