// Organización (configuración), Centro de posibilidades (sugerencias por reglas) y su aplicación en la aplicación completa.
import { describe, it, expect, beforeAll } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import * as db from '../src/db.js'
import { Organizacion, Posibilidades } from '../src/Posibilidades.jsx'
import App from '../src/App.jsx'

const sel = db.USUARIOS[3]
const admin = db.USUARIOS.find((u) => u.rol === 'Administración')
beforeAll(async () => { await db.abrirBD() })

describe('organización y centro de posibilidades', () => {
  it('solo administración configura; el resto ve un aviso', async () => {
    render(<Organizacion uid={sel.id} usuario={sel} />)
    expect(await screen.findByText(/Solo administración configura/)).toBeTruthy()
  })

  it('administración guarda nombre, colores, secciones ocultas y títulos; un color con poco contraste bloquea el guardado', async () => {
    render(<Organizacion uid={admin.id} usuario={admin} />)
    const nombre = await screen.findByLabelText('Nombre de la organización')
    fireEvent.change(nombre, { target: { value: 'Organización de prueba' } })
    fireEvent.change(screen.getByLabelText('Color principal (hex)'), { target: { value: '#FFE066' } })
    expect(screen.getByRole('button', { name: 'Guardar configuración' }).disabled).toBe(true)
    expect(document.body.textContent).toMatch(/insuficiente/)
    fireEvent.change(screen.getByLabelText('Color principal (hex)'), { target: { value: '#1F4E79' } })
    expect(screen.getByRole('button', { name: 'Guardar configuración' }).disabled).toBe(false)
    fireEvent.click(screen.getByText(/Secciones visibles/))
    fireEvent.click(screen.getAllByLabelText(/Clips de vídeo/)[0])                       // ocultar «Clips de vídeo»
    expect(screen.getAllByLabelText(/Perfil y permisos/)[0].disabled).toBe(true)         // las protegidas no se pueden ocultar
    fireEvent.click(screen.getByText(/Nombres de las secciones/))
    fireEvent.change(screen.getByPlaceholderText('Convocatorias'), { target: { value: 'Listas de convocados' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }))
    await screen.findByText(/Guardado\. Se aplica a todos/)
    const c = await db.configOrganizacion(sel.id)
    expect([c.nombre, c.color_principal, c.personalizada]).toEqual(['Organización de prueba', '#1F4E79', true])
    expect(c.modulos_ocultos).toContain('clips'); expect(c.titulos.conv).toBe('Listas de convocados')
  })

  it('aplicación completa: usa el nombre y los colores, oculta la sección, renombra otra y muestra favoritos', async () => {
    window.location.hash = '/hoy'
    const { container } = render(<App />)
    await waitFor(() => expect(container.querySelector('.marca div').textContent).toMatch(/Organización de prueba/), { timeout: 20000 })
    expect(document.documentElement.style.getPropertyValue('--marca-rojo')).toBe('#1F4E79')
    expect(document.title).toBe('Organización de prueba')
    const lateral = container.querySelector('.lateral')
    expect(within(lateral).queryByText('Clips de vídeo')).toBeNull()               // oculta
    expect(within(lateral).getAllByText('Listas de convocados').length).toBeGreaterThan(0)   // renombrada
    fireEvent.click(screen.getByRole('button', { name: /Favorito/ }))               // favorito de «Hoy»
    await waitFor(() => expect(within(container.querySelector('.lateral')).getByText('Favoritos')).toBeTruthy())
    const prefs = await db.preferencias(db.USUARIOS[3].id)
    expect(prefs.favoritos).toEqual(['hoy'])
  })

  it('sugerencias: se muestran con recuentos, se descartan, se recuperan y no llevan nombres', async () => {
    const cid = await db.crearConvocatoria?.(sel.id, { seleccion: 'u18', titulo: 'Borrador para sugerencia', tipo: 'definitiva' }).catch(() => null)
    if (!cid) await db.como(sel.id, (tx) => tx.query("insert into convocatoria (seleccion_id,titulo,tipo,temporada_id) values ('u18','Borrador para sugerencia','definitiva',$1)", [db.TEMPORADA]))
    const ir = []
    render(<Posibilidades uid={sel.id} usuario={sel} sel="u18" ir={(r) => ir.push(r)} />)
    const li = (await screen.findByText('Convocatorias sin publicar')).closest('li')
    expect(li.textContent).toMatch(/en borrador/)
    expect(document.body.textContent).toMatch(/sin IA|no hay IA/)
    fireEvent.click(within(li).getByRole('button', { name: 'Abrir Convocatorias sin publicar' }))
    expect(ir).toEqual(['conv'])
    fireEvent.click(within(li).getByRole('button', { name: 'No es relevante' }))
    await waitFor(() => expect([...document.querySelectorAll('.tarjeta')].some((t) => /Convocatorias sin publicar/.test(t.textContent))).toBe(false))
    fireEvent.click(await screen.findByText(/Ocultas \(/))
    fireEvent.click(screen.getByRole('button', { name: 'Volver a mostrar' }))
    await waitFor(() => expect([...document.querySelectorAll('.tarjeta')].some((t) => /Convocatorias sin publicar/.test(t.textContent))).toBe(true))
    expect(document.body.textContent).not.toMatch(/Demo \d/)
  })

  it('catálogo por rol: el seleccionador ve propuestas suyas y no las de administración', async () => {
    render(<Posibilidades uid={sel.id} usuario={sel} sel="u18" ir={() => {}} />)
    await screen.findByText(/Qué puedes hacer según tu rol/)
    expect(screen.getByText('Dejar un traspaso de cargo para quien entre después')).toBeTruthy()
    expect(screen.queryByText(/Cambiar la identidad, las secciones y los nombres/)).toBeNull()
  })
})
