// Gráficos con Chart.js (MIT). Solo se registran los componentes usados (barras y línea) para no engordar el paquete.
// Todos muestran n, fuente y periodo; distinguen «sin datos» de 0; llevan descripción para lectores de pantalla
// y una tabla alternativa con los mismos números.
import { useEffect, useRef } from 'react'
import { Chart, BarController, LineController, BarElement, LineElement, PointElement, CategoryScale, LinearScale, Tooltip } from 'chart.js'

Chart.register(BarController, LineController, BarElement, LineElement, PointElement, CategoryScale, LinearScale, Tooltip)
const COL = '#C8102E'
const tinta = () => getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() || '#14171F'
const rejilla = () => getComputedStyle(document.documentElement).getPropertyValue('--line').trim() || '#E7DDCB'

// Escribe el valor al final de cada barra (el valor exacto siempre visible, sin depender del tooltip).
const valoresEnBarras = {
  id: 'valoresEnBarras',
  afterDatasetsDraw(chart) {
    const { ctx } = chart, meta = chart.getDatasetMeta(0)
    ctx.save(); ctx.fillStyle = tinta(); ctx.font = '600 12px system-ui, sans-serif'; ctx.textBaseline = 'middle'
    meta.data.forEach((b, i) => ctx.fillText(String(chart.data.datasets[0].data[i]), b.x + 6, b.y))
    ctx.restore()
  },
}

function Lienzo({ config, alto, descripcion }) {
  const ref = useRef(null)
  useEffect(() => {
    const c = new Chart(ref.current, config)
    return () => c.destroy()
  }, [config])
  return <div style={{ position: 'relative', height: alto }}><canvas ref={ref} role="img" aria-label={descripcion} /></div>
}

export function Bloque({ titulo, fuente, periodo, n, children, ayuda }) {
  return (
    <section className="tarjeta bloque-dash" aria-label={titulo}>
      <h2 style={{ marginBottom: 2 }}>{titulo}</h2>
      <p className="muted" style={{ fontSize: 12, margin: '0 0 10px' }}>
        {ayuda && <>{ayuda} · </>}Fuente: {fuente}{periodo ? <> · Periodo: {periodo}</> : null}{n !== undefined ? <> · n = {n}</> : null}
      </p>
      {children}
    </section>)
}

export function SinDatos({ texto = 'Aún no hay datos registrados para calcular esto.' }) {
  return <p className="muted" style={{ margin: 0 }}>{texto}</p>
}

const Tabla = ({ cab, filas }) => (
  <details><summary className="muted" style={{ fontSize: 12 }}>Ver los datos en tabla</summary>
    <table><thead><tr>{cab.map((c) => <th key={c}>{c}</th>)}</tr></thead>
      <tbody>{filas.map((f, i) => <tr key={i} style={{ cursor: 'default' }}>{f.map((x, j) => <td key={j}>{x}</td>)}</tr>)}</tbody></table></details>)

// Barras horizontales. Con onClick, pulsar una barra (o su fila en la tabla alternativa) lleva a los registros que la forman.
export function Barras({ datos, total, onClick, descripcion }) {
  if (!datos.length || datos.every((d) => d.valor === 0)) return <SinDatos />
  const pct = (v) => (total ? Math.round((v / total) * 100) : null)
  const config = {
    type: 'bar',
    data: { labels: datos.map((d) => d.etiqueta), datasets: [{ data: datos.map((d) => d.valor), backgroundColor: datos.map((d) => d.color || COL), borderRadius: 4, barThickness: 16 }] },
    options: {
      indexAxis: 'y', responsive: true, maintainAspectRatio: false, animation: false, layout: { padding: { right: 36 } },
      scales: { x: { beginAtZero: true, ticks: { precision: 0, color: tinta() }, grid: { color: rejilla() } }, y: { ticks: { color: tinta() }, grid: { display: false } } },
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => `${c.parsed.x}${pct(c.parsed.x) !== null ? ` (${pct(c.parsed.x)} %)` : ''}` } } },
      onClick: (_e, els) => { if (onClick && els.length) onClick(datos[els[0].index]) },
      onHover: (e, els) => { e.native.target.style.cursor = onClick && els.length ? 'pointer' : 'default' },
    },
    plugins: [valoresEnBarras],
  }
  const key = JSON.stringify(datos.map((d) => [d.etiqueta, d.valor]))
  return (
    <>
      <Lienzo key={key} config={config} alto={datos.length * 28 + 44} descripcion={descripcion || `Gráfico de barras: ${datos.map((d) => `${d.etiqueta} ${d.valor}`).join(', ')}`} />
      <Tabla cab={['Categoría', 'Valor', '%']} filas={datos.map((d) => [
        onClick && d.valor > 0 ? <button className="b-fila" style={{ display: 'inline', padding: 0 }} onClick={() => onClick(d)}>{d.etiqueta}</button> : d.etiqueta,
        d.valor, pct(d.valor) !== null ? pct(d.valor) + ' %' : '—'])} />
    </>)
}

// Línea de evolución: eje Y desde 0, sin suavizar ni interpolar.
export function Linea({ puntos, alto = 170, descripcion }) {
  if (!puntos.length || puntos.every((p) => p.y === 0)) return <SinDatos texto="Sin observaciones registradas en este periodo." />
  const config = {
    type: 'line',
    data: { labels: puntos.map((p) => p.x), datasets: [{ data: puntos.map((p) => p.y), borderColor: COL, backgroundColor: COL, tension: 0, pointRadius: 3.5, borderWidth: 2.5 }] },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      scales: { y: { beginAtZero: true, ticks: { precision: 0, color: tinta() }, grid: { color: rejilla() } }, x: { ticks: { color: tinta(), maxRotation: 0, autoSkip: true, maxTicksLimit: 6 }, grid: { display: false } } },
      plugins: { legend: { display: false } },
    },
  }
  const key = JSON.stringify(puntos)
  return (
    <>
      <Lienzo key={key} config={config} alto={alto} descripcion={descripcion} />
      <Tabla cab={['Periodo', 'Valor']} filas={puntos.map((p) => [p.x, p.y])} />
    </>)
}

// Indicador: cifra grande, qué mide, y (opcional) botón para ir a los registros.
export function Indicador({ valor, etiqueta, mide, onClick }) {
  const cuerpo = <><b style={{ fontSize: 28, lineHeight: 1 }}>{valor}</b><span>{etiqueta}</span></>
  return onClick
    ? <button className="indicador" onClick={onClick} title={mide || 'Ver los registros'}>{cuerpo}</button>
    : <div className="indicador" title={mide}>{cuerpo}</div>
}
