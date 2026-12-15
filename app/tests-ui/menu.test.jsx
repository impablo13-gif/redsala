import { describe, it, expect } from 'vitest'
import { NAV, PIE, RUTAS } from '../src/rutas.jsx'

const entradas = NAV.flatMap(([, es]) => es)

describe('menú lateral', () => {
  it('cada sección aparece en una sola entrada', () => {
    expect([...entradas.flatMap(([, , ids]) => ids), PIE].sort()).toEqual(Object.keys(RUTAS).sort())
  })
  it('sin las secciones nacionales quedan 16 entradas, y ninguna empieza por un enlace externo', () => {
    expect(entradas.filter(([, , ids]) => ids.some((id) => RUTAS[id].ambito !== 'nacional'))).toHaveLength(16)
    expect(entradas.filter(([, , ids]) => RUTAS[ids[0]].externa)).toEqual([])
  })
})
