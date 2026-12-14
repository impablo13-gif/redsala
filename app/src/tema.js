// Tema de la organización: colores configurables con contraste comprobado (WCAG, misma fórmula que la base de datos).
const canal = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4) }
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
export const esHex = (h) => /^#[0-9A-Fa-f]{6}$/.test(h || '')

// Contraste del color con el texto blanco (1 a 21).
export function contrasteBlanco(hex) {
  if (!esHex(hex)) return 0
  const [r, g, b] = rgb(hex)
  const y = 0.2126 * canal(r) + 0.7152 * canal(g) + 0.0722 * canal(b)
  return Math.round((1.05 / (y + 0.05)) * 100) / 100
}
export function oscurecer(hex, f = 0.825) {
  if (!esHex(hex)) return hex
  return '#' + rgb(hex).map((v) => Math.max(0, Math.round(v * f)).toString(16).padStart(2, '0')).join('').toUpperCase()
}
export const TIPOGRAFIAS = { sistema: ['Del sistema', 'system-ui,"Segoe UI Variable","SF Pro Text",sans-serif'], serif: ['Con serifa', 'Georgia,"Times New Roman",serif'], mono: ['Monoespaciada', 'ui-monospace,Consolas,"Courier New",monospace'], redondeada: ['Redondeada', '"Trebuchet MS","Segoe UI",system-ui,sans-serif'] }
export const DEFECTO = { nombre: 'RedSala', lema: null, color_principal: '#C8102E', color_acento: '#FFC400', modulos_ocultos: [], titulos: {}, personalizada: false, logo: null, tipografia: 'sistema' }

// Aplica la configuración al documento: variables CSS y título de la pestaña.
export function aplicarTema(cfg, doc = document) {
  const c = { ...DEFECTO, ...(cfg || {}) }
  const s = doc.documentElement.style
  s.setProperty('--marca-rojo', c.color_principal)
  s.setProperty('--marca-2', oscurecer(c.color_principal))
  s.setProperty('--acento', c.color_acento)
  s.setProperty('--fuente', (TIPOGRAFIAS[c.tipografia] || TIPOGRAFIAS.sistema)[1])
  doc.title = c.nombre
  return c
}
