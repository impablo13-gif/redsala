// Personalización en pantalla: logotipo y tipografía aplicados en la aplicación, y campos personalizados del jugador.
import { describe, it, expect, beforeAll } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import * as db from '../src/db.js'
import { Organizacion } from '../src/Posibilidades.jsx'
import { CamposJugador } from '../src/Campos.jsx'
import App from '../src/App.jsx'

const sel = db.USUARIOS[3], analista = db.USUARIOS.find((u) => u.rol === 'Analista'), admin = db.USUARIOS.find((u) => u.rol === 'Administración')
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 13, 73, 68, 65, 84, 120, 156, 99, 100, 96, 96, 96, 0, 0, 0, 5, 0, 1, 13, 10, 45, 180, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130])
let jugador

beforeAll(async () => {
  await db.abrirBD()
  jugador = (await db.como(sel.id, (tx) => tx.query("select id from listar_jugadores('u18') limit 1"))).rows[0].id
})

describe('logotipo y tipografía', () => {
  it('se sube un logotipo PNG, se rechaza un SVG, y la aplicación lo muestra junto con la tipografía elegida', async () => {
    render(<Organizacion uid={admin.id} usuario={admin} />)
    const subir = await screen.findByLabelText('Subir logotipo')
    fireEvent.change(subir, { target: { files: [new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' })] } })
    expect((await screen.findByRole('alert')).textContent).toMatch(/no SVG/)
    fireEvent.change(subir, { target: { files: [new File([PNG], 'logo.png', { type: 'image/png' })] } })
    await screen.findByAltText('Logotipo actual')
    fireEvent.change(screen.getByLabelText('Tipografía'), { target: { value: 'serif' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }))
    await screen.findByText(/Guardado\. Se aplica a todos/)
    const c = await db.configOrganizacion(sel.id)
    expect(c.logo).toMatch(/^data:image\/png;base64,/); expect(c.tipografia).toBe('serif')
  })

  it('aplicación completa: el logotipo sustituye a la marca de relleno y la tipografía se aplica', async () => {
    window.location.hash = '/hoy'
    const { container } = render(<App />)
    await waitFor(() => expect(container.querySelector('.marca img.logo-org')).not.toBeNull(), { timeout: 20000 })
    expect(container.querySelector('.marca svg')).toBeNull()
    expect(document.documentElement.style.getPropertyValue('--fuente')).toMatch(/Georgia/)
  })
})

describe('campos personalizados', () => {
  it('administración crea campos de varios tipos; quien edita al jugador los rellena', async () => {
    const campos = await import('../src/Campos.jsx')
    const { unmount } = render(<campos.CamposAdmin uid={admin.id} />)
    fireEvent.change(await screen.findByLabelText('Nombre del campo'), { target: { value: 'Criterio propio' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear campo' }))
    await screen.findByText('Criterio propio')
    fireEvent.change(screen.getByLabelText('Nombre del campo'), { target: { value: 'Perfil' } })
    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'lista' } })
    fireEvent.change(screen.getByLabelText(/Opciones/), { target: { value: 'Pívot, Ala, Cierre' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear campo' }))
    await screen.findByText('Pívot · Ala · Cierre')
    unmount()
    render(<CamposJugador uid={sel.id} j={{ id: jugador }} />)
    const caja = await screen.findByLabelText('Criterio propio')
    fireEvent.change(caja, { target: { value: 'Lee bien el cierre' } })
    fireEvent.change(screen.getByLabelText('Perfil'), { target: { value: 'Ala' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar campos' }))
    await screen.findByText('Campos personalizados guardados.')
    const campos2 = await db.listarCampos(sel.id)
    const vals = await db.valoresCampos(sel.id, jugador)
    expect(Object.values(vals).sort()).toEqual(['Ala', 'Lee bien el cierre'])
    expect(campos2.length).toBe(2)
  })

  it('quien no puede editar al jugador ve el campo pero no puede guardarlo', async () => {
    render(<CamposJugador uid={analista.id} j={{ id: jugador }} />)
    const caja = await screen.findByLabelText('Criterio propio')
    expect(caja.value).toBe('Lee bien el cierre')                       // lo ve
    fireEvent.change(caja, { target: { value: 'Intento del analista' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar campos' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/no permite editar/)
    expect(Object.values(await db.valoresCampos(sel.id, jugador))).toContain('Lee bien el cierre')
  })

  it('sin campos activos, el expediente no muestra nada', async () => {
    for (const c of await db.listarCampos(admin.id)) await db.cambiarCampo(admin.id, c.id, null, null, false)
    const { container } = render(<CamposJugador uid={sel.id} j={{ id: jugador }} />)
    await waitFor(() => expect(container.textContent).toBe(''))
  })
})
