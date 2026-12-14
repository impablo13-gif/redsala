// Acciones principales con las MISMAS funciones que usa la aplicación (db.js) sobre la base real, y algunos flujos de pantalla.
// Habrían detectado el fallo de «minutos previstos» (insertar-o-actualizar sin permiso de columna), que las pruebas de SQL no cubrían.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import * as db from '../src/db.js'
import { Acuerdos, Agenda } from '../src/Continuidad.jsx'
import { MinutosTorneo, RegistroSesion, Feedback } from '../src/Staff.jsx'
import { MotivosConvocatoria, NotasPrivadas, PuntosCiegos } from '../src/Defensa.jsx'
import { Traspaso, Uso, EstadoTraspasos } from '../src/Traspaso.jsx'

const uid = db.USUARIOS[3].id           // seleccionador U-18 de la demo
const SEL = 'u18'
const hoy = new Date().toISOString().slice(0, 10)
const ctx = {}

beforeAll(async () => {
  await db.abrirBD()
  const conv = (await db.como(uid, (tx) => tx.query("select id from convocatoria where seleccion_id = 'u18' and estado = 'publicada' limit 1"))).rows[0]
  ctx.convId = conv.id
  ctx.concId = await db.crearConcentracion(uid, { seleccion: SEL, titulo: 'Torneo de prueba', inicio: '2026-11-10', fin: '2026-11-12', convocatoria_id: ctx.convId })
  ctx.jugadores = (await db.como(uid, (tx) => tx.query("select j.id, j.nombre, j.apellidos, j.porta from listar_jugadores('u18') j order by j.apellidos, j.nombre"))).rows
  ctx.pid = await db.crearPartido(uid, { seleccion: SEL, fecha: '2026-11-11', rival: 'Rival de prueba', competicion: 'Torneo de prueba', gf: 4, gc: 2 })
  for (const j of ctx.jugadores.slice(0, 5)) await db.guardarEstadisticasJugador(uid, ctx.pid, j.id, { minutos: 20, goles: 0 })
  ctx.sesion = (await db.listarSesiones(uid, SEL))[0]
})

