// Ayudas sin interfaz para la pista, el alta por lista y la importación desde Toma de Datos.
import { partirCSV } from './csv.js'

export const ETIQUETAS = ['Técnica', 'Táctica', 'Decisión', 'Actitud', 'Equipo']
export const hoy = () => new Date().toLocaleDateString('sv')
export const reloj = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

const norm = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()
const ALIAS = { nombre: 'nombre', apellidos: 'apellidos', apellido: 'apellidos', nacimiento: 'nacimiento', 'fecha de nacimiento': 'nacimiento', 'fecha nacimiento': 'nacimiento', club: 'club', posicion: 'posicion', demarcacion: 'posicion', dorsal: 'dorsal' }

function fechaISO(v) {
  const t = String(v ?? '').trim()
  let m
  if ((m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) return valida(m[1], m[2], m[3])
  if ((m = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/))) return valida(m[3], m[2], m[1])
  if (/^\d{5}$/.test(t)) return new Date(Date.UTC(1899, 11, 30) + Number(t) * 864e5).toISOString().slice(0, 10)   // número de serie de Excel
  return null
}
function valida(a, m, d) {
  const iso = `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  const f = new Date(iso + 'T00:00:00Z')
  return !Number.isNaN(f.getTime()) && f.toISOString().startsWith(iso) ? iso : null
}

// filas: matriz de celdas (la primera es la cabecera). existentes: jugadores ya visibles, para avisar de duplicados.
export function analizarJugadores(filas, existentes = []) {
  const cab = (filas[0] || []).map((h) => ALIAS[norm(h)])
  const faltan = ['nombre', 'apellidos', 'nacimiento'].filter((k) => !cab.includes(k))
  if (faltan.length) throw new Error('Faltan columnas: ' + faltan.join(', ') + '. Se admiten: nombre, apellidos, nacimiento, club, posición, dorsal.')
  if (filas.length > 201) throw new Error('Máximo 200 jugadores por archivo.')
  const clave = (j) => norm(`${j.nombre} ${j.apellidos}`) + '|' + String(j.nacimiento).slice(0, 10)
  const ya = new Set(existentes.map(clave)), dorsales = new Set()
  return filas.slice(1).filter((f) => f.some((x) => String(x ?? '').trim())).map((f, i) => {
    const r = {}; cab.forEach((k, n) => { if (k) r[k] = String(f[n] ?? '').trim() })
    const j = { fila: i + 2, nombre: r.nombre, apellidos: r.apellidos, nacimiento: fechaISO(r.nacimiento), club: r.club || '', posicion: r.posicion || '', dorsal: r.dorsal ? Number(r.dorsal) : null, error: '', duplicado: false }
    if (!j.nombre || !j.apellidos) j.error = 'Falta nombre o apellidos'
    else if (!j.nacimiento) j.error = 'Fecha de nacimiento no válida (dd/mm/aaaa)'
    else if (j.dorsal !== null && !(Number.isInteger(j.dorsal) && j.dorsal >= 1 && j.dorsal <= 99)) j.error = 'Dorsal no válido (1–99)'
    else if (j.dorsal !== null && dorsales.has(j.dorsal)) j.error = 'Dorsal repetido en el archivo'
    else { if (j.dorsal !== null) dorsales.add(j.dorsal); j.duplicado = ya.has(clave(j)); ya.add(clave(j)) }
    return j
  })
}
export const filasCSV = partirCSV

// Exportación de Toma de Datos (npa-stats): «npa-stats-partido» o «npa-stats-copia».
export function partidosNPA(texto) {
  let j
  try { j = JSON.parse(texto) } catch { throw new Error('El archivo no es un JSON de Toma de Datos.') }
  let lista = []
  if (j?.formato === 'npa-stats-partido' && j.partido) lista = [j.partido]
  else if (j?.formato === 'npa-stats-copia' && j.datos) lista = Object.entries(j.datos).filter(([k]) => k.startsWith('matches:')).map(([, v]) => { try { return typeof v === 'string' ? JSON.parse(v) : v } catch { return null } })
  lista = lista.filter((m) => m?.date)
  if (!lista.length) throw new Error('No encuentro partidos de Toma de Datos en el archivo.')
  return lista.sort((a, b) => String(b.date).localeCompare(String(a.date)))
}

// Recuentos por dorsal de un partido. Solo sale lo que el archivo registra.
export function recuentosNPA(partido) {
  const gente = [...(partido.players || []), ...(partido.convocados || [])]
  const dorsal = (id, numero) => { const n = numero ?? gente.find((p) => p?.id === id)?.number; return n === undefined || n === null || n === '' ? null : Number(n) }
  const por = new Map(), sin = new Set()
  const suma = (id, numero, nombre, campo) => {
    if (!id && numero == null && !nombre) return
    const d = dorsal(id, numero)
    if (d === null) { sin.add(nombre || 'sin nombre'); return }
    const r = por.get(d) || { dorsal: d, nombre: nombre || '', goles: 0, asistencias: 0, faltas: 0, amarillas: 0, rojas: 0 }
    r[campo]++; por.set(d, r)
  }
  for (const g of partido.goalEvents || []) if (g.type === 'for') { suma(g.authorId, undefined, g.authorName, 'goles'); suma(g.assistId, undefined, g.assistName, 'asistencias') }
  const DISC = { fouls: 'faltas', yellow: 'amarillas', red: 'rojas' }
  for (const e of partido.disciplineEvents || []) if (DISC[e.type]) suma(e.playerId, e.playerNumber, e.playerName, DISC[e.type])
  return { jugadores: [...por.values()].sort((a, b) => a.dorsal - b.dorsal), sinDorsal: [...sin] }
}
