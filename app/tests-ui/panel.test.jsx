// Parámetros de procesos, panel personal en «Hoy» y aviso de sugerencias en la aplicación.
import { describe, it, expect, beforeAll } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import * as db from '../src/db.js'
import { Organizacion, Posibilidades, PanelPersonal } from '../src/Posibilidades.jsx'
import App from '../src/App.jsx'

const sel = db.USUARIOS[3], admin = db.USUARIOS.find((u) => u.rol === 'Administración')
beforeAll(async () => {
  await db.abrirBD()
  await db.como(sel.id, (tx) => tx.query("insert into convocatoria (seleccion_id,titulo,tipo,temporada_id) values ('u18','Borrador para el panel','definitiva',$1)", [db.TEMPORADA]))
})

describe('parámetros, panel y avisos', () => {
  it('administración cambia los días sin observar y las sugerencias los usan; fuera de rango se avisa', async () => {
    render(<Organizacion uid={admin.id} usuario={admin} />)
    const dias = await screen.findByLabelText(/Días sin observar a un jugador/)
    fireEvent.change(dias, { target: { value: '3' } })
    fireEvent.submit(screen.getByRole('button', { name: 'Guardar parámetros' }).closest('form'))      // salta la validación del navegador: la base de datos también rechaza
    expect((await screen.findAllByRole('alert')).some((a) => /fuera de rango/.test(a.textContent))).toBe(true)
    fireEvent.change(dias, { target: { value: '45' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar parámetros' }))
    await screen.findByText(/Parámetros guardados/)
    expect((await db.parametrosProcesos(sel.id)).dias_sin_observar).toBe(45)
    const s = (await db.sugerencias(sel.id, 'u18')).find((x) => x.tipo === 'sin_observar')
    expect(s.detalle).toMatch(/45 días/)
  })

  it('el usuario elige tarjetas y «Hoy» solo muestra las elegidas', async () => {
    const { container, unmount } = render(<PanelPersonal uid={sel.id} sel="u18" ir={() => {}} />)
    await new Promise((r) => setTimeout(r, 400))
    expect(container.textContent).toBe('')                                      // sin tarjetas elegidas: nada
    unmount()
    render(<Posibilidades uid={sel.id} usuario={sel} sel="u18" ir={() => {}} />)
    fireEvent.click(await screen.findByLabelText('Sugerencias pendientes'))
    await waitFor(async () => expect((await db.preferencias(sel.id)).widgets).toEqual(['sugerencias']))
    cleanupDom()
    const ir = []
    render(<PanelPersonal uid={sel.id} sel="u18" ir={(r) => ir.push(r)} />)
    const panel = await screen.findByRole('region', { name: 'Mi panel' })
    expect(within(panel).getByText('Sugerencias pendientes')).toBeTruthy()
    expect(within(panel).queryByText('Mis favoritos')).toBeNull()               // no elegida
    fireEvent.click(await within(panel).findByText('Convocatorias sin publicar'))
    expect(ir).toEqual(['conv'])
  })

  it('aplicación completa: «Hoy» muestra el panel y el aviso 🔔 cuenta las sugerencias pendientes', async () => {
    window.location.hash = '/hoy'
    const { container } = render(<App />)
    const aviso = await waitFor(() => { const a = container.querySelector('a[aria-label^="Sugerencias pendientes"]'); expect(a).not.toBeNull(); return a }, { timeout: 20000 })
    expect(Number(aviso.textContent.replace(/\D/g, ''))).toBeGreaterThan(0)
    await within(container).findByRole('region', { name: 'Mi panel' })
  })
})

function cleanupDom() { document.body.innerHTML = '' }