describe('funciones de db.js (contrato con el esquema)', () => {
  it('minutos previstos: insertar y actualizar con la misma sentencia (el fallo que solo salió en el navegador)', async () => {
    const j = ctx.jugadores[0]
    await db.guardarMinutosPrevistos(uid, ctx.concId, j.id, '45')
    await db.guardarMinutosPrevistos(uid, ctx.concId, j.id, '60')              // segunda vez = actualizar
    const f = (await db.minutosConcentracion(uid, ctx.concId)).find((x) => x.jugador_id === j.id)
    expect(f.previstos).toBe(60)
    expect(f.jugados).toBe(20)                                                 // minutos jugados en el partido del torneo
    await db.guardarMinutosPrevistos(uid, ctx.concId, j.id, '')              // vaciar = quitar el previsto
    expect((await db.minutosConcentracion(uid, ctx.concId)).find((x) => x.jugador_id === j.id).previstos).toBeNull()
  })

  it('registro de sesión: por tarea (insertar y actualizar) y conceptos trabajados de verdad', async () => {
    const d = await db.registroSesionDetalle(uid, ctx.sesion.id)
    expect(d.tareas.length).toBeGreaterThan(0)
    const t = d.tareas[0]
    await db.guardarRegistroTarea(uid, ctx.sesion.id, t.tarea_id, t.orden, { estado: 'modificada', minutos_reales: '9', nota: 'Se acortó' })
    await db.guardarRegistroTarea(uid, ctx.sesion.id, t.tarea_id, t.orden, { estado: 'hecha', minutos_reales: '12', nota: '' })    // actualizar
    expect((await db.registroSesionDetalle(uid, ctx.sesion.id)).tareas[0]).toMatchObject({ estado: 'hecha', minutos_reales: 12 })
    await db.guardarConceptosReales(uid, ctx.sesion.id, d.conceptos.slice(0, 1).map((c) => c.id))
    expect((await db.trabajoRealConceptos(uid, SEL)).length).toBe(1)
  })

  it('quintetos: alta, lectura, resumen y baja', async () => {
    const cinco = ctx.jugadores.slice(0, 5).map((j) => j.id)
    await db.crearQuinteto(uid, ctx.pid, { parte: '1', jugadores: cinco, segundos: 390, goles_favor: 1, goles_contra: 0 })
    await db.crearQuinteto(uid, ctx.pid, { parte: '2', jugadores: [...cinco].reverse(), segundos: 240, goles_favor: 0, goles_contra: 1 })
    const l = await db.leerQuintetos(uid, ctx.pid)
    expect(l).toHaveLength(2)
    const r = await db.resumenQuintetos(uid, SEL)
    expect(r).toHaveLength(1)                                                  // el mismo quinteto, agrupado
    expect(r[0]).toMatchObject({ partidos: 1, segundos: 630, goles_favor: 1, goles_contra: 1 })
    await db.borrarQuinteto(uid, l[0].id)
    expect(await db.leerQuintetos(uid, ctx.pid)).toHaveLength(1)
  })

  it('agenda y acuerdos: alta, listado y cierre; responsable ajeno a la selección se rechaza', async () => {
    const miembros = await db.miembrosSeleccion(uid, SEL)
    expect(miembros.length).toBeGreaterThan(0)
    const j = ctx.jugadores[1]
    await db.crearAgenda(uid, { seleccion: SEL, jugador_id: j.id, fecha: hoy, lugar: 'Pabellón', competicion: 'Liga', responsable_id: miembros[0].id })
    const a = (await db.listarAgenda(uid, SEL))[0]
    expect(a.estado).toBe('pendiente')
    await db.resolverAgenda(uid, a.id, 'hecha')
    expect((await db.listarAgenda(uid, SEL))[0].estado).toBe('hecha')
    await expect(db.resolverAgenda(uid, a.id, 'pendiente')).rejects.toThrow(/no se modifica/)
    await db.crearAcuerdo(uid, { seleccion: SEL, titulo: 'Preparar el vídeo del rival', responsable_id: miembros[0].id, vence: '2026-11-01', origen: 'Videollamada' })
    const ac = (await db.listarAcuerdos(uid, SEL))[0]
    await db.estadoAcuerdo(uid, ac.id, 'hecho')
    await expect(db.estadoAcuerdo(uid, ac.id, 'pendiente')).rejects.toThrow(/no se reabre/)
    const ajeno = (await db.como(uid, (tx) => tx.query("select usuario_id from miembro where seleccion_id <> 'u18' and usuario_id not in (select usuario_id from miembro where seleccion_id = 'u18') limit 1"))).rows[0]
    if (ajeno) await expect(db.crearAcuerdo(uid, { seleccion: SEL, titulo: 'Con responsable ajeno', responsable_id: ajeno.usuario_id })).rejects.toThrow(/responsable debe ser/)
  })

  it('clips y feedback: alta, listado, declaración obligatoria y cierre', async () => {
    const j = ctx.jugadores[2]
    await db.crearClip(uid, { seleccion: SEL, titulo: 'Salida de presión', url: 'https://ejemplo.org/v', inicio_seg: 750, fin_seg: 768, jugador_id: j.id, autorizado: true })
    expect((await db.listarClips(uid, SEL)).clips).toHaveLength(1)
    await expect(db.crearClip(uid, { seleccion: SEL, titulo: 'Sin declaración', url: 'https://ejemplo.org/v', inicio_seg: 1, autorizado: false })).rejects.toThrow()
    await expect(db.crearClip(uid, { seleccion: SEL, titulo: 'Enlace inseguro', url: 'http://ejemplo.org/v', inicio_seg: 1, autorizado: true })).rejects.toThrow()
    await db.crearFeedback(uid, { jugador_id: j.id, seleccion_id: SEL, fecha: hoy, contexto: 'sesion', fortaleza: 'Lee bien la presión', mejora_1: 'Orientar el cuerpo' })
    const f = (await db.listarFeedback(uid, j.id))[0]
    expect(f.estado).toBe('borrador')
    await db.cerrarFeedback(uid, f.id)
    expect((await db.listarFeedback(uid, j.id))[0].estado).toBe('cerrado')
    await expect(db.borrarFeedback(uid, f.id)).rejects.toThrow()               // lo cerrado no se borra
  })

  it('contenidos por ventana: planificar (insertar dos veces sin error) y lecturas de continuidad', async () => {
    const m = (await db.como(uid, (tx) => tx.query("insert into modelo_juego (seleccion_id, temporada_id, titulo, identidad) values ('u18', $1, 'Modelo de prueba', 'Identidad') returning id", [db.TEMPORADA]))).rows[0].id
    const e = (await db.como(uid, (tx) => tx.query("insert into modelo_elemento (modelo_id, tipo, titulo) values ($1, 'principio', 'Salida de presión') returning id", [m]))).rows[0].id
    await db.planificarElemento(uid, ctx.concId, e, true)
    await db.planificarElemento(uid, ctx.concId, e, true)                      // otra vez: no debe fallar
    const celda = (await db.repartoVentanas(uid, SEL)).find((x) => x.elemento_id === e && x.concentracion_id === ctx.concId)
    expect(celda).toMatchObject({ planificado: true, trabajado: false })
    await db.planificarElemento(uid, ctx.concId, e, false)
    expect((await db.repartoVentanas(uid, SEL)).find((x) => x.elemento_id === e && x.concentracion_id === ctx.concId).planificado).toBe(false)
    // lecturas
    expect((await db.arranqueConcentracion(uid, ctx.concId)).c.titulo).toBe('Torneo de prueba')
    expect((await db.seguimientoDesde(uid, SEL, '2026-01-01')).length).toBeGreaterThan(0)
    expect(await db.resumenSemana(uid, SEL)).toHaveProperty('acuerdos')
    expect((await db.calidadRed(uid, SEL)).total).toBeGreaterThan(0)
    expect(Object.keys(await db.porEncima(uid, SEL)).length).toBeGreaterThan(0)    // jugadores de edad inferior en la U-18 (regla de categoría por edad)
    const camp = (await db.listarCampeonatos(uid, SEL))[0]
    expect((await db.torneoDatos(uid, camp.id)).partidos.length).toBeGreaterThan(0)
  })
})

