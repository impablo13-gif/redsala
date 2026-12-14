// Auditoría rápida de accesibilidad y rutas, para pegar en la consola del navegador con RedSala abierta.
// Uso:  await auditarRutas(['dash','base','mdj','creador'])
// Comprueba, en cada ruta: (1) controles de formulario sin nombre accesible, (2) botones y enlaces sin nombre, (3) contraste de texto (WCAG: 4,5:1; 3:1 en texto grande).
// Limitaciones: no detecta fondos con degradado/imagen (los da como falsos positivos: revisar a mano), ignora el contenido de <details> cerrados y no sustituye una prueba con lector de pantalla.
window.auditarRutas = async (rutas) => {
  const w = (ms) => new Promise((r) => setTimeout(r, ms))
  const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const parse = (s) => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(',').map((x) => parseFloat(x)); return { c: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 } }
  const bgDe = (el) => { let e = el; while (e) { const p = parse(getComputedStyle(e).backgroundColor); if (p && p.a > 0.9) return p.c; e = e.parentElement } return [255, 255, 255] }
  const res = {}
  for (const r of rutas) {
    location.hash = '/' + r; await w(3500)
    const fallos = []
    document.querySelectorAll('input:not([type=hidden]),select,textarea').forEach((el) => {
      const n = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || (el.id && document.querySelector('label[for="' + el.id + '"]')) || el.closest('label') || el.getAttribute('title')
      if (!n) fallos.push('sin etiqueta: ' + el.tagName + ' ' + (el.placeholder || el.type || ''))
    })
    document.querySelectorAll('button,a[href]').forEach((el) => { const t = (el.innerText || '').trim() || el.getAttribute('aria-label') || el.getAttribute('title'); if (!t && !el.closest('details:not([open])')) fallos.push('botón/enlace sin nombre: ' + el.outerHTML.slice(0, 60)) })
    const malos = new Map()
    const it = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    let n
    while ((n = it.nextNode())) {
      const t = n.textContent.trim(); if (!t) continue
      const el = n.parentElement; if (!el || el.closest('canvas,script,style,details:not([open]) :not(summary)')) continue
      const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none' || !el.getBoundingClientRect().width) continue
      const fg = parse(cs.color); if (!fg) continue
      const bg = bgDe(el), L1 = lum(fg.c), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)
      const grande = parseFloat(cs.fontSize) >= 24 || (parseFloat(cs.fontSize) >= 18.66 && parseInt(cs.fontWeight) >= 700)
      if (ratio < (grande ? 3 : 4.5)) { const k = (el.className || el.tagName) + ' | ' + cs.color + ' sobre rgb(' + bg + ')'; if (!malos.has(k)) malos.set(k, { ratio: ratio.toFixed(2), ej: t.slice(0, 30) }) }
    }
    res[r] = { controlesSinNombre: fallos.slice(0, 8), total: fallos.length, contrasteInsuficiente: [...malos.entries()].slice(0, 8).map(([k, v]) => k + ' → ' + v.ratio + ' ("' + v.ej + '")') }
  }
  return res
}
