// Panel por rol: cada rol ve lo suyo y nada más. Disponibilidad solo como estado; salud solo para sanitarios; coordinación ve el estado de las selecciones sin salud ni RPE.
import { describe, it, expect, beforeAll } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import * as db from '../src/db.js'
import { PanelRol } from '../src/PanelRol.jsx'
import App from '../src/App.jsx'

const sel = db.USUARIOS[3], fisio = db.USUARIOS.find((u) => u.rol === 'Fisioterapeuta'), analista = db.USUARIOS.find((u) => u.rol === 'Analista'), admin = db.USUARIOS.find((u) => u.rol === 'Administración')
const iso = (n) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
let jugador

beforeAll(async () => {
  await db.abrirBD()
  jugador = (await db.como(sel.id, (tx) => tx.query("select id from listar_jugadores('u18') limit 1"))).rows[0].id
  const mc = await db.crearMicrociclo(sel.id, 'u18', { nombre: 'Microciclo de prueba', desde: iso(-1), hasta: iso(2), objetivo: '' })
  await db.fijarDiaMicrociclo(sel.id, mc, iso(0), 'entrenamiento')
  await db.crearSesionMicrociclo(sel.id, 'u18', mc, { fecha: iso(0), franja: 'manana', minutos: 60, rpe_previsto: 5 })
  await db.registrarAutorizacionSalud(fisio.id, jugador, { firmante: 'Tutor Demo', relacion: 'madre_padre_tutor', disponibilidad: true, ia_externa: false, sha256: 'c'.repeat(64), firmada: '2026-09-01' })
  await db.registrarLesion(fisio.id, jugador, { zona: 'rodilla_der', fecha: iso(-3), tipo: 'sobrecarga', restriccion: 'parcial' })
})

describe('panel por rol', () => {
  it('seleccionador: microciclo en curso, carga prevista y disponibilidad solo como estado; no ve lesiones ni diagnóstico', async () => {
    render(<PanelRol uid={sel.id} usuario={sel} sel="u18" ir={() => {}} />)
    await screen.findByText('Microciclo de prueba', { exact: false })
    expect(await screen.findByText(/Hoy: ◐ Entrenamiento/)).toBeTruthy()
    expect(screen.getByText('Carga prevista hoy')).toBeTruthy()
    expect(await screen.findByText('◐ Limitados')).toBeTruthy()                          // la lesión se traduce solo a «limitado»
    expect(screen.queryByText(/Rodilla|sobrecarga|Lesiones y seguimiento/i)).toBeNull()   // sin zona, tipo ni sección de salud
    expect(screen.getByText(/umbrales del semáforo de RPE no están configurados/)).toBeTruthy()
  })

  it('fisioterapeuta: ve sus lesiones con la zona y los jugadores sin autorización; no ve la carga RPE', async () => {
    render(<PanelRol uid={fisio.id} usuario={fisio} sel="u18" ir={() => {}} />)
    expect(await screen.findByText('Lesiones y seguimiento')).toBeTruthy()
    expect(await screen.findByText(/Rodilla \(derecha\)/)).toBeTruthy()
    expect(screen.getByText(/Sin autorización vigente/)).toBeTruthy()
    expect(screen.queryByText('Carga prevista hoy')).toBeNull()                            // el RPE no es suyo
  })

  it('analista: solo estructura y accesos; ni disponibilidad ni salud ni cargas', async () => {
    render(<PanelRol uid={analista.id} usuario={analista} sel="u18" ir={() => {}} />)
    expect(await screen.findByText('Tu trabajo')).toBeTruthy()
    expect(screen.queryByText(/Disponibilidad del plantel|Lesiones y seguimiento|Carga prevista hoy/)).toBeNull()
  })

  it('administración: estado de las selecciones, sin salud ni RPE', async () => {
    render(<PanelRol uid={admin.id} usuario={admin} sel="u18" ir={() => {}} />)
    expect(await screen.findByText('Estado de las selecciones')).toBeTruthy()
    expect(await screen.findByText('Microciclo de prueba')).toBeTruthy()
    expect(screen.queryByText(/Lesiones|Rodilla|Carga prevista/)).toBeNull()
  })
})

describe('móvil', () => {
  it('la navegación inferior da acceso a lo habitual con una mano y marca la sección actual; la conexión se anuncia', async () => {
    window.location.hash = '#/panel'
    render(<App />)
    const nav = await screen.findByRole('navigation', { name: 'Accesos rápidos' })
    await waitFor(() => expect(nav.querySelectorAll('a').length).toBe(4))               // hoy, entreno, semana, panel
    expect(nav.querySelector('a[aria-current="page"]').getAttribute('href')).toBe('#/panel')
    expect(nav.querySelector('button[aria-label="Más secciones"]')).toBeTruthy()
    expect(document.body.textContent).toContain('● En línea')
  })
})