describe('flujos de pantalla', () => {
  it('Minutos de la concentración: escribir los previstos y salir del campo los guarda', async () => {
    const jug = ctx.jugadores[3]
    render(<MinutosTorneo uid={uid} cid={ctx.concId} />)
    const campo = await screen.findByLabelText(new RegExp(`Minutos previstos de ${jug.nombre} ${jug.apellidos}`))
    fireEvent.change(campo, { target: { value: '35' } })
    fireEvent.blur(campo)
    await waitFor(async () => expect((await db.minutosConcentracion(uid, ctx.concId)).find((x) => x.jugador_id === jug.id).previstos).toBe(35))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('Registro de sesión: cambiar el estado de una tarea y guardar', async () => {
    render(<RegistroSesion uid={uid} sid={ctx.sesion.id} />)
    const selectores = await screen.findAllByLabelText(/^Estado de /)
    fireEvent.change(selectores[0], { target: { value: 'omitida' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar registro' }))
    await screen.findByText('Registro guardado.')
    expect((await db.registroSesionDetalle(uid, ctx.sesion.id)).tareas[0].estado).toBe('omitida')
  })

  it('Acuerdos: crear uno desde el formulario y verlo en la tabla', async () => {
    render(<Acuerdos uid={uid} sel={SEL} />)
    const titulo = await screen.findByLabelText(/Qué hay que hacer/)
    const resp = await waitFor(() => { const s = screen.getByLabelText(/Responsable/); expect(s.options.length).toBeGreaterThan(1); return s })
    fireEvent.change(titulo, { target: { value: 'Llamar al club' } })
    fireEvent.change(resp, { target: { value: resp.options[1].value } })
    fireEvent.click(screen.getByRole('button', { name: 'Añadir acuerdo' }))
    await waitFor(() => expect(within(screen.getByRole('table')).getByText('Llamar al club')).toBeTruthy())
  })

  it('Agenda: el formulario crea una observación prevista', async () => {
    render(<Agenda uid={uid} sel={SEL} />)
    const jugador = await waitFor(() => { const s = screen.getByLabelText(/Jugador/); expect(s.options.length).toBeGreaterThan(1); return s })
    const resp = await waitFor(() => { const s = screen.getByLabelText(/Responsable/); expect(s.options.length).toBeGreaterThan(1); return s })
    fireEvent.change(jugador, { target: { value: jugador.options[1].value } })
    fireEvent.change(resp, { target: { value: resp.options[1].value } })
    fireEvent.click(screen.getByRole('button', { name: 'Añadir a la agenda' }))
    await waitFor(() => expect(screen.getAllByText('pendiente').length).toBeGreaterThan(0))
  })

})

describe('decisión de convocatoria, notas privadas y puntos ciegos', () => {
  const nuevaLista = async (titulo) => {
    const cid = await db.crearConvocatoria(uid, { seleccion: SEL, titulo, tipo: 'ampliada' })
    for (const j of ctx.jugadores.slice(0, 2)) await db.anadirConvocado(uid, cid, j.id)
    return cid
  }

  it('db.js: motivo con observación citada en borrador; al publicar queda fijado y con instantánea', async () => {
    const j = ctx.jugadores[0]
    await db.anadirObservacion(uid, j.id, hoy, 'Partido de liga', null, 'Buen partido', 'video')
    const obs = await db.observacionesDeJugador(uid, j.id)
    expect(obs.length).toBeGreaterThan(0)
    const cid = await nuevaLista('Lista para el motivo')
    await db.guardarMotivo(uid, cid, j.id, 'Regularidad en liga', [obs[0].id])
    await db.guardarMotivo(uid, cid, j.id, 'Regularidad en liga y buen partido', [obs[0].id])           // segunda vez = actualizar
    let m = await db.motivosConvocatoria(uid, cid)
    expect(m.filas.find((x) => x.jugador_id === j.id).motivo).toBe('Regularidad en liga y buen partido')
    expect(m.obs[obs[0].id].fuente).toBe('video')
    await db.publicarConvocatoria(uid, cid)
    m = await db.motivosConvocatoria(uid, cid)
    expect(m.filas.length).toBe(2)                                                                    // los dos convocados tienen instantánea
    expect(m.filas.find((x) => x.jugador_id === j.id).instantanea.n_observaciones).toBeGreaterThan(0)
    await expect(db.guardarMotivo(uid, cid, j.id, 'Cambio tardío', [])).rejects.toThrow(/row-level security/)
  })

  it('db.js: notas privadas (alta, cambio, borrado) y puntos ciegos', async () => {
    const j = ctx.jugadores[1]
    await db.crearNotaPrivada(uid, j.id, 'Duda sobre su continuidad')
    const [n] = await db.notasPrivadas(uid, j.id)
    await db.cambiarNotaPrivada(uid, n.id, 'Reconsiderado')
    expect((await db.notasPrivadas(uid, j.id))[0].texto).toBe('Reconsiderado')
    await db.borrarNotaPrivada(uid, n.id)
    expect(await db.notasPrivadas(uid, j.id)).toEqual([])
    const pc = await db.puntosCiegos(uid, SEL)
    expect(pc.find((r) => r.dimension === 'total').en_plantilla).toBeGreaterThan(0)
    expect(pc.filter((r) => r.dimension === 'trimestre_nacimiento').length).toBeGreaterThan(0)
  })

  it('pantalla: escribir el motivo de un convocado y guardarlo', async () => {
    const cid = await nuevaLista('Lista de pantalla')
    const { convocados } = await db.detalleConvocatoria(uid, cid)
    const { container } = render(<MotivosConvocatoria uid={uid} cid={cid} estado="borrador" convocados={convocados} />)
    container.querySelector('details').open = true
    const cajas = await screen.findAllByPlaceholderText('Por qué se le convoca')
    fireEvent.change(cajas[0], { target: { value: 'Rendimiento sostenido' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Guardar motivo' })[0])
    await waitFor(async () => expect((await db.motivosConvocatoria(uid, cid)).filas.some((f) => f.motivo === 'Rendimiento sostenido')).toBe(true))
  })


  it('pantalla: notas privadas — crear y ver', async () => {
    const j = ctx.jugadores[2]
    render(<NotasPrivadas uid={uid} j={{ id: j.id }} />)
    fireEvent.change(await screen.findByLabelText('Nueva nota privada'), { target: { value: 'Idea para la próxima ventana' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar nota' }))
    await screen.findByText('Idea para la próxima ventana')
  })

  it('pantalla: puntos ciegos muestra recuentos', async () => {
    const { container } = render(<PuntosCiegos uid={uid} sel={SEL} />)
    container.querySelector('details').open = true
    await screen.findByText(/en plantilla ·/)
    expect(container.textContent).toMatch(/Trimestre de nacimiento/)
  })
})

describe('traspaso de cargo y medición de uso', () => {
  const admin = db.USUARIOS.find((u) => u.rol === 'Administración').id

  it('db.js: crear un traspaso, añadir notas, entregarlo y comprobar que queda fijado', async () => {
    const id = await db.crearTraspaso(uid, SEL, 'Traspaso del contrato')
    await expect(db.entregarTraspaso(uid, id)).rejects.toThrow(/sin notas/)
    await db.anadirNotaTraspaso(uid, id, null, 'Avisar a los clubes con diez días')
    await db.anadirNotaTraspaso(uid, id, ctx.jugadores[0].id, 'Sube de ritmo en partidos largos')
    expect((await db.traspasoNotas(uid, SEL, id)).length).toBe(2)
    await db.entregarTraspaso(uid, id)
    await expect(db.anadirNotaTraspaso(uid, id, null, 'Tarde')).rejects.toThrow(/row-level security/)
    expect((await db.traspasos(uid, SEL)).find((t) => t.id === id).estado).toBe('entregado')
    expect((await db.como(admin, (tx) => tx.query('select id from traspaso where id = $1', [id]))).rows).toEqual([])   // administración no lo lee
  })

  it('db.js: el uso se cuenta por sección y solo lo lee administración o coordinación', async () => {
    await db.registrarUso(uid, 'prueba_uso'); await db.registrarUso(uid, 'prueba_uso')
    await db.registrarUso(uid, 'Sección inválida')                                  // no lanza: la medición nunca interrumpe
    const r = await db.resumenUso(admin, 30)
    expect(r.find((x) => x.seccion === 'prueba_uso').aperturas).toBe(2)
    await expect(db.resumenUso(uid, 30)).rejects.toThrow(/solo administración/)
    const cols = (await db.como(admin, (tx) => tx.query("select attname from pg_attribute where attrelid = 'uso_diario'::regclass and attnum > 0 and not attisdropped"))).rows.map((c) => c.attname).sort()
    expect(cols).toEqual(['dia', 'n', 'seccion'])
  })

  it('pantalla: crear un traspaso, añadir una nota y entregarlo', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<Traspaso uid={uid} sel={SEL} />)
    fireEvent.change(await screen.findByLabelText('Título del nuevo traspaso'), { target: { value: 'Traspaso de pantalla' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear traspaso' }))
    fireEvent.change(await screen.findByLabelText('Nota para quien entra'), { target: { value: 'Mantener la reunión con las federaciones' } })
    fireEvent.click(screen.getByRole('button', { name: 'Añadir nota' }))
    await screen.findByText(/Mantener la reunión con las federaciones/)
    fireEvent.click(screen.getByRole('button', { name: 'Entregar traspaso' }))
    await screen.findByText(/Queda fijado/)
    expect(screen.queryByRole('button', { name: 'Entregar traspaso' })).toBeNull()
  })


  it('pantalla: el uso muestra la tabla para administración y avisa de sus límites', async () => {
    render(<Uso uid={admin} />)
    await screen.findByText('prueba_uso')
    expect(document.body.textContent).toMatch(/No se guarda quién/)
  })
})

describe('traspaso: aviso al saliente, hechos fijados y estado de entrega', () => {
  const admin = db.USUARIOS.find((u) => u.rol === 'Administración').id

  it('pantalla: avisa si no se ha entregado nada y muestra los hechos automáticos del borrador', async () => {
    const u15 = db.USUARIOS.find((u) => u.sel === 'u15' && u.rol === 'Seleccionador').id   // nadie ha entregado nada en la U-15
    const id = await db.crearTraspaso(u15, 'u15', 'Traspaso con hechos')
    render(<Traspaso uid={u15} sel="u15" />)
    expect((await screen.findByRole('status')).textContent).toMatch(/Todavía no has entregado/)
    fireEvent.click((await screen.findAllByRole('button', { name: 'Abrir' })).pop())
    await screen.findByText(/Hechos de la selección ahora/)
    expect(document.body.textContent).toMatch(/jugadores en plantilla/)
    expect(id).toBeTruthy()
  })

  it('db.js: los hechos quedan fijados al entregar y administración ve el estado sin contenido', async () => {
    const id = await db.crearTraspaso(uid, 'u18', 'Traspaso fijado')
    await db.anadirNotaTraspaso(uid, id, null, 'Nota general para fijar')
    await db.entregarTraspaso(uid, id)
    const h = await db.hechosGuardados(uid, id)
    expect(h.jugadores_en_plantilla).toBeGreaterThan(0)
    const est = await db.estadoTraspasos(admin)
    expect(est.some((e) => e.seleccion_id === 'u18' && e.estado === 'entregado')).toBe(true)
    expect(Object.keys(est[0]).sort()).toEqual(['estado', 'rol_tecnico', 'seleccion_id', 'usuario'])
    await expect(db.estadoTraspasos(uid)).rejects.toThrow(/solo administración/)
  })

  it('pantalla: entrega de traspasos para administración', async () => {
    render(<EstadoTraspasos uid={admin} />)
    await screen.findByText('entregado')
    expect(document.body.textContent).toMatch(/el contenido no/)
  })
})
