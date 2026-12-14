// Preparación común de las pruebas de pantallas (jsdom): lo que el navegador real tiene y jsdom no.
import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
window.scrollTo = () => {}
window.matchMedia ||= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
globalThis.ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} }
HTMLCanvasElement.prototype.getContext = () => null            // Chart.js y la pizarra no dibujan en jsdom
URL.createObjectURL ||= () => 'blob:prueba'
URL.revokeObjectURL ||= () => {}
window.confirm = () => true
window.print = () => {}

afterEach(() => cleanup())
