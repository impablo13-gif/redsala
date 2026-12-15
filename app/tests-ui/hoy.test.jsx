// «Hoy» como bandeja: líneas de «¿Qué hago hoy?», pendientes con acuerdos que se marcan como hechos y roles sin acceso a todo.
import { describe, it, expect, beforeAll } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import * as db from '../src/db.js'
import { Hoy } from '../src/Paneles.jsx'

const sel = db.USUARIOS[3], fisio = db.USUARIOS.find((u) => u.rol === 'Fisioterapeuta')
const ayer = new Date(Date.now() - 86400000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)

beforeAll(async () => {
  await db.abrirBD()
  await db.crearAcuerdo(sel.id, { seleccion: 'u18', titulo: 'Acuerdo de prueba vencido', responsable_id: sel.id, vence: ayer })
})

describe('Hoy', () => {
  it('muestra qué hacer, agrupa lo vencido y marca un acuerdo como hecho', async () => {
    render(<Hoy uid={sel.id} usuario={sel} sel="u18" ir={() => {}} />)
    const que = await screen.findByRole('region', { name: '¿Qué hago hoy?' })
    await waitFor(() => expect(within(que).getByText(/acuerdo vence hoy o ya venció|acuerdos vencen hoy o ya vencieron/)).toBeTruthy())
    const pend = screen.getByRole('region', { name: 'Pendientes' })
    expect(within(pend).getByText(/Vencidas · /)).toBeTruthy()
    fireEvent.click(within(pend).getByRole('checkbox', { name: 'Marcar como hecho: Acuerdo de prueba vencido' }))
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Marcar como hecho: Acuerdo de prueba vencido' })).toBeNull())
    expect((await db.listarAcuerdos(sel.id, 'u18')).find((a) => a.titulo === 'Acuerdo de prueba vencido').estado).toBe('hecho')
  })

  it('posponer un acuerdo vencido lo pasa a mañana y lo saca de «Vencidas»', async () => {
    await db.crearAcuerdo(sel.id, { seleccion: 'u18', titulo: 'Acuerdo a posponer', responsable_id: sel.id, vence: ayer })
    render(<Hoy uid={sel.id} usuario={sel} sel="u18" ir={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Posponer un día: Acuerdo a posponer' }))
    const manana = new Date(Date.now() + 86400000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)
    await waitFor(async () => expect((await db.listarAcuerdos(sel.id, 'u18')).find((a) => a.titulo === 'Acuerdo a posponer').vence.slice(0, 10)).toBe(manana))
  })

  it('un rol sanitario abre la pantalla sin errores aunque no pueda leer alguna fuente', async () => {
    const { container } = render(<Hoy uid={fisio.id} usuario={fisio} sel="u18" ir={() => {}} />)
    await screen.findByRole('region', { name: '¿Qué hago hoy?' })
    expect(screen.getByRole('region', { name: 'Pendientes' })).toBeTruthy()
    expect(container.querySelector('[role=alert]')).toBeNull()
  })

  it('los botones de las líneas y de las cifras llevan a su pantalla', async () => {
    const ir = []
    render(<Hoy uid={sel.id} usuario={sel} sel="u18" ir={(r) => ir.push(r)} />)
    fireEvent.click(await screen.findByRole('button', { name: /jugadores/ }))
    expect(ir).toEqual(['jug'])
  })
})
