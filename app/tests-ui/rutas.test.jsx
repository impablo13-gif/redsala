// Prueba de humo: todas las pantallas de la aplicación se abren con su usuario y cargan sin error, sobre la base real (PGlite en memoria)
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, waitFor } from '@testing-library/react'
import { RUTAS } from '../src/rutas.jsx'
import { USUARIOS } from '../src/db.js'

const admin = USUARIOS.find((u) => u.rol === 'Administración')
const seleccionador = USUARIOS[3]
// Pantallas que dibujan en canvas/WebGL (pizarras 2D y 3D): jsdom no puede; se comprueban en el navegador.
const SALTAR = { pizarras: 'dibuja en canvas/WebGL', creador: 'se comprueba en el navegador (usa pizarra)' }
const RUIDO = /Not implemented|Failed to create chart|act\(/i

afterEach(() => vi.restoreAllMocks())

describe('rutas', () => {
  for (const [id, def] of Object.entries(RUTAS)) {
    if (!def.comp) continue
    const prueba = SALTAR[id] ? it.skip : it
    prueba(`${id} · ${def.titulo}`, async () => {
      const errores = []
      vi.spyOn(console, 'error').mockImplementation((...a) => { const t = a.map(String).join(' '); if (!RUIDO.test(t)) errores.push(t.slice(0, 300)) })
      const usuario = def.ambito === 'nacional' ? admin : seleccionador
      const Pantalla = def.comp
      const { container } = render(<Pantalla uid={usuario.id} usuario={usuario} sel={usuario.sel || 'u18'} setSel={() => {}} ir={() => {}} />)
      await waitFor(() => expect(container.querySelector('h1, h2')).not.toBeNull(), { timeout: 60000 })
      await waitFor(() => expect(container.textContent).not.toMatch(/Cargando/), { timeout: 30000 })
      const alertas = [...container.querySelectorAll('[role=alert]')].map((a) => a.textContent.slice(0, 200))
      expect(alertas, 'avisos de error en pantalla').toEqual([])
      expect(errores, 'errores de consola').toEqual([])
    })
  }
})
