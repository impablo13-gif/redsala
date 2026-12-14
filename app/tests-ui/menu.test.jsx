import { describe, it, expect } from 'vitest'
import { NAV, RUTAS } from '../src/rutas.jsx'

describe('menú lateral', () => {
  it('cada sección aparece en una sola zona', () => {
    expect(NAV.flatMap(([, ids]) => ids).sort()).toEqual(Object.keys(RUTAS).sort())
  })
  it('sin las secciones nacionales quedan seis zonas', () => {
    expect(NAV.filter(([, ids]) => ids.some((id) => RUTAS[id].ambito !== 'nacional'))).toHaveLength(6)
  })
})
