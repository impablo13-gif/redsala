// Configuración de Gemini (administración): proxy propio, clave fuera de la aplicación, URL segura, solo administración y adaptador que comprueba el proxy de verdad.
import { describe, it, expect, beforeAll } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import * as db from '../src/db.js'
import { ConfigIA } from '../src/AsistenteIA.jsx'
import { crearGemini } from '../src/ia.js'

const admin = db.USUARIOS.find((u) => u.rol === 'Administración'), sel = db.USUARIOS[3]
beforeAll(async () => { await db.abrirBD() })

describe('configuración de Gemini', () => {
  it('al elegir Gemini avisa de que es un servicio externo y de que la clave no se escribe aquí; guarda proveedor, modelo y proxy', async () => {
    render(<ConfigIA uid={admin.id} />)
    fireEvent.change(await screen.findByLabelText('Proveedor'), { target: { value: 'gemini' } })
    expect(await screen.findByText(/Servicio externo\./)).toBeTruthy()
    expect(screen.getByText(/no se escribe aquí/)).toBeTruthy()
    expect(screen.queryByText(/OLLAMA_ORIGINS/)).toBeNull()                         // el recordatorio de Ollama no se mezcla
    expect(screen.queryByLabelText(/clave|key/i)).toBeNull()                         // no hay campo para la clave
    fireEvent.change(screen.getByLabelText('Modelo'), { target: { value: 'gemini-2.0-flash' } })
    fireEvent.change(screen.getByLabelText('Dirección del proxy de Gemini'), { target: { value: 'http://127.0.0.1:8787' } })
    fireEvent.click(screen.getByLabelText('Activar la IA'))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración de IA' }))
    await screen.findByText('Configuración de IA guardada.')
    const c = await db.configIA(admin.id)
    expect([c.proveedor, c.modelo, c.url_proxy, c.activa]).toEqual(['gemini', 'gemini-2.0-flash', 'http://127.0.0.1:8787', true])
  })

  it('rechaza un proxy sin https que no sea el propio equipo, y a quien no es administración', async () => {
    render(<ConfigIA uid={admin.id} />)
    fireEvent.change(await screen.findByLabelText('Dirección del proxy de Gemini'), { target: { value: 'http://inseguro.example' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración de IA' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/válido|check|enlace|https/i)
    expect((await db.configIA(admin.id)).url_proxy).toBe('http://127.0.0.1:8787')   // no cambió
    await expect(db.guardarConfigGemini(sel.id, { activa: true, modelo: 'x', url_proxy: 'https://proxy.example/ia' })).rejects.toThrow(/solo administración/)
  })
})

describe('adaptador de Gemini', () => {
  it('«disponible» exige que el proxy responda Y tenga clave; no basta con tener una URL', async () => {
    const f = (r) => crearGemini({ url: 'http://127.0.0.1:8787', modelo: 'm', fetchFn: async () => r })
    expect(await f({ ok: true, json: async () => ({ ok: true, clave: true }) }).disponible()).toBe(true)
    expect(await f({ ok: true, json: async () => ({ ok: true, clave: false }) }).disponible()).toBe(false)   // proxy sin GEMINI_API_KEY
    expect(await f({ ok: false, json: async () => ({}) }).disponible()).toBe(false)
    expect(await crearGemini({ url: 'http://127.0.0.1:8787', modelo: 'm', fetchFn: async () => { throw new Error('caído') } }).disponible()).toBe(false)
  })

  it('generar envía solo modelo y mensajes al proxy y devuelve el texto; un error del proxy no filtra detalles', async () => {
    const vistos = []
    const ok = crearGemini({ url: 'http://127.0.0.1:8787', modelo: 'gemini-2.0-flash', fetchFn: async (u, o) => { vistos.push([u, JSON.parse(o.body)]); return { ok: true, json: async () => ({ texto: '{"resumen":"hola"}' }) } } })
    expect(await ok.generar([{ role: 'user', content: 'x' }])).toBe('{"resumen":"hola"}')
    expect(Object.keys(vistos[0][1]).sort()).toEqual(['mensajes', 'modelo'])
    const mal = crearGemini({ url: 'http://127.0.0.1:8787', modelo: 'm', fetchFn: async () => ({ ok: false, status: 502, json: async () => ({ error: 'secreto interno' }) }) })
    await expect(mal.generar([{ role: 'user', content: 'x' }])).rejects.toThrow(/502/)
    await expect(mal.generar([{ role: 'user', content: 'x' }])).rejects.not.toThrow(/secreto/)
  })
})
