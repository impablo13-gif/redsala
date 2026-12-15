// Base de datos LOCAL de pruebas: Postgres real (PGlite, WASM) en el navegador, con el MISMO esquema, RLS y funciones que `sql/`.
// Persiste en IndexedDB. NO es Supabase: no hay servidor ni inicio de sesión real; la sesión se emula con `como(uid)`, igual que db-tests/harness.js.
// Solo datos sintéticos (inventados). Con Supabase, este archivo se sustituye por su cliente y las pantallas no cambian.
import { PGlite } from '@electric-sql/pglite'
import MIGRACIONES from '../../sql/aplicar_todo_en_supabase.sql?raw'
import ENTORNO from '../../sql/declarar_entorno_sintetico.sql?raw'
import { NODOS } from '../../datos/taxonomia_fs.mjs'
import SEMILLA_MDJ from '../../sql/12_semilla_catalogo_mdj.sql?raw'
import SEMILLA_FUENTES from '../../sql/semilla_fuentes_federativas.sql?raw'

const NOMBRE_BD = 'redsala-v35'   // subir el número fuerza una base nueva con la semilla actual (la anterior queda huérfana en el navegador)
const DATADIR = import.meta.env?.MODE === 'test' ? 'memory://' : 'idb://' + NOMBRE_BD   // en las pruebas de pantallas, base en memoria
export const TEMPORADA = '2026-27'

const SHIM = `
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as
  $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create role anon nologin; create role authenticated nologin;
grant usage on schema public, auth to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
`

export const USUARIOS = [
  { id: '00000000-0000-0000-0000-0000000000a1', nombre: 'Administración (demo)', rol: 'Administración' },
  { id: '00000000-0000-0000-0000-0000000000c1', nombre: 'Coordinación nacional (demo)', rol: 'Coordinación' },
  { id: '00000000-0000-0000-0000-000000000151', nombre: 'Seleccionador U-15 (demo)', rol: 'Seleccionador', sel: 'u15' },
  { id: '00000000-0000-0000-0000-000000000181', nombre: 'Seleccionador U-18 (demo)', rol: 'Seleccionador', sel: 'u18' },
  { id: '00000000-0000-0000-0000-0000000001a8', nombre: 'Analista U-18 (demo)', rol: 'Analista', sel: 'u18' },
  { id: '00000000-0000-0000-0000-0000000001b9', nombre: 'Usuario desactivado (demo)', rol: 'Desactivado', sel: 'u18' },
  { id: '00000000-0000-0000-0000-0000000001f8', nombre: 'Fisioterapeuta U-18 (demo)', rol: 'Fisioterapeuta', sel: 'u18' },
]
export const SELECCIONES = [['u15', 'U-15'], ['u17', 'U-17'], ['u18', 'U-18'], ['u19', 'U-19'], ['u21', 'U-21'], ['u23', 'U-23']]
export const ESTADOS = [
  ['detectado', 'Detectado'], ['observacion', 'En observación'], ['prioritario', 'Prioritario'], ['evaluado', 'Evaluado'],
  ['preseleccionado', 'Preseleccionado'], ['convocado', 'Convocado'], ['desarrollo', 'En desarrollo'], ['historico', 'Histórico'],
]
export const ANIO_COMPETICION = 2027   // supuesto por defecto: U-N = nacidos en (2027 − N) o después; lo fija el usuario por competición (tabla limite_edad)

let promesa = null
let cola = Promise.resolve()

export function abrirBD() {
  if (!promesa) promesa = (async () => {
    const db = new PGlite(DATADIR)
    await db.waitReady
    const hay = (await db.query("select to_regclass('public.modelo_juego') as t")).rows[0].t
    if (!hay) { await db.exec(SHIM); await db.exec(MIGRACIONES); await db.exec(ENTORNO); await sembrar(db) }
    return db
  })()
  return promesa
}

const conUsuario = (db, uid, fn) => db.transaction(async (tx) => {
  await tx.exec('set local role authenticated')
  await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [uid])
  await tx.query("select set_config('request.jwt.claims', '{\"aal\":\"aal1\"}', true)")
  return fn(tx)
})
// Las operaciones de la aplicación se encolan (una sola conexión). La siembra no usa esta cola: no puede esperar a abrirBD.
export function como(uid, fn) {
  const trabajo = cola.then(async () => conUsuario(await abrirBD(), uid, fn))
  cola = trabajo.catch(() => {})
  return trabajo
}

// ---------------- Datos sintéticos ----------------
const NOMBRES = ['Álex', 'Bruno', 'Carlos', 'Diego', 'Eloy', 'Fran', 'Gael', 'Hugo', 'Iván', 'Javi', 'Kike', 'Leo']
const CLUBES = ['Club Demo A', 'Club Demo B', 'Club Demo C', 'Club Demo D', 'Club Demo E', 'Club Demo F']
const TERR = [
  ['Galicia', 'A Coruña', 'Noia'], ['Galicia', 'Pontevedra', 'Vigo'], ['Andalucía', 'Sevilla', 'Dos Hermanas'], ['Andalucía', 'Córdoba', 'Córdoba'],
  ['Cataluña', 'Barcelona', 'Sabadell'], ['Madrid', 'Madrid', 'Getafe'], ['Comunidad Valenciana', 'Valencia', 'Torrent'], ['Murcia', 'Murcia', 'Cartagena'],
  ['Aragón', 'Zaragoza', 'Zaragoza'], ['Castilla y León', 'Valladolid', 'Valladolid'], ['Canarias', 'Las Palmas', 'Telde'], ['País Vasco', 'Bizkaia', 'Barakaldo'],
]
const POS = ['Cierre', 'Ala', 'Ala', 'Pívot', 'Portero']
const PIERNA = ['derecha', 'derecha', 'izquierda', 'ambas']
const NIVEL = ['Élite', 'Alto', 'Medio']
const PERFIL = ['Creativo', 'Finalizador', 'Defensivo', 'Equilibrado', 'Dinámico']
const PRIO = ['alta', 'media', 'baja']

async function sembrar(db) {
  const u = USUARIOS
  await db.exec(`
    insert into auth.users values ${u.map((x) => `('${x.id}')`).join(',')};
    insert into temporada values ('${TEMPORADA}','${TEMPORADA}',true);
    insert into seleccion values ${SELECCIONES.map(([id, n], i) => `('${id}','${n}',${i + 1})`).join(',')};
    insert into perfil (id,nombre,es_admin,ve_global,activo) values
      ('${u[0].id}','${u[0].nombre}',true,false,true),('${u[1].id}','${u[1].nombre}',false,true,true),
      ('${u[2].id}','${u[2].nombre}',false,false,true),('${u[3].id}','${u[3].nombre}',false,false,true),
      ('${u[4].id}','${u[4].nombre}',false,false,true),('${u[5].id}','${u[5].nombre}',false,false,false),('${u[6].id}','${u[6].nombre}',false,false,true);
    insert into miembro values
      ('${u[2].id}','u15','seleccionador','{}'),('${u[3].id}','u18','seleccionador','{}'),
      ('${u[4].id}','u18','analista','{}'),('${u[5].id}','u18','seleccionador','{}'),('${u[6].id}','u18','fisioterapeuta','{}');`)
  // La siembra actúa «como» el seleccionador correspondiente (para que auth.uid() rellene autores) pero con privilegios de propietario.
  const actuar = (uid) => db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid])
  let n = 0
  for (const [sel] of SELECCIONES) {
    const edadMax = Number(sel.slice(1))
    const autor = sel === 'u15' ? u[2].id : u[3].id
    await actuar(autor)
    for (let k = 0; k < 10; k++, n++) {
      const id = `10000000-0000-0000-0000-${String(n + 1).padStart(12, '0')}`
      const pos = POS[n % 5], t = TERR[n % TERR.length]
      const anio = ANIO_COMPETICION - edadMax + (k % 3)
      await db.query(
        `insert into jugador (id,nombre,apellidos,segundo_apellido,nacimiento,club_actual,localidad,porta,demarcacion_principal,pierna,perfil_juego,nacionalidad,
          federacion_territorial,comunidad_autonoma,provincia,municipio,nivel_competitivo,competicion_habitual,posiciones_alternativas)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'Española',$12,$13,$14,$15,$16,$17,$18)`,
        [id, NOMBRES[n % 12], 'Demo ' + String(n + 1).padStart(2, '0'), 'Ejemplo', `${anio}-${String((n * 5) % 12 + 1).padStart(2, '0')}-15`, CLUBES[n % 6], t[2], pos === 'Portero', pos,
          PIERNA[n % 4], PERFIL[n % 5], `Federación de ${t[0]} (demo)`, t[0], t[1], t[2], NIVEL[n % 3], 'Liga base demo', pos === 'Ala' ? ['Cierre'] : []])
      await db.query("insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado,desde) values ($1,$2,$3,'seguimiento','2026-09-01')", [id, sel, TEMPORADA])
      if (k % 2 === 0) {   // estado de seguimiento de la mitad
        await db.query('insert into seguimiento (jugador_id,seleccion_id,temporada_id,estado,nota,registrado_por) values ($1,$2,$3,$4,$5,$6)',
          [id, sel, TEMPORADA, ESTADOS[(n * 3) % 8][0], k === 0 ? 'Nota de ejemplo: buen perfil derecho' : null, autor])
      }
      if (k % 3 !== 2) {   // ficha de scouting de dos de cada tres
        await db.query(
          `insert into scouting_jugador (jugador_id,detectado_en,detectado_por,responsable_id,territorio_seguimiento,prioridad,interes,proxima_observacion,perfil_jugador,fortalezas,aspectos_mejora,recomendaciones)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [id, '2026-0' + (3 + (k % 5)) + '-10', 'Scouting demo', autor, t[0], PRIO[n % 3], 1 + (n % 5), `2026-1${n % 3}-${String(5 + (n % 20)).padStart(2, '0')}`,
            PERFIL[n % 5], 'Pase corto y lectura del juego (ejemplo)', 'Perfil izquierdo y 1c1 defensivo (ejemplo)', 'Seguir en el próximo torneo (ejemplo)'])
        for (let o = 0; o <= n % 3; o++)
          await db.query("insert into observacion_jugador (jugador_id,fecha,contexto,club_observado,nota,observador_id) values ($1,$2,$3,$4,$5,$6)",
            [id, `2026-10-${String(10 + o * 4).padStart(2, '0')}`, o ? 'Partido de liga (ejemplo)' : 'Torneo de pretemporada (ejemplo)', CLUBES[n % 6], 'Observación de ejemplo, inventada.', autor])
      }
    }
  }
  // Biblioteca de conocimiento: la taxonomía base entra como BORRADOR (la valida el grupo de trabajo con acta).
  const idPor = {}
  for (const c of NODOS) {
    idPor[c.id] = (await db.query(
      "insert into concepto (codigo,nombre,area,nivel,fase,definicion,observables,errores,evaluacion,ensenanza,origen,fuentes) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'taxonomia_base','Taxonomía base de FíoGal (borrador propio, sin validar)') returning id",
      [c.id, c.nombre, c.area, c.nivel, c.fase, c.definicion, c.observables, c.errores, c.evaluacion, c.ensenanza])).rows[0].id
  }
  for (const c of NODOS) for (const p of c.previos) await db.query("insert into concepto_relacion (origen,destino,tipo) values ($1,$2,'requiere') on conflict do nothing", [idPor[c.id], idPor[p]])
  await db.query("insert into grupo_trabajo (usuario_id, ambito) values ($1,'metodologia') on conflict do nothing", [u[3].id])   // el seleccionador U-18 de demostración forma el grupo
  // Informes de ejemplo (inventados) en el primer jugador de la U-18: scouting v1 cerrado y v2 en borrador.
  await actuar(u[3].id)
  const j18 = '10000000-0000-0000-0000-000000000021'
  const v1 = (await db.query("insert into informe_jugador (jugador_id,tipo,titulo,seleccion_id,temporada_id,contexto,fuente,observaciones,conclusiones) values ($1,'scouting','Informe de scouting inicial (ejemplo)','u18',$2,'Torneo de pretemporada (ejemplo)','Observación directa','Buen perfil derecho y pase corto (ejemplo, inventado).','Seguir en el próximo torneo (ejemplo).') returning id", [j18, TEMPORADA])).rows[0].id
  await db.query('select cerrar_informe_jugador($1)', [v1])
  await db.query("insert into informe_jugador (jugador_id,tipo,titulo,seleccion_id,temporada_id,contexto,observaciones,reemplaza) values ($1,'scouting','Informe de scouting (revisión)','u18',$2,'Partido de liga (ejemplo)','Mejora la orientación al recibir (ejemplo).',$3)", [j18, TEMPORADA, v1])
  // Calendario y convocatorias de ejemplo (inventados). Los crea el seleccionador de cada selección con auth.uid() de ese usuario.
  const unaSel = async (sel, autor, offset) => {
    await actuar(autor)
    const ev = async (tipo, titulo, dias, lugar) => (await db.query(
      "insert into evento (seleccion_id, tipo, titulo, inicio, fin, lugar) values ($1,$2,$3, now() + ($4 || ' days')::interval, now() + ($4 || ' days')::interval + interval '3 days', $5) returning id",
      [sel, tipo, titulo, String(dias), lugar])).rows[0].id
    const conc = await ev('concentracion', `Concentración ${SELECCIONES.find((s) => s[0] === sel)[1]} (ejemplo)`, 14 + offset, 'Centro de tecnificación demo')
    await ev('entrenamiento', 'Sesión de seguimiento (ejemplo)', 5 + offset, 'Pabellón demo')
    await ev('partido', 'Partido de preparación (ejemplo)', 17 + offset, 'Pabellón demo')
    const jug = (await db.query("select jugador_id from pertenencia where seleccion_id = $1 and hasta is null order by jugador_id", [sel])).rows.map((r) => r.jugador_id)
    const c1 = (await db.query("insert into convocatoria (seleccion_id, titulo, tipo, evento_id, temporada_id, notas) values ($1,$2,'preseleccion',$3,$4,'Preselección de ejemplo, inventada.') returning id", [sel, `Preselección · concentración ${sel.toUpperCase()}`, conc, TEMPORADA])).rows[0].id
    for (const [i, id] of jug.slice(0, 8).entries()) await db.query("insert into convocado (convocatoria_id, jugador_id, estado) values ($1,$2,$3)", [c1, id, i === 7 ? 'suplente' : 'convocado'])
    await db.query('select publicar_convocatoria($1)', [c1])
    await db.query("update convocado set estado = 'baja' where convocatoria_id = $1 and jugador_id = $2", [c1, jug[2]])
    await db.query("insert into convocado_nota (convocatoria_id, jugador_id, nota) values ($1,$2,'Baja por compromiso del club (ejemplo)')", [c1, jug[2]])
    if (sel === 'u18') await db.query("insert into convocatoria (seleccion_id, titulo, tipo, evento_id, temporada_id, deriva_de) values ($1,'Lista definitiva (borrador)','definitiva',$2,$3,$4)", [sel, conc, TEMPORADA, c1])
  }
  await unaSel('u15', u[2].id, 0)
  await unaSel('u18', u[3].id, 2)
  // Concentración de ejemplo (inventada) de la U-18: programa de tres días, una incidencia y la convocatoria vinculada.
  await actuar(u[3].id)
  const cv = (await db.query("select id from convocatoria where seleccion_id = 'u18' and tipo = 'preseleccion' limit 1")).rows[0]?.id || null
  const cc = (await db.query(
    `insert into concentracion (seleccion_id, temporada_id, titulo, inicio, fin, ubicacion, instalaciones, alojamiento, transporte, material, observaciones, convocatoria_id)
     values ('u18',$1,'Concentración U-18 de noviembre (ejemplo)', current_date + 14, current_date + 16, 'Centro de tecnificación demo (ejemplo)', 'Pabellón y sala de vídeo (ejemplo)', 'Residencia demo (ejemplo)', 'Autobús desde el punto de reunión (ejemplo)', 'Petos, conos y balones (ejemplo)', 'Datos inventados para probar la plataforma.', $2) returning id`, [TEMPORADA, cv])).rows[0].id
  const acts = [[0, '09:30', '11:00', 'sesion', 'Sesión 1 · salida de presión'], [0, '12:00', '13:00', 'reunion', 'Reunión técnica'], [0, '14:00', '15:00', 'comida', 'Comida'], [1, '10:00', '11:30', 'sesion', 'Sesión 2 · transiciones'], [1, '17:00', '18:30', 'partido', 'Partido de preparación'], [2, '10:00', '11:00', 'sesion', 'Sesión 3 · ABP'], [2, '12:30', null, 'traslado', 'Regreso']]
  for (const [d, a, b, tipo, titulo] of acts) await db.query("insert into concentracion_actividad (concentracion_id, dia, hora_inicio, hora_fin, tipo, titulo, lugar) values ($1, current_date + 14 + $2::int, $3, $4, $5, $6, 'Pabellón demo')", [cc, d, a, b, tipo, titulo])
  await db.query("insert into concentracion_incidencia (concentracion_id, fecha, tipo, descripcion) values ($1, current_date + 14, 'transporte', 'Retraso del autobús en la salida (ejemplo).')", [cc])
  // Campeonato de ejemplo (inventado) de la U-18: dos fases, clasificación transcrita, tres partidos y una incidencia. Nada de esto es información oficial.
  await actuar(u[3].id)
  const camp = (await db.query(
    `insert into campeonato (seleccion_id, temporada_id, nombre, organizador, ambito, pais, sede, inicio, fin, formato, observaciones)
     values ('u18',$1,'Campeonato de ejemplo U-18 (inventado)','Organizador de ejemplo','oficial','País de ejemplo','Sede de ejemplo', current_date + 30, current_date + 40,
       'Fase de grupos y eliminatoria (ejemplo, inventado)','Datos inventados para probar la plataforma; no son información oficial.') returning id`, [TEMPORADA])).rows[0].id
  const f1 = (await db.query("insert into campeonato_fase (campeonato_id, orden, nombre, tipo, inicio, fin) values ($1,1,'Fase de grupos','grupos', current_date + 30, current_date + 34) returning id", [camp])).rows[0].id
  await db.query("insert into campeonato_fase (campeonato_id, orden, nombre, tipo, inicio, fin) values ($1,2,'Eliminatoria','eliminatoria', current_date + 36, current_date + 40)", [camp])
  const tabla = [['Selección U-18 (ejemplo)', true, 2, 1, 1, 0, 6, 3], ['Equipo B (ejemplo)', false, 2, 1, 0, 1, 5, 4], ['Equipo C (ejemplo)', false, 2, 0, 1, 1, 3, 5], ['Equipo D (ejemplo)', false, 2, 0, 0, 2, 2, 4]]
  for (const [eq, propio, pj, g, e, p, gf, gc] of tabla) await db.query("insert into campeonato_clasificacion (fase_id, grupo, equipo, propio, pj, g, e, p, gf, gc, fuente) values ($1,'A',$2,$3,$4,$5,$6,$7,$8,$9,'Transcrita a mano (ejemplo inventado)')", [f1, eq, propio, pj, g, e, p, gf, gc])
  const rivales = {}
  for (const n of ['Equipo B (ejemplo)', 'Equipo C (ejemplo)', 'Equipo D (ejemplo)']) rivales[n] = (await db.query("insert into rival (nombre) values ($1) on conflict (nombre) do update set nombre = excluded.nombre returning id", [n])).rows[0].id
  const pts = [['Equipo B (ejemplo)', 30, 'jugado', 3, 1, 1], ['Equipo C (ejemplo)', 32, 'jugado', 3, 2, 2], ['Equipo D (ejemplo)', 34, 'programado', null, null, 3]]
  for (const [rv, dia, est, gf, gc, j] of pts) await db.query("insert into partido (seleccion_id, temporada_id, fecha, rival_id, campeonato_id, fase_id, jornada, estado, goles_favor, goles_contra) values ('u18',$1, current_date + $2::int, $3, $4, $5, $6, $7, $8, $9)", [TEMPORADA, dia, rivales[rv], camp, f1, j, est, gf, gc])
  await db.query("insert into campeonato_incidencia (campeonato_id, fecha, tipo, descripcion) values ($1, current_date + 31, 'normativa', 'Duda sobre el reglamento de sustituciones (ejemplo).')", [camp])
  // Entrenamiento, rivales, ABP y modelo de juego de ejemplo (todo inventado; el catálogo del modelo de juego es una propuesta del desarrollador, sin validar).
  await db.exec(SEMILLA_MDJ)
  await db.exec(SEMILLA_FUENTES)
  await db.query("insert into grupo_trabajo (usuario_id, ambito) values ($1,'abp'), ($1,'mdj') on conflict do nothing", [u[3].id])
  await actuar(u[3].id)
  const conc = Object.fromEntries((await db.query("select codigo, id from concepto where codigo in ('TEC.PAS','GRU.PYV','SIS.40','MEC.SAL')")).rows.map((r) => [r.codigo, r.id]))
  const tarea = async (t, cs) => { const id = (await db.query(
    `insert into tarea (nombre, tipo, objetivo, n_jugadores, espacio, material, duracion_min, desarrollo, consignas, normas_provocacion, variantes, progresiones, errores_previstos, correcciones, oposicion, seleccion_id, visibilidad)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'u18','seleccion') returning id`,
    [t.nombre, t.tipo, t.objetivo, t.n, t.espacio, t.material, t.min, t.des, t.con, t.nor, t.var, t.pro, t.err, t.cor, t.opo])).rows[0].id
    for (const c of cs) await db.query('insert into tarea_concepto (tarea_id, concepto_id) values ($1,$2)', [id, conc[c]]); return id }
  const t1 = await tarea({ nombre: 'Rondo 4c2 con apoyo exterior (ejemplo)', tipo: 'simplificado', objetivo: 'Mejorar la orientación corporal al recibir y la elección del pase', n: '6 (4 + 2)', espacio: '10 × 10 m', material: 'Petos, balones, conos', min: 12,
    des: 'Cuatro jugadores mantienen la posesión frente a dos defensores. Cada 6 pases consecutivos, un defensor se intercambia.', con: 'Cabeza levantada antes de recibir; perfil abierto.', nor: 'Dos toques máximo; el pase a un compañero adyacente no cuenta.',
    var: 'Un toque; añadir un comodín.', pro: 'Pasar a 5c2 y a 4c3 con meta.', err: 'Recibir de frente al balón; pases a pie cerrado.', cor: 'Preguntar: ¿qué viste antes de recibir?', opo: 'activa' }, ['TEC.PAS'])
  const t2 = await tarea({ nombre: 'Salida de presión 4c3 + portero (ejemplo)', tipo: 'integrada', objetivo: 'Superar la presión rival con apoyos del portero y ruptura a la espalda', n: '8 + portero', espacio: '20 × 20 m', material: 'Porterías pequeñas, petos', min: 15,
    des: 'Cuatro atacantes y un portero salen de la presión de tres defensores y finalizan.', con: 'Portero como apoyo; ruptura tras el primer pase.', nor: 'Gol válido solo tras superar la línea media.',
    var: 'Presión más alta.', pro: 'Presión 4c4.', err: 'Pase arriesgado en zona propia.', cor: 'Fijar antes de soltar.', opo: 'condicionada' }, ['MEC.SAL', 'SIS.40'])
  const t3 = await tarea({ nombre: 'Pared y ruptura 2c1 (ejemplo)', tipo: 'tactica', objetivo: 'Relación de dos jugadores: pared y desmarque', n: '3', espacio: '10 × 10 m', material: 'Conos', min: 8,
    des: 'Dos atacantes contra un defensor en un carril.', con: 'Desmarque inmediato tras pasar.', nor: 'La pared debe devolverse a un toque.', var: 'Cambiar de rol.', pro: '2c2.', err: 'Pasar y no moverse.', cor: 'Gesto de ruptura.', opo: 'activa' }, ['GRU.PYV'])
  const ent = (await db.query("select id from evento where seleccion_id = 'u18' and tipo = 'entrenamiento' limit 1")).rows[0]?.id || null
  const ses = (await db.query("insert into sesion (seleccion_id, evento_id, objetivo_principal, duracion_min, visibilidad) values ('u18',$1,'Orientación corporal y salida de presión (ejemplo)',75,'seleccion') returning id", [ent])).rows[0].id
  for (const [i, t, m] of [[1, t1, 12], [2, t3, 8], [3, t2, 15]]) await db.query('insert into sesion_tarea (sesion_id, tarea_id, orden, duracion_min) values ($1,$2,$3,$4)', [ses, t, i, m])
  for (const c of ['TEC.PAS', 'MEC.SAL']) await db.query('insert into sesion_concepto (sesion_id, concepto_id) values ($1,$2)', [ses, conc[c]])
  // Rival y ficha de scouting (información colectiva; sin dorsales)
  const rv = (await db.query("select id from rival where nombre = 'Equipo B (ejemplo)'")).rows[0].id
  await db.query(`insert into scouting_rival (rival_id, seleccion_id, fecha, fuente_observacion, sistema, defensa, altura_defensa, usa_portero_jugador, salida_presion, ataque_posicional, abp_observadas, fortalezas, debilidades, recomendaciones)
     values ($1,'u18', current_date, 'video','3-1','mixta','media',true,'Salida con apoyo del portero y pívot de referencia (ejemplo).','Circulación lenta y finalización por el ala derecha (ejemplo).','Esquina corta con bloqueo (ejemplo).','Buen juego de pívot (ejemplo).','Transición defensiva lenta (ejemplo).','Presionar tras pérdida (ejemplo).')`, [rv])
  // ABP: una propuesta aprobada por el grupo y otra pendiente
  const abp = async (nombre, familia, desc) => (await db.query("insert into abp_jugada (familia, nombre, descripcion, objetivo, lectura_defensa, selecciones, nivel) values ($1,$2,$3,'finalizar','{zonal}','{u18}','N2') returning id", [familia, nombre, desc])).rows[0].id
  const a1 = await abp('Esquina corta con bloqueo (ejemplo)', 'esquina', 'Saque corto al segundo jugador y bloqueo para liberar al finalizador. Ejemplo inventado para probar la plataforma.')
  await abp('Saque de banda en media pista (ejemplo)', 'saque_banda', 'Pared con el saque y desmarque al segundo palo. Ejemplo inventado.')
  await db.query("select decidir_abp($1,'aprobada','Acta de ejemplo 05-11-2026')", [a1])
  // Modelo de juego de la U-18: algunas decisiones sobre el catálogo (ejemplo)
  for (const [cod, dec] of [['SIS.40', 'en_estudio'], ['MOM.AT.NJ.SP', 'adoptada']]) {
    const o = (await db.query('select id from mdj_opcion where codigo = $1', [cod])).rows[0]
    if (o) await db.query("insert into mdj_seleccion (seleccion_id, temporada_id, opcion_id, decision, nota) values ('u18',$1,$2,$3,'Decisión de ejemplo')", [TEMPORADA, o.id, dec])
  }
  await actuar('')
}

export async function reiniciarBD() {
  const db = await abrirBD(); await db.close(); promesa = null
  await new Promise((ok, ko) => { const r = indexedDB.deleteDatabase('/pglite/' + NOMBRE_BD); r.onsuccess = ok; r.onerror = ko; r.onblocked = ok })
}
export const copiaBD = async () => (await abrirBD()).dumpDataDir('gzip')

// ---------------- Consultas de la aplicación (todas pasan por RLS y por las funciones con registro) ----------------
export const cargarBase = (uid) => como(uid, async (tx) => {
  const js = (await tx.query(`select id, nombre, apellidos, segundo_apellido, nacimiento::text as nacimiento, club_actual, localidad, porta, demarcacion_principal, pierna, perfil_juego,
      nacionalidad, id_federativo, federacion_territorial, comunidad_autonoma, provincia, municipio, nivel_competitivo, competicion_habitual, posiciones_alternativas from listar_jugadores()`)).rows
  const pert = (await tx.query('select jugador_id, seleccion_id from pertenencia where hasta is null')).rows
  const seg = (await tx.query('select jugador_id, seleccion_id, estado, nota, en::text as en from seguimiento_actual where temporada_id = $1', [TEMPORADA])).rows
  const sco = (await tx.query('select jugador_id, detectado_en::text as detectado_en, detectado_por, responsable_id, territorio_seguimiento, prioridad, interes, proxima_observacion::text as proxima_observacion, perfil_jugador, potencial_observado, fortalezas, aspectos_mejora, recomendaciones from scouting_jugador')).rows
  const obs = (await tx.query('select jugador_id, count(*)::int as n, max(fecha)::text as ultima from observacion_jugador group by jugador_id')).rows
  const sigo = new Set((await tx.query('select jugador_id from seguimiento_personal')).rows.map((r) => r.jugador_id))
  const lim = {}
  for (const [id] of SELECCIONES) {
    const r = (await tx.query('select anio, origen, competicion from anio_limite_edad($1, $2)', [id, TEMPORADA])).rows[0]
    if (r) lim[id] = r
  }
  return {
    limites: lim,
    jugadores: js.map((j) => {
      const p = pert.find((x) => x.jugador_id === j.id), s = p && seg.find((x) => x.jugador_id === j.id && x.seleccion_id === p.seleccion_id)
      const c = sco.find((x) => x.jugador_id === j.id), o = obs.find((x) => x.jugador_id === j.id)
      return { ...j, seleccion: p?.seleccion_id || null, estado: s?.estado || null, notaEstado: s?.nota || null, scouting: c || null, nObs: o?.n || 0, ultimaObs: o?.ultima || null, sigo: sigo.has(j.id) }
    }),
  }
})
export const detalle = (uid, jugador) => como(uid, async (tx) => ({
  clubes: (await tx.query('select club_anterior, club_nuevo, cambiado_en::text as en from jugador_club_cambio where jugador_id = $1 order by cambiado_en desc', [jugador])).rows,
  obs: (await tx.query('select fecha::text as fecha, contexto, club_observado, nota, fuente, observador_id, creada_en::text as creada from observacion_jugador where jugador_id = $1 order by fecha desc, creada_en desc', [jugador])).rows,
  hist: (await tx.query('select estado, nota, en::text as en, seleccion_id from seguimiento where jugador_id = $1 order by en desc, id desc', [jugador])).rows,
}))
export const guardarScouting = (uid, jugador, c) => como(uid, async (tx) => {
  const campos = ['detectado_en', 'detectado_por', 'territorio_seguimiento', 'prioridad', 'interes', 'proxima_observacion', 'perfil_jugador', 'potencial_observado', 'fortalezas', 'aspectos_mejora', 'recomendaciones']
  const vals = campos.map((k) => (c[k] === '' || c[k] === undefined ? null : c[k]))
  const ya = (await tx.query('select 1 from scouting_jugador where jugador_id = $1', [jugador])).rows.length
  if (ya) {
    // Con RLS, un UPDATE sin permiso no da error: afecta a 0 filas. Se detecta para no aparentar que se guardó.
    const r = await tx.query(`update scouting_jugador set ${campos.map((k, i) => k + ' = $' + (i + 2)).join(', ')} where jugador_id = $1`, [jugador, ...vals])
    if (!r.affectedRows) throw new Error('permission denied: row-level security')
  }
  else await tx.query(`insert into scouting_jugador (jugador_id, ${campos.join(', ')}) values ($1, ${campos.map((_, i) => '$' + (i + 2)).join(', ')})`, [jugador, ...vals])
})
export const anadirObservacion = (uid, jugador, fecha, contexto, club, nota, fuente) => como(uid, (tx) => tx.query(
  'insert into observacion_jugador (jugador_id, fecha, contexto, club_observado, nota, fuente) values ($1,$2,$3,$4,$5,$6)', [jugador, fecha, contexto, club || null, nota || null, fuente || null]))
export const registrarEstado = (uid, jugador, seleccion, estado, nota) => como(uid, (tx) => tx.query(
  'insert into seguimiento (jugador_id,seleccion_id,temporada_id,estado,nota) values ($1,$2,$3,$4,$5)', [jugador, seleccion, TEMPORADA, estado, nota || null]))
export const alternarSigo = (uid, jugador, sigo) => como(uid, (tx) => sigo
  ? tx.query('delete from seguimiento_personal where jugador_id = $1', [jugador])
  : tx.query('insert into seguimiento_personal (jugador_id) values ($1) on conflict do nothing', [jugador]))
export const listarFiltros = (uid) => como(uid, async (tx) => (await tx.query('select id, nombre, definicion from filtro_guardado order by nombre')).rows)
export const guardarFiltro = (uid, nombre, definicion) => como(uid, (tx) => tx.query('insert into filtro_guardado (nombre, definicion) values ($1, $2::jsonb)', [nombre, JSON.stringify(definicion)]))
export const borrarFiltro = (uid, id) => como(uid, (tx) => tx.query('delete from filtro_guardado where id = $1', [id]))

// ---------------- Centro de documentos (migración 22) ----------------
export const subirDocumento = (uid, d) => como(uid, async (tx) => (await tx.query(
  `insert into documento (nombre, mime, tamano, sha256, tipo_detectado, destino_propuesto, contenido, paginas, metadatos, seleccion_id, reemplaza, original,
     entidad_emisora, fecha_documento, temporada, ambito, origen, url_origen, fecha_consulta, confidencialidad, ruta)
   values ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) returning id`,
  [d.nombre, d.mime, d.tamano, d.sha, d.tipo, d.destino, d.contenido, d.paginas, JSON.stringify(d.metadatos || {}), d.sel, d.reemplaza, d.original,
   d.entidad || null, d.fechaDoc || null, d.temporada || null, d.ambito || null, d.origen || 'propio', d.url || null, d.consulta || null, d.confidencialidad || 'interna', d.ruta || null])).rows[0].id)
export const revisarDocumento = (uid, id, estado, destino, confirmo = false) => como(uid, (tx) => tx.query('select revisar_documento($1,$2,$3,$4)', [id, estado, destino, confirmo]))
export const listarDocumentos = (uid) => como(uid, async (tx) => (await tx.query(
  'select id, nombre, mime, tamano, sha256, tipo_detectado, destino_propuesto, estado, contenido, paginas, version, apto_ia, subido_en::text as subido_en, entidad_emisora, fecha_documento::text as fecha_documento, temporada, ambito, origen, url_origen, fecha_consulta::text as fecha_consulta, vigencia, confidencialidad, ruta from documento order by subido_en desc')).rows)
export const ficharDocumento = (uid, id, ficha) => como(uid, (tx) => tx.query('select fichar_documento($1,$2::jsonb)', [id, JSON.stringify(ficha)]))
export const buscarDocumentos = (uid, f = {}) => como(uid, async (tx) => (await tx.query('select id, nombre, entidad_emisora, fecha_documento::text as fecha_documento, temporada, vigencia, origen, url_origen, fecha_consulta::text as fecha_consulta, version, estado, puntuacion, fragmentos from buscar_documentos($1,$2,$3,$4,$5,$6,$7)',
  [f.q || null, f.vigencia || null, f.entidad || null, f.temporada || null, f.origen || null, f.desde || null, f.hasta || null])).rows)
export const jugadoresNombres = (uid) => como(uid, async (tx) => (await tx.query('select id, nombre, apellidos from listar_jugadores()')).rows)
export const fragmentosSensibles = (uid, texto) => como(uid, async (tx) => (await tx.query('select fragmentos_sensibles($1) as f', [texto])).rows[0].f)
export const esSensible = (uid, texto) => como(uid, async (tx) => (await tx.query('select texto_sensible($1) as s', [texto])).rows[0].s)
export async function descargarOriginal(uid, id, nombre) {
  const o = (await como(uid, (tx) => tx.query('select documento_original($1) as o', [id]))).rows[0].o
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([o])); a.download = nombre; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

// ---------------- Informes del expediente (migración 23) ----------------
export const TIPOS_INFORME = [['inicial', 'Inicial'], ['scouting', 'Scouting'], ['tecnico', 'Técnico'], ['tactico', 'Táctico'], ['fisico', 'Físico'], ['partido', 'De partido'], ['evolucion', 'De evolución'],
  ['comparativo', 'Comparativo'], ['seguimiento', 'De seguimiento'], ['objetivos', 'De objetivos'], ['convocatoria', 'De convocatoria'], ['historico', 'Histórico']]
const COL_INF = 'id, jugador_id, tipo, titulo, seleccion_id, temporada_id, contexto, fuente, evidencias, observaciones, conclusiones, estado, version, reemplaza, autor_id, creado_en::text as creado_en, cerrado_en::text as cerrado_en'
export const listarInformes = (uid, jugador) => como(uid, async (tx) => (await tx.query(`select ${COL_INF}, (select nombre from perfil p where p.id = autor_id) as autor from informe_jugador where jugador_id = $1 order by tipo, version desc`, [jugador])).rows)
export const crearInforme = (uid, i) => como(uid, async (tx) => (await tx.query(
  'insert into informe_jugador (jugador_id, tipo, titulo, seleccion_id, temporada_id, contexto, fuente, evidencias, observaciones, conclusiones, reemplaza) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id',
  [i.jugador_id, i.tipo, i.titulo, i.seleccion_id || null, TEMPORADA, i.contexto || null, i.fuente || null, i.evidencias || null, i.observaciones || null, i.conclusiones || null, i.reemplaza || null])).rows[0].id)
export const actualizarInforme = (uid, id, i) => como(uid, async (tx) => {
  const r = await tx.query('update informe_jugador set titulo=$2, contexto=$3, fuente=$4, evidencias=$5, observaciones=$6, conclusiones=$7 where id=$1',
    [id, i.titulo, i.contexto || null, i.fuente || null, i.evidencias || null, i.observaciones || null, i.conclusiones || null])
  if (!r.affectedRows) throw new Error('permission denied: row-level security')   // con RLS un UPDATE sin permiso afecta a 0 filas, sin error
})
export const cerrarInforme = (uid, id) => como(uid, (tx) => tx.query('select cerrar_informe_jugador($1)', [id]))
export const borrarInforme = (uid, id) => como(uid, async (tx) => { const r = await tx.query('delete from informe_jugador where id = $1', [id]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })

// ---------------- Biblioteca de conocimiento (migración 24) ----------------
export const cargarConocimiento = (uid) => como(uid, async (tx) => ({
  conceptos: (await tx.query('select id, codigo, nombre, area, nivel, fase, definicion, observables, errores, evaluacion, ensenanza, categorias_recomendadas, fuentes, estado, origen from concepto order by nivel, codigo')).rows,
  relaciones: (await tx.query('select origen, destino, tipo, nota from concepto_relacion')).rows,
  grupo: (await tx.query("select es_grupo('metodologia') as g")).rows[0].g,
}))
export const decisionesConcepto = (uid, id) => como(uid, async (tx) => (await tx.query('select estado, acta, en::text as en, (select nombre from perfil p where p.id = decidido_por) as quien from concepto_decision where concepto_id = $1 order by en desc', [id])).rows)
export const crearConcepto = (uid, c) => como(uid, async (tx) => (await tx.query(
  'insert into concepto (codigo, nombre, area, nivel, fase, definicion, observables, errores, evaluacion, ensenanza, categorias_recomendadas, fuentes) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id',
  [c.codigo, c.nombre, c.area, c.nivel, c.fase, c.definicion, c.observables, c.errores, c.evaluacion || null, c.ensenanza || null, c.categorias || [], c.fuentes || null])).rows[0].id)
export const actualizarConcepto = (uid, id, c) => como(uid, async (tx) => {
  const r = await tx.query('update concepto set nombre=$2, area=$3, nivel=$4, fase=$5, definicion=$6, observables=$7, errores=$8, evaluacion=$9, ensenanza=$10, categorias_recomendadas=$11, fuentes=$12 where id=$1',
    [id, c.nombre, c.area, c.nivel, c.fase, c.definicion, c.observables, c.errores, c.evaluacion || null, c.ensenanza || null, c.categorias || [], c.fuentes || null])
  if (!r.affectedRows) throw new Error('permission denied: row-level security')
})
export const decidirConcepto = (uid, id, estado, acta) => como(uid, (tx) => tx.query('select decidir_concepto($1,$2,$3)', [id, estado, acta]))
export const crearRelacion = (uid, origen, destino, tipo) => como(uid, (tx) => tx.query('insert into concepto_relacion (origen, destino, tipo) values ($1,$2,$3)', [origen, destino, tipo]))
export const borrarRelacion = (uid, origen, destino, tipo) => como(uid, (tx) => tx.query('delete from concepto_relacion where origen=$1 and destino=$2 and tipo=$3', [origen, destino, tipo]))

// ---------------- Selecciones, calendario y convocatorias (migración 25) ----------------
export const TIPOS_EVENTO = [['concentracion', 'Concentración'], ['entrenamiento', 'Entrenamiento'], ['partido', 'Partido'], ['campeonato', 'Campeonato'], ['viaje', 'Viaje'], ['reunion', 'Reunión'], ['entrega', 'Entrega'], ['otro', 'Otro']]
export const TIPOS_CONVOCATORIA = [['preseleccion', 'Preselección'], ['ampliada', 'Lista ampliada'], ['definitiva', 'Lista definitiva']]
export const ESTADOS_CONVOCADO = [['convocado', 'Convocado'], ['confirmado', 'Confirmado'], ['suplente', 'Suplente'], ['reserva', 'Reserva'], ['no_disponible', 'No disponible'], ['baja', 'Baja'], ['ausente', 'Ausente'], ['presente', 'Presente']]

export const panelSeleccion = (uid, sel) => como(uid, async (tx) => ({
  equipo: (await tx.query('select m.usuario_id, p.nombre, m.rol_tecnico, m.permisos from miembro m join perfil p on p.id = m.usuario_id where m.seleccion_id = $1 order by m.rol_tecnico, p.nombre', [sel])).rows,
  jugadores: (await tx.query('select j.id, j.nombre, j.apellidos, j.nacimiento::text as nacimiento, j.demarcacion_principal, j.club_actual, j.comunidad_autonoma from listar_jugadores($1) j order by j.apellidos, j.nombre', [sel])).rows,
  eventos: (await tx.query('select id, tipo, titulo, inicio::text as inicio, fin::text as fin, lugar, confirmado, seleccion_id from evento where seleccion_id = $1 or seleccion_id is null order by inicio', [sel])).rows,
  convocatorias: (await tx.query(`select c.id, c.titulo, c.tipo, c.estado, c.notas, c.evento_id, c.deriva_de, c.publicada_en::text as publicada_en, e.titulo as evento, e.inicio::text as inicio,
      (select count(*)::int from convocado x where x.convocatoria_id = c.id and x.estado not in ('baja','no_disponible','ausente')) as activos, (select count(*)::int from convocado x where x.convocatoria_id = c.id) as total
      from convocatoria c left join evento e on e.id = c.evento_id where c.seleccion_id = $1 order by coalesce(e.inicio, c.publicada_en) desc nulls first, c.id`, [sel])).rows,
}))
export const crearEvento = (uid, e) => como(uid, async (tx) => (await tx.query('insert into evento (seleccion_id, tipo, titulo, inicio, fin, lugar) values ($1,$2,$3,$4,$5,$6) returning id',
  [e.seleccion, e.tipo, e.titulo, e.inicio, e.fin || null, e.lugar || null])).rows[0].id)
export const actualizarEvento = (uid, id, e) => como(uid, async (tx) => {
  const r = await tx.query('update evento set tipo = $2, titulo = $3, inicio = $4, fin = $5, lugar = $6 where id = $1', [id, e.tipo, e.titulo, e.inicio, e.fin || null, e.lugar || null])
  if (!r.affectedRows) throw new Error('permission denied: row-level security')
})
export const eliminarEvento = (uid, id) => como(uid, async (tx) => {
  const r = await tx.query('delete from evento where id = $1', [id])
  if (!r.affectedRows) throw new Error('permission denied: row-level security')
})
export const detalleConvocatoria = (uid, id) => como(uid, async (tx) => ({
  convocados: (await tx.query(`select cd.jugador_id, cd.estado, j.nombre, j.apellidos, j.demarcacion_principal, n.nota
      from convocado cd left join listar_jugadores() j on j.id = cd.jugador_id left join convocado_nota n on n.convocatoria_id = cd.convocatoria_id and n.jugador_id = cd.jugador_id
      where cd.convocatoria_id = $1 order by j.apellidos, j.nombre`, [id])).rows,
  cambios: (await tx.query(`select cc.accion, cc.estado_anterior, cc.estado_nuevo, cc.en::text as en, (select nombre from perfil p where p.id = cc.por) as quien, (select nombre || ' ' || apellidos from listar_jugadores() j where j.id = cc.jugador_id) as jugador
      from convocatoria_cambio cc where cc.convocatoria_id = $1 order by cc.en desc, cc.id desc`, [id])).rows,
}))
export const crearConvocatoria = (uid, c) => como(uid, async (tx) => (await tx.query('insert into convocatoria (seleccion_id, titulo, tipo, evento_id, notas, temporada_id) values ($1,$2,$3,$4,$5,$6) returning id',
  [c.seleccion, c.titulo, c.tipo, c.evento_id || null, c.notas || null, TEMPORADA])).rows[0].id)
export const anadirConvocado = (uid, cid, jugador, estado = 'convocado') => como(uid, (tx) => tx.query('insert into convocado (convocatoria_id, jugador_id, estado) values ($1,$2,$3)', [cid, jugador, estado]))
export const estadoConvocado = (uid, cid, jugador, estado) => como(uid, async (tx) => {
  const r = await tx.query('update convocado set estado = $3 where convocatoria_id = $1 and jugador_id = $2', [cid, jugador, estado])
  if (!r.affectedRows) throw new Error('permission denied: row-level security')   // con RLS un UPDATE sin permiso afecta a 0 filas, sin error
})
export const quitarConvocado = (uid, cid, jugador) => como(uid, async (tx) => { const r = await tx.query('delete from convocado where convocatoria_id = $1 and jugador_id = $2', [cid, jugador]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })
export const notaConvocado = (uid, cid, jugador, nota) => como(uid, async (tx) => {
  if (!nota.trim()) { await tx.query('delete from convocado_nota where convocatoria_id = $1 and jugador_id = $2', [cid, jugador]); return }
  await tx.query('insert into convocado_nota (convocatoria_id, jugador_id, nota) values ($1,$2,$3) on conflict (convocatoria_id, jugador_id) do update set nota = excluded.nota', [cid, jugador, nota])
})
export const publicarConvocatoria = (uid, id) => como(uid, (tx) => tx.query('select publicar_convocatoria($1)', [id]))
export const cerrarConvocatoria = (uid, id) => como(uid, (tx) => tx.query('select cerrar_convocatoria($1)', [id]))
export const derivarConvocatoria = (uid, id, tipo) => como(uid, async (tx) => (await tx.query('select derivar_convocatoria($1,$2) as r', [id, tipo])).rows[0].r)
export const historialConvocatorias = (uid, jugador) => como(uid, async (tx) => (await tx.query('select seleccion_id, tipo, titulo, estado_convocatoria, estado_jugador, fecha::text as fecha, temporada_id from historial_convocatorias($1)', [jugador])).rows)

// ---------------- Concentraciones (migración 26) ----------------
export const TIPOS_ACTIVIDAD = [['sesion', 'Sesión'], ['partido', 'Partido'], ['reunion', 'Reunión'], ['comida', 'Comida'], ['traslado', 'Traslado'], ['descanso', 'Descanso'], ['actividad', 'Actividad'], ['otro', 'Otro']]
export const TIPOS_INCIDENCIA = [['logistica', 'Logística'], ['transporte', 'Transporte'], ['alojamiento', 'Alojamiento'], ['material', 'Material'], ['organizacion', 'Organización'], ['otra', 'Otra']]
export const listarConcentraciones = (uid, sel) => como(uid, async (tx) => (await tx.query(
  `select c.id, c.titulo, c.estado, c.inicio::text as inicio, c.fin::text as fin, c.ubicacion, c.convocatoria_id,
     (select count(*)::int from concentracion_actividad a where a.concentracion_id = c.id) as actividades,
     (select count(*)::int from concentracion_incidencia i where i.concentracion_id = c.id and not i.resuelta) as abiertas,
     (select count(*)::int from convocado cd where cd.convocatoria_id = c.convocatoria_id and cd.estado not in ('baja','no_disponible','ausente')) as convocados
   from concentracion c where c.seleccion_id = $1 order by c.inicio desc`, [sel])).rows)
export const detalleConcentracion = (uid, id) => como(uid, async (tx) => ({
  c: (await tx.query(`select id, seleccion_id, titulo, estado, inicio::text as inicio, fin::text as fin, ubicacion, instalaciones, alojamiento, transporte, material, observaciones, convocatoria_id,
      objetivos_cumplidos, aspectos_mejora, conclusiones, finalizada_en::text as finalizada_en from concentracion where id = $1`, [id])).rows[0],
  actividades: (await tx.query('select id, dia::text as dia, hora_inicio::text as hora_inicio, hora_fin::text as hora_fin, tipo, titulo, lugar, responsable, notas, realizada, registro, sesion_id from concentracion_actividad where concentracion_id = $1 order by dia, hora_inicio', [id])).rows,
  sesiones: (await tx.query("select s.id, s.objetivo_principal, e.inicio::text as inicio from sesion s left join evento e on e.id = s.evento_id where s.seleccion_id = (select seleccion_id from concentracion where id = $1) order by coalesce(e.inicio, now()) desc, s.id desc", [id])).rows,
  incidencias: (await tx.query('select id, fecha::text as fecha, tipo, descripcion, resuelta, resolucion, (select nombre from perfil p where p.id = registrada_por) as quien from concentracion_incidencia where concentracion_id = $1 order by fecha desc, creada_en desc', [id])).rows,
  documentos: (await tx.query('select d.id, d.nombre, d.tipo_detectado, d.version from concentracion_documento cd join documento d on d.id = cd.documento_id where cd.concentracion_id = $1 order by cd.en', [id])).rows,
  disponibles: (await tx.query("select id, nombre, version from documento where estado = 'aprobado' order by nombre")).rows,
  convocados: (await tx.query(`select cd.estado, j.nombre, j.apellidos, j.demarcacion_principal from convocado cd join concentracion c on c.convocatoria_id = cd.convocatoria_id left join listar_jugadores() j on j.id = cd.jugador_id
      where c.id = $1 order by j.apellidos, j.nombre`, [id])).rows,
  convocatorias: (await tx.query('select id, titulo, tipo, estado from convocatoria where seleccion_id = (select seleccion_id from concentracion where id = $1) order by titulo', [id])).rows,
}))
export const crearConcentracion = (uid, c) => como(uid, async (tx) => (await tx.query(
  'insert into concentracion (seleccion_id, temporada_id, titulo, inicio, fin, ubicacion, instalaciones, alojamiento, transporte, material, observaciones, convocatoria_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id',
  [c.seleccion, TEMPORADA, c.titulo, c.inicio, c.fin, c.ubicacion || null, c.instalaciones || null, c.alojamiento || null, c.transporte || null, c.material || null, c.observaciones || null, c.convocatoria_id || null])).rows[0].id)
export const actualizarConcentracion = (uid, id, c) => como(uid, async (tx) => {
  const r = await tx.query('update concentracion set titulo=$2, inicio=$3, fin=$4, ubicacion=$5, instalaciones=$6, alojamiento=$7, transporte=$8, material=$9, observaciones=$10, convocatoria_id=$11, objetivos_cumplidos=$12, aspectos_mejora=$13, conclusiones=$14 where id=$1',
    [id, c.titulo, c.inicio, c.fin, c.ubicacion || null, c.instalaciones || null, c.alojamiento || null, c.transporte || null, c.material || null, c.observaciones || null, c.convocatoria_id || null, c.objetivos_cumplidos || null, c.aspectos_mejora || null, c.conclusiones || null])
  if (!r.affectedRows) throw new Error('permission denied: row-level security')   // con RLS un UPDATE sin permiso afecta a 0 filas, sin error
})
export const estadoConcentracion = (uid, id, estado) => como(uid, (tx) => tx.query('select cambiar_estado_concentracion($1,$2)', [id, estado]))
export const crearActividad = (uid, a) => como(uid, (tx) => tx.query('insert into concentracion_actividad (concentracion_id, dia, hora_inicio, hora_fin, tipo, titulo, lugar, responsable, notas, sesion_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
  [a.concentracion_id, a.dia, a.hora_inicio, a.hora_fin || null, a.tipo, a.titulo, a.lugar || null, a.responsable || null, a.notas || null, a.tipo === 'sesion' ? (a.sesion_id || null) : null]))
export const enlazarSesionActividad = (uid, id, sesion) => como(uid, async (tx) => { const r = await tx.query('update concentracion_actividad set sesion_id=$2 where id=$1', [id, sesion || null]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })
export const registrarActividad = (uid, id, realizada, registro) => como(uid, async (tx) => { const r = await tx.query('update concentracion_actividad set realizada=$2, registro=$3 where id=$1', [id, realizada, registro || null]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })
export const borrarActividad = (uid, id) => como(uid, async (tx) => { const r = await tx.query('delete from concentracion_actividad where id=$1', [id]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })
export const crearIncidencia = (uid, i) => como(uid, (tx) => tx.query('insert into concentracion_incidencia (concentracion_id, fecha, tipo, descripcion) values ($1,$2,$3,$4)', [i.concentracion_id, i.fecha, i.tipo, i.descripcion]))
export const resolverIncidencia = (uid, id, resolucion) => como(uid, async (tx) => { const r = await tx.query('update concentracion_incidencia set resuelta=true, resolucion=$2 where id=$1', [id, resolucion || null]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })
export const vincularDocumento = (uid, cid, did) => como(uid, (tx) => tx.query('insert into concentracion_documento (concentracion_id, documento_id) values ($1,$2)', [cid, did]))
export const desvincularDocumento = (uid, cid, did) => como(uid, (tx) => tx.query('delete from concentracion_documento where concentracion_id=$1 and documento_id=$2', [cid, did]))

// ---------------- Campeonatos (migración 27) ----------------
export const AMBITOS = [['oficial', 'Oficial'], ['internacional', 'Internacional'], ['amistoso', 'Amistoso'], ['preparacion', 'De preparación']]
export const TIPOS_FASE = [['clasificacion', 'Clasificación'], ['grupos', 'Fase de grupos'], ['eliminatoria', 'Eliminatoria'], ['semifinal', 'Semifinal'], ['final', 'Final'], ['amistoso', 'Amistoso'], ['otra', 'Otra']]
export const TIPOS_INCIDENCIA_CAMP = [['normativa', 'Normativa'], ['arbitraje', 'Arbitraje'], ['organizacion', 'Organización'], ['logistica', 'Logística'], ['disciplina', 'Disciplina'], ['otra', 'Otra']]
export const listarCampeonatos = (uid, sel) => como(uid, async (tx) => (await tx.query(
  `select c.id, c.nombre, c.ambito, c.estado, c.organizador, c.sede, c.pais, c.inicio::text as inicio, c.fin::text as fin,
     (select count(*)::int from partido p where p.campeonato_id = c.id) as partidos,
     (select count(*)::int from partido p where p.campeonato_id = c.id and p.estado = 'jugado') as jugados,
     (select count(*)::int from campeonato_incidencia i where i.campeonato_id = c.id and not i.resuelta) as abiertas,
     (select anio_nacimiento_min from limite_edad_actual l where l.campeonato_id = c.id order by en desc limit 1) as limite_edad,
     (select origen from limite_edad_actual l where l.campeonato_id = c.id order by en desc limit 1) as limite_origen
   from campeonato c where c.seleccion_id = $1 order by c.inicio desc nulls last, c.nombre`, [sel])).rows)
export const detalleCampeonato = (uid, id) => como(uid, async (tx) => ({
  c: (await tx.query(`select id, seleccion_id, temporada_id, nombre, organizador, ambito, pais, sede, inicio::text as inicio, fin::text as fin, formato, normativa, fuente_normativa, estado, observaciones, balance from campeonato where id = $1`, [id])).rows[0],
  fases: (await tx.query('select id, orden, nombre, tipo, inicio::text as inicio, fin::text as fin, formato from campeonato_fase where campeonato_id = $1 order by orden', [id])).rows,
  clasificacion: (await tx.query(`select k.id, k.fase_id, k.grupo, k.equipo, k.propio, k.pj, k.g, k.e, k.p, k.gf, k.gc, k.pts, k.fuente from campeonato_clasificacion k join campeonato_fase f on f.id = k.fase_id where f.campeonato_id = $1 order by f.orden, k.grupo, k.pts desc, (k.gf - k.gc) desc`, [id])).rows,
  partidos: (await tx.query(`select p.id, p.fecha::text as fecha, p.estado, p.goles_favor, p.goles_contra, p.jornada, p.local, p.fase_id, r.nombre as rival, f.nombre as fase
      from partido p left join rival r on r.id = p.rival_id left join campeonato_fase f on f.id = p.fase_id where p.campeonato_id = $1 order by p.fecha, p.jornada`, [id])).rows,
  incidencias: (await tx.query('select id, fecha::text as fecha, tipo, descripcion, resuelta, resolucion, (select nombre from perfil x where x.id = registrada_por) as quien from campeonato_incidencia where campeonato_id = $1 order by fecha desc, creada_en desc', [id])).rows,
  convocatorias: (await tx.query('select v.id, v.titulo, v.tipo, v.estado from campeonato_convocatoria cv join convocatoria v on v.id = cv.convocatoria_id where cv.campeonato_id = $1 order by v.titulo', [id])).rows,
  convocatoriasDisp: (await tx.query('select id, titulo, tipo, estado from convocatoria where seleccion_id = (select seleccion_id from campeonato where id = $1) order by titulo', [id])).rows,
  documentos: (await tx.query('select d.id, d.nombre, d.tipo_detectado, d.version from campeonato_documento cd join documento d on d.id = cd.documento_id where cd.campeonato_id = $1 order by cd.en', [id])).rows,
  documentosDisp: (await tx.query("select id, nombre, version from documento where estado = 'aprobado' order by nombre")).rows,
  limites: (await tx.query('select anio_nacimiento_min as anio, origen, fuente, en::text as en from limite_edad where campeonato_id = $1 order by en desc', [id])).rows,
  rivales: (await tx.query('select id, nombre from rival order by nombre')).rows,
}))
export const crearCampeonato = (uid, c) => como(uid, async (tx) => (await tx.query(
  'insert into campeonato (seleccion_id, temporada_id, nombre, organizador, ambito, pais, sede, inicio, fin, formato) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id',
  [c.seleccion, TEMPORADA, c.nombre, c.organizador || null, c.ambito, c.pais || null, c.sede || null, c.inicio || null, c.fin || null, c.formato || null])).rows[0].id)
export const actualizarCampeonato = (uid, id, c) => como(uid, async (tx) => {
  const r = await tx.query('update campeonato set nombre=$2, organizador=$3, ambito=$4, pais=$5, sede=$6, inicio=$7, fin=$8, formato=$9, normativa=$10, fuente_normativa=$11, observaciones=$12, balance=$13 where id=$1',
    [id, c.nombre, c.organizador || null, c.ambito, c.pais || null, c.sede || null, c.inicio || null, c.fin || null, c.formato || null, c.normativa || null, c.fuente_normativa || null, c.observaciones || null, c.balance || null])
  if (!r.affectedRows) throw new Error('permission denied: row-level security')   // con RLS un UPDATE sin permiso afecta a 0 filas, sin error
})
export const estadoCampeonato = (uid, id, estado) => como(uid, (tx) => tx.query('select cambiar_estado_campeonato($1,$2)', [id, estado]))
export const crearFase = (uid, f) => como(uid, (tx) => tx.query('insert into campeonato_fase (campeonato_id, orden, nombre, tipo, inicio, fin, formato) values ($1,$2,$3,$4,$5,$6,$7)', [f.campeonato_id, f.orden, f.nombre, f.tipo, f.inicio || null, f.fin || null, f.formato || null]))
export const borrarFase = (uid, id) => como(uid, async (tx) => { const r = await tx.query('delete from campeonato_fase where id=$1', [id]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })
export const guardarClasificacion = (uid, k) => como(uid, (tx) => tx.query(
  `insert into campeonato_clasificacion (fase_id, grupo, equipo, propio, pj, g, e, p, gf, gc, fuente) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
   on conflict (fase_id, grupo, equipo) do update set propio=excluded.propio, pj=excluded.pj, g=excluded.g, e=excluded.e, p=excluded.p, gf=excluded.gf, gc=excluded.gc, fuente=excluded.fuente`,
  [k.fase_id, k.grupo || '', k.equipo, !!k.propio, k.pj, k.g, k.e, k.p, k.gf, k.gc, k.fuente || null]))
export const borrarClasificacion = (uid, id) => como(uid, async (tx) => { const r = await tx.query('delete from campeonato_clasificacion where id=$1', [id]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })
export const crearPartidoCampeonato = (uid, p) => como(uid, async (tx) => {
  let rid = (await tx.query('select id from rival where lower(nombre) = lower($1)', [p.rival])).rows[0]?.id
  if (!rid) rid = (await tx.query('insert into rival (nombre) values ($1) returning id', [p.rival])).rows[0].id
  await tx.query('insert into partido (seleccion_id, temporada_id, fecha, rival_id, campeonato_id, fase_id, jornada, local) values ($1,$2,$3,$4,$5,$6,$7,$8)',
    [p.seleccion, TEMPORADA, p.fecha, rid, p.campeonato_id, p.fase_id || null, p.jornada || null, p.local === '' ? null : p.local === 'si'])
})
export const resultadoPartido = (uid, id, gf, gc) => como(uid, async (tx) => {
  const r = await tx.query("update partido set estado='jugado', goles_favor=$2, goles_contra=$3 where id=$1", [id, gf, gc])
  if (!r.affectedRows) throw new Error('permission denied: row-level security')
})
export const crearIncidenciaCamp = (uid, i) => como(uid, (tx) => tx.query('insert into campeonato_incidencia (campeonato_id, fecha, tipo, descripcion) values ($1,$2,$3,$4)', [i.campeonato_id, i.fecha, i.tipo, i.descripcion]))
export const resolverIncidenciaCamp = (uid, id, resolucion) => como(uid, async (tx) => { const r = await tx.query('update campeonato_incidencia set resuelta=true, resolucion=$2 where id=$1', [id, resolucion || null]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })
export const vincularConvocatoriaCamp = (uid, cid, vid) => como(uid, (tx) => tx.query('insert into campeonato_convocatoria (campeonato_id, convocatoria_id) values ($1,$2)', [cid, vid]))
export const desvincularConvocatoriaCamp = (uid, cid, vid) => como(uid, (tx) => tx.query('delete from campeonato_convocatoria where campeonato_id=$1 and convocatoria_id=$2', [cid, vid]))
export const vincularDocumentoCamp = (uid, cid, did) => como(uid, (tx) => tx.query('insert into campeonato_documento (campeonato_id, documento_id) values ($1,$2)', [cid, did]))
export const desvincularDocumentoCamp = (uid, cid, did) => como(uid, (tx) => tx.query('delete from campeonato_documento where campeonato_id=$1 and documento_id=$2', [cid, did]))
export const fijarLimiteCampeonato = (uid, c, anio, origen, fuente) => como(uid, (tx) => tx.query(
  'insert into limite_edad (seleccion_id, temporada_id, competicion, anio_nacimiento_min, origen, fuente, campeonato_id) values ($1,$2,$3,$4,$5,$6,$7)', [c.seleccion_id, c.temporada_id, c.nombre, anio, origen, fuente || null, c.id]))

// ---------------- Paneles y calendario general ----------------
export const resumenNacional = (uid) => como(uid, async (tx) => {
  const por = async (sql) => Object.fromEntries((await tx.query(sql)).rows.map((r) => [r.sel, r.n]))
  return {
    jugadores: await por('select seleccion_id as sel, count(*)::int as n from pertenencia where hasta is null group by 1'),
    convocatorias: await por("select seleccion_id as sel, count(*)::int as n from convocatoria where estado <> 'borrador' group by 1"),
    camps: await por("select seleccion_id as sel, count(*)::int as n from campeonato where estado <> 'finalizado' group by 1"),
    concs: await por("select seleccion_id as sel, count(*)::int as n from concentracion where estado in ('planificada','en_curso') group by 1"),
    abiertas: await por(`select sel, sum(n)::int as n from (
        select c.seleccion_id as sel, count(*) as n from concentracion_incidencia i join concentracion c on c.id = i.concentracion_id where not i.resuelta group by 1
        union all select c.seleccion_id, count(*) from campeonato_incidencia i join campeonato c on c.id = i.campeonato_id where not i.resuelta group by 1) x group by sel`),
    proximos: (await tx.query("select seleccion_id as sel, tipo, titulo, inicio::text as inicio from (select *, row_number() over (partition by seleccion_id order by inicio) as rn from evento where seleccion_id is not null and inicio >= now()) x where rn = 1")).rows,
    sinScouting: (await tx.query('select count(*)::int as n from pertenencia p where p.hasta is null and not exists (select 1 from scouting_jugador s where s.jugador_id = p.jugador_id)')).rows[0].n,
    revisionesVencidas: (await tx.query('select count(*)::int as n from scouting_jugador where proxima_observacion < current_date')).rows[0].n,
    federativos: (await tx.query('select tipo, titulo, inicio::text as inicio from evento where seleccion_id is null and inicio >= now() order by inicio limit 5')).rows,
  }
})
export const panelHoy = (uid, sel) => como(uid, async (tx) => ({
  proximos: (await tx.query('select id, tipo, titulo, inicio::text as inicio, lugar from evento where (seleccion_id = $1 or seleccion_id is null) and inicio >= now() - interval \'1 day\' order by inicio limit 6', [sel])).rows,
  estados: (await tx.query('select a.estado, count(*)::int as n from seguimiento_actual a where a.seleccion_id = $1 group by 1', [sel])).rows,
  jugadores: (await tx.query('select count(*)::int as n from pertenencia where seleccion_id = $1 and hasta is null', [sel])).rows[0].n,
  convocatorias: (await tx.query("select c.id, c.titulo, c.tipo, c.estado, (select count(*)::int from convocado x where x.convocatoria_id = c.id and x.estado not in ('baja','no_disponible','ausente')) as activos from convocatoria c where c.seleccion_id = $1 order by c.estado = 'borrador' desc, c.id desc limit 4", [sel])).rows,
  campeonato: (await tx.query("select id, nombre, estado, inicio::text as inicio, fin::text as fin from campeonato where seleccion_id = $1 and estado <> 'finalizado' order by inicio nulls last limit 1", [sel])).rows[0] || null,
  concentracion: (await tx.query("select id, titulo, estado, inicio::text as inicio, fin::text as fin from concentracion where seleccion_id = $1 and estado in ('planificada','en_curso') order by inicio limit 1", [sel])).rows[0] || null,
  incidencias: (await tx.query(`select 'concentración' as origen, i.descripcion, i.fecha::text as fecha from concentracion_incidencia i join concentracion c on c.id = i.concentracion_id where c.seleccion_id = $1 and not i.resuelta
      union all select 'campeonato', i.descripcion, i.fecha::text from campeonato_incidencia i join campeonato c on c.id = i.campeonato_id where c.seleccion_id = $1 and not i.resuelta order by fecha desc limit 5`, [sel])).rows,
  observaciones: (await tx.query(`select o.fecha::text as fecha, o.contexto, (select nombre || ' ' || apellidos from listar_jugadores() j where j.id = o.jugador_id) as jugador from observacion_jugador o
      where o.jugador_id in (select jugador_id from pertenencia where seleccion_id = $1 and hasta is null) order by o.fecha desc limit 5`, [sel])).rows,
  revisiones: (await tx.query(`select (select nombre || ' ' || apellidos from listar_jugadores() j where j.id = s.jugador_id) as jugador, s.proxima_observacion::text as fecha from scouting_jugador s
      where s.proxima_observacion is not null and s.jugador_id in (select jugador_id from pertenencia where seleccion_id = $1 and hasta is null) order by s.proxima_observacion limit 5`, [sel])).rows,
  sesiones: (await tx.query("select count(*)::int as n from sesion where seleccion_id = $1", [sel])).rows[0].n,
}))
export const calendarioGeneral = (uid) => como(uid, async (tx) => (await tx.query(`
  select 'evento' as origen, e.id::text as id, e.seleccion_id as sel, e.tipo, e.titulo, e.inicio::date::text as dia, e.inicio::text as inicio, e.fin::date::text as fin, e.lugar, e.fin::text as fin_ts from evento e
  union all select 'concentración', c.id::text, c.seleccion_id, 'concentracion', c.titulo, c.inicio::text, c.inicio::text, c.fin::text, null, null from concentracion c where c.estado <> 'cancelada'
  union all select 'campeonato', c.id::text, c.seleccion_id, 'campeonato', c.nombre, c.inicio::text, c.inicio::text, c.fin::text, null, null from campeonato c where c.inicio is not null
  union all select 'partido', p.id::text, p.seleccion_id, 'partido', 'Partido vs ' || coalesce(r.nombre, 'rival por confirmar'), p.fecha::text, p.fecha::text, p.fecha::text, null, null from partido p left join rival r on r.id = p.rival_id
  order by 6`)).rows)
export const permisosUsuario = (uid) => como(uid, async (tx) => ({
  miembro: (await tx.query('select m.seleccion_id, m.rol_tecnico, m.permisos from miembro m where m.usuario_id = auth.uid()')).rows,
  perfil: (await tx.query('select nombre, es_admin, ve_global, activo, ramas from perfil where id = auth.uid()')).rows[0] || null,
  catalogo: (await tx.query('select catalogo_permisos() as c')).rows[0].c,
  roles: (await Promise.all(['seleccionador', 'ayudante', 'preparador_fisico', 'analista', 'colaborador'].map(async (r) => [r, (await tx.query('select permisos_base_rol($1) as p', [r])).rows[0].p]))),
  grupos: (await tx.query('select ambito from grupo_trabajo where usuario_id = auth.uid()')).rows.map((r) => r.ambito),
}))

// ---------------- Entrenamiento: tareas y sesiones ----------------
export const TIPOS_TAREA = [['fisica', 'Física'], ['tecnica', 'Técnica'], ['tactica', 'Táctica'], ['integrada', 'Integrada'], ['cognitiva', 'Cognitiva'], ['juego_real', 'Juego real'], ['simplificado', 'Juego simplificado'], ['modificado', 'Juego modificado'], ['condicionado', 'Juego condicionado']]
export const OPOSICION = [['sin', 'Sin oposición'], ['pasiva', 'Oposición pasiva'], ['activa', 'Oposición activa'], ['condicionada', 'Oposición condicionada']]
export const VISIBILIDAD_TAREA = [['privado', 'Solo yo'], ['seleccion', 'Mi selección'], ['todas', 'Todas las selecciones']]
export const listarTareas = (uid) => como(uid, async (tx) => (await tx.query(
  `select t.*, (select nombre from perfil p where p.id = t.autor_id) as autor,
     coalesce((select json_agg(json_build_object('id', c.id, 'codigo', c.codigo, 'nombre', c.nombre) order by c.codigo) from tarea_concepto tc join concepto c on c.id = tc.concepto_id where tc.tarea_id = t.id), '[]') as conceptos
   from tarea t order by t.creado_en desc`)).rows)
const CAMPOS_TAREA = ['nombre', 'tipo', 'objetivo', 'contenidos_txt', 'n_jugadores', 'espacio', 'material', 'duracion_min', 'desarrollo', 'consignas', 'normas_provocacion', 'variantes', 'progresiones', 'errores_previstos', 'correcciones', 'oposicion', 'compromiso_motor', 'recuperacion', 'video_url', 'seleccion_id', 'visibilidad']
const valT = (t) => CAMPOS_TAREA.map((k) => (t[k] === '' || t[k] === undefined ? null : k === 'duracion_min' && t[k] !== null ? Number(t[k]) : t[k]))
export const crearTarea = (uid, t, conceptos = []) => como(uid, async (tx) => {
  const id = (await tx.query(`insert into tarea (${CAMPOS_TAREA.join(',')}) values (${CAMPOS_TAREA.map((_, i) => '$' + (i + 1)).join(',')}) returning id`, valT(t))).rows[0].id
  for (const c of conceptos) await tx.query('insert into tarea_concepto (tarea_id, concepto_id) values ($1,$2)', [id, c])
  return id
})
export const actualizarTarea = (uid, id, t, conceptos = []) => como(uid, async (tx) => {
  const r = await tx.query(`update tarea set ${CAMPOS_TAREA.map((k, i) => k + ' = $' + (i + 2)).join(', ')} where id = $1`, [id, ...valT(t)])
  if (!r.affectedRows) throw new Error('permission denied: row-level security')
  await tx.query('delete from tarea_concepto where tarea_id = $1', [id])
  for (const c of conceptos) await tx.query('insert into tarea_concepto (tarea_id, concepto_id) values ($1,$2)', [id, c])
})
export const borrarTarea = (uid, id) => como(uid, async (tx) => { const r = await tx.query('delete from tarea where id = $1', [id]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })
export const conceptosLista = (uid) => como(uid, async (tx) => (await tx.query('select id, codigo, nombre, nivel from concepto where estado <> \'retirado\' order by nivel, codigo')).rows)
export const listarSesiones = (uid, sel) => como(uid, async (tx) => (await tx.query(
  `select s.id, s.objetivo_principal, s.duracion_min, s.fecha::text as fecha, s.franja, s.visibilidad, s.registro_posterior, s.evento_id, e.titulo as evento, e.inicio::text as inicio,
     (select count(*)::int from sesion_tarea st where st.sesion_id = s.id) as tareas,
     (select nombre from perfil p where p.id = s.autor_id) as autor
   from sesion s left join evento e on e.id = s.evento_id where s.seleccion_id = $1 and not exists (select 1 from microciclo m where m.id = s.microciclo_id and m.plantilla) order by coalesce(e.inicio, now()) desc, s.id desc`, [sel])).rows)
export const detalleSesion = (uid, id) => como(uid, async (tx) => ({
  tareas: (await tx.query('select st.orden, st.duracion_min, t.id, t.nombre, t.objetivo, t.tipo, t.desarrollo, t.consignas, t.video_url from sesion_tarea st join tarea t on t.id = st.tarea_id where st.sesion_id = $1 order by st.orden', [id])).rows,
  conceptos: (await tx.query('select c.id, c.codigo, c.nombre from sesion_concepto sc join concepto c on c.id = sc.concepto_id where sc.sesion_id = $1 order by c.codigo', [id])).rows,
  eventos: (await tx.query("select e.id, e.titulo, e.inicio::text as inicio from evento e where e.seleccion_id = (select seleccion_id from sesion where id = $1) and e.tipo in ('entrenamiento','concentracion') order by e.inicio", [id])).rows,
}))
export const crearSesion = (uid, s) => como(uid, async (tx) => (await tx.query(
  "insert into sesion (seleccion_id, evento_id, objetivo_principal, duracion_min, visibilidad) values ($1,$2,$3,$4,$5) returning id",
  [s.seleccion, s.evento_id || null, s.objetivo, s.duracion ? Number(s.duracion) : null, s.visibilidad || 'seleccion'])).rows[0].id)
export const anadirTareaSesion = (uid, sid, tid, minutos) => como(uid, async (tx) => {
  const orden = (await tx.query('select coalesce(max(orden), 0) + 1 as n from sesion_tarea where sesion_id = $1', [sid])).rows[0].n
  await tx.query('insert into sesion_tarea (sesion_id, tarea_id, orden, duracion_min) values ($1,$2,$3,coalesce($4, (select duracion_min from tarea where id = $2)))', [sid, tid, orden, minutos ? Number(minutos) : null])
})
export const quitarTareaSesion = (uid, sid, tid, orden) => como(uid, (tx) => tx.query('delete from sesion_tarea where sesion_id=$1 and tarea_id=$2 and orden=$3', [sid, tid, orden]))
export const registroSesion = (uid, sid, registro) => como(uid, async (tx) => { const r = await tx.query('update sesion set registro_posterior = $2::jsonb where id = $1', [sid, JSON.stringify(registro)]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })
export const conceptosSesion = (uid, sid, ids) => como(uid, async (tx) => { await tx.query('delete from sesion_concepto where sesion_id=$1', [sid]); for (const c of ids) await tx.query('insert into sesion_concepto (sesion_id, concepto_id) values ($1,$2)', [sid, c]) })

// ---------------- Partidos, estadísticas y plantilla ----------------
export const listarPartidos = (uid, sel) => como(uid, async (tx) => ({
  partidos: (await tx.query(`select p.id, p.fecha::text as fecha, p.estado, p.goles_favor, p.goles_contra, p.local, p.jornada, r.nombre as rival, p.competicion, c.nombre as campeonato, p.resumen,
      (select count(*)::int from partido_jugador pj where pj.partido_id = p.id) as con_estadisticas
      from partido p left join rival r on r.id = p.rival_id left join campeonato c on c.id = p.campeonato_id where p.seleccion_id = $1 order by p.fecha desc`, [sel])).rows,
  equipo: (await tx.query('select * from estadisticas_equipo($1)', [sel])).rows[0] || null,
  rivales: (await tx.query('select id, nombre from rival order by nombre')).rows,
  dorsales: (await tx.query("select d.jugador_id, d.dorsal from dorsal_jugador d where d.seleccion_id = $1 and d.temporada_id = $2", [sel, TEMPORADA])).rows,
  jugadores: (await tx.query('select id, nombre, apellidos from listar_jugadores($1)', [sel])).rows,
}))
export const crearPartido = (uid, p) => como(uid, async (tx) => {
  let rid = (await tx.query('select id from rival where lower(nombre) = lower($1)', [p.rival])).rows[0]?.id
  if (!rid) rid = (await tx.query('insert into rival (nombre) values ($1) returning id', [p.rival])).rows[0].id
  const estado = p.gf !== undefined && p.gf !== null && p.gf !== '' ? 'jugado' : 'programado'
  return (await tx.query('insert into partido (seleccion_id, temporada_id, fecha, rival_id, competicion, local, estado, goles_favor, goles_contra, resumen) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id',
    [p.seleccion, TEMPORADA, p.fecha, rid, p.competicion || null, p.local === '' || p.local === undefined ? null : p.local === 'si', estado, estado === 'jugado' ? Number(p.gf) : null, estado === 'jugado' ? Number(p.gc) : null, p.resumen || null])).rows[0].id
})
export const estadisticasPartido = (uid, pid, jugadores) => como(uid, async (tx) => {
  const filas = []
  for (const j of jugadores) {   // la lectura pasa por la función con registro (una llamada por jugador)
    const r = (await tx.query('select * from leer_estadisticas_jugador($1) where partido_id = $2', [j.id, pid])).rows[0]
    if (r) filas.push({ ...j, ...r })
  }
  return filas
})
// Sin ON CONFLICT: la base solo deja leer (partido_id, jugador_id) de esta tabla, y un upsert exige leer el resto de columnas.
export const guardarEstadisticasJugador = (uid, pid, jid, e) => como(uid, async (tx) => {
  const v = [!!e.titular, e.minutos === '' || e.minutos === null || e.minutos === undefined ? null : Number(e.minutos), Number(e.goles) || 0, Number(e.asistencias) || 0, Number(e.faltas) || 0, Number(e.amarillas) || 0, Number(e.rojas) || 0]
  const r = await tx.query('update partido_jugador set titular=$3, minutos=$4, goles=$5, asistencias=$6, faltas=$7, amarillas=$8, rojas=$9 where partido_id=$1 and jugador_id=$2', [pid, jid, ...v])
  if (!r.affectedRows) await tx.query('insert into partido_jugador (partido_id, jugador_id, titular, minutos, goles, asistencias, faltas, amarillas, rojas) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [pid, jid, ...v])
  // Recuentos de portero (solo si vienen informados; la base de datos solo los admite en porteros)
  if ([e.tiros_recibidos, e.paradas, e.encajados].some((x) => x !== null && x !== undefined)) await tx.query('update partido_jugador set tiros_a_puerta_recibidos=$3, paradas=$4, goles_encajados=$5 where partido_id=$1 and jugador_id=$2', [pid, jid, e.tiros_recibidos ?? null, e.paradas ?? null, e.encajados ?? null])
  // Recuentos de fútbol sala: solo se tocan los que vienen informados (undefined = no se cambia; '' o null = borrar el dato)
  const FS = ['tiros', 'tiros_a_puerta', 'perdidas', 'recuperaciones'].filter((k) => e[k] !== undefined)
  if (FS.length) await tx.query(`update partido_jugador set ${FS.map((k, i) => k + ' = $' + (i + 3)).join(', ')} where partido_id=$1 and jugador_id=$2`, [pid, jid, ...FS.map((k) => (e[k] === '' || e[k] === null ? null : Number(e[k])))])
})
export const comparativaSeleccion = (uid, sel) => como(uid, async (tx) => (await tx.query(
  `select e.jugador_id, e.partidos, e.minutos, e.goles, e.asistencias, e.faltas, (select nombre || ' ' || apellidos from listar_jugadores($1) j where j.id = e.jugador_id) as jugador from estadisticas_seleccion($1) e`, [sel])).rows)
export const asignarDorsal = (uid, sel, jid, dorsal) => como(uid, async (tx) => {
  if (dorsal === '' || dorsal === null) { await tx.query('delete from dorsal_jugador where seleccion_id=$1 and temporada_id=$2 and jugador_id=$3', [sel, TEMPORADA, jid]); return }
  const r = await tx.query('update dorsal_jugador set dorsal=$4 where seleccion_id=$1 and temporada_id=$2 and jugador_id=$3', [sel, TEMPORADA, jid, Number(dorsal)])
  if (!r.affectedRows) await tx.query('insert into dorsal_jugador (jugador_id, seleccion_id, temporada_id, dorsal) values ($3,$1,$2,$4)', [sel, TEMPORADA, jid, Number(dorsal)])
})
export const dorsalesSeleccion = (uid, sel) => como(uid, async (tx) => (await tx.query('select jugador_id, dorsal from dorsal_jugador where seleccion_id = $1 and temporada_id = $2', [sel, TEMPORADA])).rows)

// ---------------- Rivales y scouting ----------------
export const listarRivales = (uid) => como(uid, async (tx) => (await tx.query(
  `select r.id, r.nombre, (select count(*)::int from scouting_rival s where s.rival_id = r.id) as fichas, (select max(s.fecha)::text from scouting_rival s where s.rival_id = r.id) as ultima,
     (select count(*)::int from partido p where p.rival_id = r.id) as partidos from rival r order by r.nombre`)).rows)
export const fichasRival = (uid, rid, sel) => como(uid, async (tx) => (await tx.query('select * from scouting_rival where rival_id = $1 and seleccion_id = $2 order by fecha desc, creado_en desc', [rid, sel])).rows)
export const crearRival = (uid, nombre) => como(uid, async (tx) => (await tx.query('insert into rival (nombre) values ($1) returning id', [nombre])).rows[0].id)
const CAMPOS_SC = ['fecha', 'fuente_observacion', 'sistema', 'defensa', 'altura_defensa', 'usa_portero_jugador', 'salida_presion', 'ataque_posicional', 'transicion_ofensiva', 'transicion_defensiva', 'abp_observadas', 'abp_defensivas', 'portero_jugador_uso', 'ritmo_y_gestion', 'fortalezas', 'debilidades', 'individualidades', 'recomendaciones']
export const crearFichaRival = (uid, rid, sel, f) => como(uid, (tx) => tx.query(
  `insert into scouting_rival (rival_id, seleccion_id, ${CAMPOS_SC.join(',')}) values ($1,$2,${CAMPOS_SC.map((_, i) => '$' + (i + 3)).join(',')})`,
  [rid, sel, ...CAMPOS_SC.map((k) => (f[k] === '' || f[k] === undefined ? null : k === 'usa_portero_jugador' ? f[k] === 'si' : f[k]))]))

// ---------------- Plan de partido ----------------
export const PLAN_CLAVES = [['contexto', 'Contexto y checklist'], ['rival', 'Lectura del rival'], ['objetivos', 'Objetivos del partido'], ['ataque', 'Ataque'], ['defensa', 'Defensa'], ['transiciones', 'Transiciones'], ['abp', 'Balón parado'],
  ['situaciones_especiales', 'Situaciones especiales (portero-jugador, superioridades…)'], ['quintetos', 'Quintetos por funciones (sin nombres)'], ['individualidades', 'Individualidades del rival (por función o dorsal)'], ['tiempos_y_faltas', 'Tiempos muertos y faltas'],
  ['banquillo', 'Gestión del banquillo'], ['ajustes', 'Ajustes durante el partido'], ['plan_b', 'Plan B'], ['mensajes', 'Mensajes clave'], ['descanso', 'Guion del descanso'], ['post', 'Análisis posterior']]
export const listarPlanes = (uid, sel) => como(uid, async (tx) => ({
  partidos: (await tx.query("select p.id, p.fecha::text as fecha, p.estado, p.rival_id, (select nombre from rival r where r.id = p.rival_id) as rival from partido p where p.seleccion_id = $1 order by p.fecha desc", [sel])).rows,
  planes: (await tx.query('select id, partido_id, secciones, opciones_mdj, abp_ids, estado, cerrado_en::text as cerrado_en from plan_partido where seleccion_id = $1', [sel])).rows,
  abp: (await tx.query("select id, nombre, familia from abp_jugada where estado = 'aprobada' order by nombre")).rows,
  mdj: (await tx.query("select o.id, o.titulo, o.categoria from mdj_seleccion s join mdj_opcion o on o.id = s.opcion_id where s.seleccion_id = $1 and s.temporada_id = $2 and s.decision = 'adoptada' order by o.titulo", [sel, TEMPORADA])).rows,
}))
export const guardarPlan = (uid, sel, pid, planId, secciones, abpIds, mdjIds) => como(uid, async (tx) => {
  const limpio = Object.fromEntries(Object.entries(secciones).filter(([, v]) => v && v.trim()))
  if (planId) {
    const r = await tx.query('update plan_partido set secciones=$2::jsonb, abp_ids=$3::uuid[], opciones_mdj=$4::uuid[] where id=$1', [planId, JSON.stringify(limpio), abpIds, mdjIds])
    if (!r.affectedRows) throw new Error('permission denied: row-level security')
    return planId
  }
  return (await tx.query('insert into plan_partido (partido_id, seleccion_id, secciones, abp_ids, opciones_mdj) values ($1,$2,$3::jsonb,$4::uuid[],$5::uuid[]) returning id', [pid, sel, JSON.stringify(limpio), abpIds, mdjIds])).rows[0].id
})
export const cerrarPlan = (uid, id) => como(uid, (tx) => tx.query('select cerrar_plan_partido($1)', [id]))

// ---------------- Balón parado (ABP) ----------------
export const FAMILIAS_ABP = [['saque_banda', 'Saque de banda'], ['esquina', 'Saque de esquina'], ['falta', 'Falta'], ['saque_centro', 'Saque de centro'], ['saque_porteria', 'Saque de portería'], ['portero_jugador', 'Portero-jugador'], ['defensa_abp', 'Defensa de ABP']]
export const listarAbp = (uid) => como(uid, async (tx) => ({
  jugadas: (await tx.query(`select a.*, (select nombre from perfil p where p.id = a.propuesta_por) as autor from abp_jugada a order by a.estado, a.familia, a.nombre`)).rows,
  grupo: (await tx.query("select es_grupo('abp') as g")).rows[0].g,
}))
export const proponerAbp = (uid, a) => como(uid, async (tx) => (await tx.query(
  `insert into abp_jugada (familia, nombre, descripcion, objetivo, lectura_defensa, selecciones, nivel, variantes, errores_previstos, correcciones) values ($1,$2,$3,$4,$5::text[],$6::text[],$7,$8,$9,$10) returning id`,
  [a.familia, a.nombre, a.descripcion || null, a.objetivo || null, a.lectura_defensa || [], a.selecciones || [], a.nivel || null, a.variantes || null, a.errores_previstos || null, a.correcciones || null])).rows[0].id)
export const decidirAbp = (uid, id, estado, acta) => como(uid, (tx) => tx.query('select decidir_abp($1,$2,$3)', [id, estado, acta]))

// ---------------- Modelo de juego ----------------
export const cargarMdj = (uid, sel) => como(uid, async (tx) => ({
  opciones: (await tx.query('select id, codigo, categoria, grupo, titulo, descripcion, fuente, origen, estado, acta_ref from mdj_opcion order by categoria, codigo')).rows,
  decisiones: (await tx.query('select opcion_id, decision, nota from mdj_seleccion where seleccion_id = $1 and temporada_id = $2', [sel, TEMPORADA])).rows,
  grupo: (await tx.query("select es_grupo('mdj') as g")).rows[0].g,
}))
export const decidirMdjSeleccion = (uid, sel, opcion, decision, nota) => como(uid, async (tx) => {
  if (!decision) { await tx.query('delete from mdj_seleccion where seleccion_id=$1 and temporada_id=$2 and opcion_id=$3', [sel, TEMPORADA, opcion]); return }
  await tx.query(`insert into mdj_seleccion (seleccion_id, temporada_id, opcion_id, decision, nota) values ($1,$2,$3,$4,$5)
     on conflict (seleccion_id, temporada_id, opcion_id) do update set decision = excluded.decision, nota = excluded.nota`, [sel, TEMPORADA, opcion, decision, nota || null])
})
export const proponerOpcionMdj = (uid, o) => como(uid, (tx) => tx.query('insert into mdj_opcion (categoria, grupo, titulo, descripcion, fuente) values ($1,$2,$3,$4,$5)', [o.categoria, o.grupo || null, o.titulo, o.descripcion || null, o.fuente]))
export const validarMdj = (uid, id, estado, acta) => como(uid, (tx) => tx.query('select validar_mdj($1,$2,$3)', [id, estado, acta]))

// ---------------- Informes de la selección ----------------
export const informesSeleccion = (uid, sel) => como(uid, async (tx) => (await tx.query(
  `select i.id, i.jugador_id, i.tipo, i.titulo, i.estado, i.version, i.creado_en::text as creado_en, i.cerrado_en::text as cerrado_en, (select nombre from perfil p where p.id = i.autor_id) as autor,
     (select nombre || ' ' || apellidos from listar_jugadores($1) j where j.id = i.jugador_id) as jugador
   from informe_jugador i where i.jugador_id in (select jugador_id from pertenencia where seleccion_id = $1 and hasta is null) order by i.creado_en desc`, [sel])).rows)
export const informesColectivos = (uid, sel) => como(uid, async (tx) => (await tx.query(
  `select id, tipo, titulo, estado, periodo_desde::text as desde, periodo_hasta::text as hasta, creado_en::text as creado_en, (select nombre from perfil p where p.id = autor_id) as autor from informe where seleccion_id = $1 and tipo <> 'individual' order by creado_en desc`, [sel])).rows)
export const leerInformeColectivo = (uid, id) => como(uid, async (tx) => (await tx.query('select * from leer_informe($1)', [id])).rows[0] || null)
export const crearInformeColectivo = (uid, i) => como(uid, async (tx) => (await tx.query(
  'insert into informe (tipo, seleccion_id, temporada_id, titulo, periodo_desde, periodo_hasta, secciones) values ($1,$2,$3,$4,$5,$6,$7::jsonb) returning id',
  [i.tipo, i.seleccion, TEMPORADA, i.titulo, i.desde || null, i.hasta || null, JSON.stringify(i.secciones)])).rows[0].id)
export const cerrarInformeColectivo = (uid, id) => como(uid, (tx) => tx.query('select cerrar_informe($1)', [id]))

// ---------------- Importar calendario (.ics) ----------------
export const importarEventos = (uid, sel, eventos) => como(uid, async (tx) => {
  for (const e of eventos) await tx.query("insert into evento (seleccion_id, tipo, titulo, inicio, fin, lugar) values ($1,$2,$3,$4,$5,$6)", [sel, e.tipo || 'otro', e.titulo, e.inicio, e.fin || null, e.lugar || null])
  return eventos.length
})

// Actividad de observación (dashboard de scouting). Todo sale de observacion_jugador y respeta los permisos de quien consulta.
export const actividadScouting = (uid) => como(uid, async (tx) => ({
  total: (await tx.query('select count(*)::int as n from observacion_jugador')).rows[0].n,
  porMes: (await tx.query("select to_char(date_trunc('month', fecha), 'YYYY-MM') as mes, count(*)::int as n from observacion_jugador where fecha >= date_trunc('month', current_date) - interval '11 months' group by 1 order by 1")).rows,
  porObservador: (await tx.query("select coalesce((select nombre from perfil p where p.id = o.observador_id), 'Observador no visible') as nombre, count(*)::int as n from observacion_jugador o group by 1 order by 2 desc limit 8")).rows,
  ultimas: (await tx.query("select o.fecha::text as fecha, o.contexto, j.id as jugador_id, j.nombre || ' ' || j.apellidos as jugador from observacion_jugador o join listar_jugadores() j on j.id = o.jugador_id order by o.fecha desc, o.creada_en desc limit 6")).rows,
}))

// ---------------- Modelo de juego (constructor) ----------------
export const MOMENTOS = [['of_posicional', 'Ataque posicional'], ['of_transicion', 'Transición ofensiva'], ['df_posicional', 'Defensa posicional'], ['df_transicion', 'Transición defensiva'],
  ['abp_of', 'Balón parado ofensivo'], ['abp_df', 'Balón parado defensivo'], ['portero_jugador', 'Portero-jugador'], ['superioridad', 'Superioridad numérica'], ['inferioridad', 'Inferioridad numérica'], ['transversal', 'Transversal (todo el juego)']]
export const PUESTOS = [['portero', 'Portero'], ['cierre', 'Cierre'], ['ala', 'Ala'], ['pivot', 'Pívot'], ['universal', 'Universal']]
export const FUENTES_DATO = [['estadistica_partido', 'Estadística de partido'], ['observacion', 'Observación'], ['video', 'Vídeo'], ['otro', 'Otra']]
export const listarModelos = (uid, sel) => como(uid, async (tx) => ({
  puede: (await tx.query('select puede_editar_modelo($1::text) as p', [sel])).rows[0].p,
  filas: (await tx.query(
    `select id, version, titulo, estado, nota_version, acta_ref, publicado_en::text as publicado_en, creado_en::text as creado_en, marco_id,
       (select version from modelo_juego x where x.id = m.marco_id) as marco_version,
       (select count(*)::int from modelo_elemento e where e.modelo_id = m.id) as elementos
     from modelo_juego m where seleccion_id is not distinct from $1::text and temporada_id = $2 order by version desc`, [sel, TEMPORADA])).rows,
  marco: (await tx.query("select id, version from modelo_juego where ambito = 'nacional' and temporada_id = $1 and estado = 'publicado'", [TEMPORADA])).rows[0] || null,
}))
export const detalleModelo = (uid, mid) => como(uid, async (tx) => {
  const m = (await tx.query('select id, ambito, seleccion_id, marco_id, version, titulo, identidad, estilo, nota_version, estado, acta_ref, publicado_en::text as publicado_en from modelo_juego where id = $1', [mid])).rows[0]
  if (!m) return null
  return {
    modelo: m,
    puede: (await tx.query('select puede_editar_modelo($1::text) as p', [m.seleccion_id])).rows[0].p,
    elementos: (await tx.query('select id, tipo, momento, padre_id, titulo, descripcion, puesto, medida, fuente_dato, opcion_id, etapa_desde, origen_id, orden from modelo_elemento where modelo_id = $1 order by momento, orden, creado_en', [mid])).rows,
    cobertura: Object.fromEntries((await tx.query('select elemento_id, tareas, sesiones from cobertura_modelo($1)', [mid])).rows.map((r) => [r.elemento_id, r])),
    vinculos: (await tx.query('select et.elemento_id, t.id as tarea_id, t.nombre from modelo_elemento_tarea et join modelo_elemento e on e.id = et.elemento_id join tarea t on t.id = et.tarea_id where e.modelo_id = $1 order by t.nombre', [mid])).rows,
    tareas: (await tx.query('select id, nombre from tarea order by nombre')).rows,
    opciones: (await tx.query("select id, codigo, categoria, titulo from mdj_opcion where estado <> 'retirada' order by categoria, titulo")).rows,
  }
})
export const crearModelo = (uid, sel, m) => como(uid, async (tx) => (await tx.query('insert into modelo_juego (ambito, seleccion_id, temporada_id, titulo, identidad, estilo) values ($1,$2,$3,$4,$5,$6) returning id', [sel ? 'seleccion' : 'nacional', sel || null, TEMPORADA, m.titulo, m.identidad || null, m.estilo || null])).rows[0].id)
export const actualizarModelo = (uid, mid, m) => como(uid, async (tx) => { const r = await tx.query('update modelo_juego set titulo=$2, identidad=$3, estilo=$4, nota_version=$5 where id=$1', [mid, m.titulo, m.identidad || null, m.estilo || null, m.nota_version || null]); if (!r.affectedRows) throw new Error('row-level security: solo se edita el borrador') })
export const borrarModelo = (uid, mid) => como(uid, async (tx) => { const r = await tx.query('delete from modelo_juego where id = $1', [mid]); if (!r.affectedRows) throw new Error('row-level security: solo se borra un borrador') })
export const crearElemento = (uid, mid, e) => como(uid, (tx) => tx.query(
  'insert into modelo_elemento (modelo_id, tipo, momento, padre_id, titulo, descripcion, puesto, medida, fuente_dato, opcion_id, etapa_desde, orden) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
  [mid, e.tipo, e.momento || 'transversal', e.padre_id || null, e.titulo, e.descripcion || null, e.tipo === 'rol' ? e.puesto : null, e.tipo === 'indicador' ? e.medida : null, e.tipo === 'indicador' ? e.fuente_dato : null, e.opcion_id || null, e.etapa_desde || null, e.orden || 0]))
export const actualizarElemento = (uid, id, e) => como(uid, async (tx) => { const r = await tx.query('update modelo_elemento set momento=$2, titulo=$3, descripcion=$4, puesto=$5, medida=$6, fuente_dato=$7, opcion_id=$8, etapa_desde=$9 where id=$1', [id, e.momento, e.titulo, e.descripcion || null, e.puesto || null, e.medida || null, e.fuente_dato || null, e.opcion_id || null, e.etapa_desde || null]); if (!r.affectedRows) throw new Error('row-level security') })
export const borrarElemento = (uid, id) => como(uid, async (tx) => { const r = await tx.query('delete from modelo_elemento where id = $1', [id]); if (!r.affectedRows) throw new Error('row-level security') })
export const vincularTareaModelo = (uid, elemento, tarea) => como(uid, (tx) => tx.query('insert into modelo_elemento_tarea (elemento_id, tarea_id) values ($1,$2) on conflict do nothing', [elemento, tarea]))
export const desvincularTareaModelo = (uid, elemento, tarea) => como(uid, (tx) => tx.query('delete from modelo_elemento_tarea where elemento_id=$1 and tarea_id=$2', [elemento, tarea]))
export const publicarModelo = (uid, mid, nota, acta) => como(uid, (tx) => tx.query('select publicar_modelo($1,$2,$3)', [mid, nota || null, acta || null]))
export const nuevaVersionModelo = (uid, mid) => como(uid, async (tx) => (await tx.query('select nueva_version_modelo($1) as id', [mid])).rows[0].id)

export const derivarModelo = (uid, sel) => como(uid, async (tx) => (await tx.query('select derivar_modelo_desde_marco($1,$2) as r', [sel, TEMPORADA])).rows[0].r)
export const cargarEtapas = (uid) => como(uid, async (tx) => ({
  etapas: [['iniciacion', 'Iniciación'], ['desarrollo', 'Desarrollo'], ['tecnificacion', 'Tecnificación'], ['perfeccionamiento', 'Perfeccionamiento']].map(([id, nombre]) => ({ id, nombre })),
  asignadas: Object.fromEntries((await tx.query('select seleccion_id, etapa_id, nota from seleccion_etapa where validado')).rows.map((r) => [r.seleccion_id, r])),
  admin: (await tx.query('select es_admin() as a')).rows[0].a,
}))
export const asignarEtapa = (uid, sel, etapa, nota) => como(uid, (tx) => tx.query('select admin_asignar_etapa($1,$2,$3)', [sel, etapa, nota || null]))
export const quitarEtapa = (uid, sel) => como(uid, (tx) => tx.query('select admin_quitar_etapa($1)', [sel]))

// Estadísticas de partido de un jugador (lectura registrada por la base de datos). Los porteros tienen además sus recuentos propios.
export const estadisticasJugador = (uid, jid, porta) => como(uid, async (tx) => ({
  campo: (await tx.query('select partido_id, fecha::text as fecha, rival, competicion, seleccion_id, titular, minutos, goles, asistencias, faltas, amarillas, rojas, tiros, tiros_a_puerta, perdidas, recuperaciones from leer_estadisticas_jugador($1)', [jid])).rows,
  portero: porta ? (await tx.query('select partido_id, fecha::text as fecha, rival, competicion, seleccion_id, minutos, tiros_a_puerta_recibidos, paradas, goles_encajados, minutos_portero_jugador from leer_estadisticas_portero($1)', [jid])).rows : [],
}))

// Búsqueda global: jugadores (con la visibilidad de quien busca; la lectura queda registrada), tareas visibles y rivales.
export const buscarGlobal = (uid, texto) => como(uid, async (tx) => {
  const p = '%' + texto.replace(/[\\%_]/g, (c) => '\\' + c) + '%'
  return {
    jugadores: (await tx.query("select id, nombre, apellidos, demarcacion_principal, club_actual from listar_jugadores() where (nombre || ' ' || apellidos || ' ' || coalesce(club_actual, '')) ilike $1 order by apellidos limit 8", [p])).rows,
    tareas: (await tx.query('select id, nombre from tarea where nombre ilike $1 order by nombre limit 6', [p])).rows,
    rivales: (await tx.query('select id, nombre from rival where nombre ilike $1 order by nombre limit 6', [p])).rows,
  }
})

// Ayuda a la decisión de convocatoria: por jugador de la selección, lo registrado (todo con los permisos de quien consulta).
export const hojaDecision = (uid, sel) => como(uid, async (tx) => {
  const js = (await tx.query('select j.id, j.nombre, j.apellidos, j.demarcacion_principal, j.club_actual, j.porta from listar_jugadores($1) j order by j.apellidos, j.nombre', [sel])).rows
  const obs = Object.fromEntries((await tx.query('select jugador_id, count(*)::int as n, max(fecha)::text as ultima from observacion_jugador group by jugador_id')).rows.map((r) => [r.jugador_id, r]))
  const seg = Object.fromEntries((await tx.query('select jugador_id, estado from seguimiento_actual where seleccion_id = $1 and temporada_id = $2', [sel, TEMPORADA])).rows.map((r) => [r.jugador_id, r.estado]))
  const conv = Object.fromEntries((await tx.query("select cd.jugador_id, count(*)::int as n from convocado cd join convocatoria c on c.id = cd.convocatoria_id where c.seleccion_id = $1 and c.estado <> 'borrador' and cd.estado not in ('baja','no_disponible','ausente') group by 1", [sel])).rows.map((r) => [r.jugador_id, r.n]))
  const est = Object.fromEntries((await tx.query('select jugador_id, partidos, minutos from estadisticas_seleccion($1)', [sel])).rows.map((r) => [r.jugador_id, r]))
  return js.map((j) => ({ ...j, nObs: obs[j.id]?.n || 0, ultimaObs: obs[j.id]?.ultima || null, estado: seg[j.id] || null, convocatorias: conv[j.id] || 0, partidos: est[j.id] ? Number(est[j.id].partidos) : 0, minutos: est[j.id] ? Number(est[j.id].minutos) : null }))
})

// ---------------- Coordinación y dirección metodológica (migración 31) ----------------
export const ETAPAS = [['iniciacion', 'Iniciación'], ['desarrollo', 'Desarrollo'], ['tecnificacion', 'Tecnificación'], ['perfeccionamiento', 'Perfeccionamiento']]
export const rolesDireccion = (uid) => como(uid, async (tx) => (await tx.query("select es_grupo('metodologia') as metodologia, es_grupo('mdj') as mdj, es_admin() as admin, ve_global() as global, es_auditor() as auditor, es_personal() as personal")).rows[0])
export const cumplimientoSelecciones = (uid) => como(uid, async (tx) => (await tx.query('select seleccion_id, nombre, etapa, jugadores, modelo_version, hay_borrador, derivado_del_marco, sin_ficha_scouting, revisiones_vencidas, incidencias_abiertas, convocatorias_publicadas, proximo_evento, proximo_inicio::text as proximo_inicio from cumplimiento_selecciones($1)', [TEMPORADA])).rows)
export const conflictosCalendario = (uid, dias = 90) => como(uid, async (tx) => (await tx.query(
  `select c.tipo, c.evento_a, c.evento_b, c.seleccion_a, c.seleccion_b, c.titulo_a, c.titulo_b, c.inicio::text as inicio, c.referencia,
     case c.tipo when 'jugador' then (select j.nombre || ' ' || j.apellidos from listar_jugadores() j where j.id = c.referencia) when 'tecnico' then (select p.nombre from perfil p where p.id = c.referencia) end as quien
   from conflictos_calendario(now(), now() + ($1 || ' days')::interval) c`, [String(dias)])).rows)
export const propuestasPromocion = (uid) => como(uid, async (tx) => (await tx.query(
  `select x.jugador_id, x.seleccion_actual, x.anio_nacimiento, x.anio_limite, x.candidatas, (select j.nombre || ' ' || j.apellidos from listar_jugadores() j where j.id = x.jugador_id) as jugador from propuestas_promocion($1) x`, [TEMPORADA])).rows)
export const pasarJugador = (uid, jid, destino) => como(uid, (tx) => tx.query('select pasar_jugador($1,$2,$3)', [jid, destino, TEMPORADA]))
export const registroAccesos = (uid, { dias = 30, jugador = null, usuario = null } = {}) => como(uid, async (tx) => ({
  accesos: (await tx.query("select a.id, a.en::text as en, a.usuario, a.jugador, a.ambito, a.n from consultar_accesos($1,$2, now() - ($3 || ' days')::interval, now()) a", [jugador, usuario, String(dias)])).rows,
  anomalias: (await tx.query('select usuario, jugadores_distintos::int as jugadores_distintos, listado_maximo from anomalias_acceso(24, 50)')).rows,
}))
export const implantacionModelo = (uid) => como(uid, async (tx) => (await tx.query('select seleccion_id, nombre, estado, version, derivado_del_marco, marco_version, elementos, con_tarea from implantacion_modelo($1)', [TEMPORADA])).rows)

export const tareasRecomendadas = (uid) => como(uid, async (tx) => ({
  filas: (await tx.query(`select r.tarea_id, r.estado, r.etapa, r.acta_ref, r.nota, r.propuesta_en::text as propuesta_en, r.decidido_en::text as decidido_en, t.nombre, t.objetivo, t.tipo, t.duracion_min, t.seleccion_id,
      (select p.nombre from perfil p where p.id = r.propuesta_por) as proponente
      from tarea_recomendada r left join tarea t on t.id = r.tarea_id order by r.estado, r.etapa nulls first, t.nombre`)).rows,
  mias: (await tx.query("select t.id, t.nombre from tarea t where t.autor_id = auth.uid() and t.visibilidad not in ('privado','usuarios') and not exists (select 1 from tarea_recomendada r where r.tarea_id = t.id and r.estado <> 'retirada') order by t.nombre")).rows,
}))
export const proponerTareaRecomendada = (uid, tarea, etapa) => como(uid, (tx) => tx.query('select proponer_tarea_recomendada($1,$2)', [tarea, etapa || null]))
export const decidirTareaRecomendada = (uid, tarea, estado, etapa, acta, nota) => como(uid, (tx) => tx.query('select decidir_tarea_recomendada($1,$2,$3,$4,$5)', [tarea, estado, etapa || null, acta, nota || null]))

export const listarExpectativas = (uid) => como(uid, async (tx) => ({
  filas: (await tx.query('select e.id, e.etapa, e.concepto_id, (select c.nombre from concepto c where c.id = e.concepto_id) as concepto, e.titulo, e.descripcion, e.estado, e.acta_ref from expectativa_etapa e order by e.etapa, e.titulo')).rows,
  conceptos: (await tx.query('select id, codigo, nombre from concepto order by codigo')).rows,
}))
export const crearExpectativa = (uid, x) => como(uid, (tx) => tx.query('insert into expectativa_etapa (etapa, concepto_id, titulo, descripcion) values ($1,$2,$3,$4)', [x.etapa, x.concepto_id || null, x.titulo, x.descripcion || null]))
export const actualizarExpectativa = (uid, id, x) => como(uid, async (tx) => { const r = await tx.query('update expectativa_etapa set etapa=$2, concepto_id=$3, titulo=$4, descripcion=$5 where id=$1', [id, x.etapa, x.concepto_id || null, x.titulo, x.descripcion || null]); if (!r.affectedRows) throw new Error('row-level security: solo se edita un borrador') })
export const borrarExpectativa = (uid, id) => como(uid, async (tx) => { const r = await tx.query('delete from expectativa_etapa where id = $1', [id]); if (!r.affectedRows) throw new Error('row-level security: solo se borra un borrador') })
export const decidirExpectativa = (uid, id, estado, acta) => como(uid, (tx) => tx.query('select decidir_expectativa($1,$2,$3)', [id, estado, acta]))
export const avanceExpectativas = (uid) => como(uid, async (tx) => (await tx.query('select expectativa_id, seleccion_id, tareas, sesiones from avance_expectativas()')).rows)

export const listarFormacion = (uid) => como(uid, async (tx) => ({
  yo: (await tx.query('select auth.uid() as id')).rows[0].id,
  recursos: (await tx.query('select id, titulo, tipo, descripcion, enlace, etapa, tema from formacion_recurso order by creado_en desc')).rows,
  vistos: (await tx.query('select v.recurso_id, v.usuario_id, (select p.nombre from perfil p where p.id = v.usuario_id) as usuario, v.visto_en::text as visto_en, v.nota from formacion_visto v order by v.visto_en desc')).rows,
}))
export const crearRecursoFormacion = (uid, r) => como(uid, (tx) => tx.query('insert into formacion_recurso (titulo, tipo, descripcion, enlace, etapa, tema) values ($1,$2,$3,$4,$5,$6)', [r.titulo, r.tipo, r.descripcion || null, r.enlace || null, r.etapa || null, r.tema || null]))
export const borrarRecursoFormacion = (uid, id) => como(uid, async (tx) => { const r = await tx.query('delete from formacion_recurso where id = $1', [id]); if (!r.affectedRows) throw new Error('row-level security') })
export const marcarVisto = (uid, rid, nota) => como(uid, (tx) => tx.query('insert into formacion_visto (recurso_id, nota) values ($1,$2) on conflict do nothing', [rid, nota || null]))
export const desmarcarVisto = (uid, rid) => como(uid, (tx) => tx.query('delete from formacion_visto where recurso_id = $1 and usuario_id = auth.uid()', [rid]))

// ---------------- Cuerpo técnico en concentración y torneo (migración 32) ----------------
export const registroSesionDetalle = (uid, sid) => como(uid, async (tx) => ({
  tareas: (await tx.query(`select st.orden, st.duracion_min, t.id as tarea_id, t.nombre, r.estado, r.minutos_reales, r.nota
      from sesion_tarea st join tarea t on t.id = st.tarea_id
      left join sesion_tarea_registro r on r.sesion_id = st.sesion_id and r.tarea_id = st.tarea_id and r.orden = st.orden
      where st.sesion_id = $1 order by st.orden`, [sid])).rows,
  planificados: (await tx.query('select concepto_id from sesion_concepto where sesion_id = $1', [sid])).rows.map((r) => r.concepto_id),
  reales: (await tx.query('select concepto_id from sesion_concepto_real where sesion_id = $1', [sid])).rows.map((r) => r.concepto_id),
  conceptos: (await tx.query("select id, codigo, nombre from concepto where estado <> 'retirado' order by codigo")).rows,
}))
export const guardarRegistroTarea = (uid, sid, tid, orden, r) => como(uid, async (tx) => {
  if (!r.estado) { await tx.query('delete from sesion_tarea_registro where sesion_id=$1 and tarea_id=$2 and orden=$3', [sid, tid, orden]); return }
  await tx.query(`insert into sesion_tarea_registro (sesion_id, tarea_id, orden, estado, minutos_reales, nota) values ($1,$2,$3,$4,$5,$6)
      on conflict (sesion_id, tarea_id, orden) do update set estado = excluded.estado, minutos_reales = excluded.minutos_reales, nota = excluded.nota`,
    [sid, tid, orden, r.estado, r.minutos_reales === '' || r.minutos_reales == null ? null : Number(r.minutos_reales), r.nota || null])
})
export const guardarConceptosReales = (uid, sid, ids) => como(uid, async (tx) => {
  await tx.query('delete from sesion_concepto_real where sesion_id = $1', [sid])
  for (const c of ids) await tx.query('insert into sesion_concepto_real (sesion_id, concepto_id) values ($1,$2)', [sid, c])
})
export const trabajoRealConceptos = (uid, sel) => como(uid, async (tx) => (await tx.query('select concepto_id, codigo, nombre, sesiones, ultima::text as ultima from trabajo_real_conceptos($1)', [sel])).rows)

export const minutosConcentracion = (uid, cid) => como(uid, async (tx) => (await tx.query('select jugador_id, nombre, previstos, jugados, partidos_con_minutos, partidos_jugados from minutos_concentracion($1)', [cid])).rows)
export const guardarMinutosPrevistos = (uid, cid, jid, minutos) => como(uid, async (tx) => {
  if (minutos === '' || minutos == null) { await tx.query('delete from minutos_previstos where concentracion_id=$1 and jugador_id=$2', [cid, jid]); return }
  await tx.query(`insert into minutos_previstos (concentracion_id, jugador_id, minutos) values ($1,$2,$3)
      on conflict (concentracion_id, jugador_id) do update set minutos = excluded.minutos`, [cid, jid, Number(minutos)])
})

export const leerQuintetos = (uid, pid) => como(uid, async (tx) => (await tx.query('select id, parte, jugadores, nombres, segundos, goles_favor, goles_contra from leer_quintetos($1)', [pid])).rows)
export const crearQuinteto = (uid, pid, q) => como(uid, (tx) => tx.query('insert into partido_quinteto (partido_id, parte, jugadores, segundos, goles_favor, goles_contra) values ($1,$2,$3::uuid[],$4,$5,$6)',
  [pid, Number(q.parte), '{' + q.jugadores.join(',') + '}', Number(q.segundos), Number(q.goles_favor || 0), Number(q.goles_contra || 0)]))
export const borrarQuinteto = (uid, id) => como(uid, async (tx) => { const r = await tx.query('delete from partido_quinteto where id = $1', [id]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })
export const resumenQuintetos = (uid, sel, desde, hasta) => como(uid, async (tx) => (await tx.query('select jugadores, nombres, partidos, segundos, goles_favor, goles_contra from resumen_quintetos($1,$2,$3)', [sel, desde || null, hasta || null])).rows)

export const leerEquipoPortero = (uid, pid) => como(uid, async (tx) => (await tx.query('select pjug_goles_favor, pjug_goles_contra, pjug_perdidas from partido where id = $1', [pid])).rows[0] || {})
export const guardarEquipoPortero = (uid, pid, v) => como(uid, async (tx) => {
  const n = (x) => (x === '' || x == null ? null : Number(x))
  const r = await tx.query('update partido set pjug_goles_favor=$2, pjug_goles_contra=$3, pjug_perdidas=$4 where id=$1', [pid, n(v.pjug_goles_favor), n(v.pjug_goles_contra), n(v.pjug_perdidas)])
  if (!r.affectedRows) throw new Error('permission denied: row-level security')
})
export const contenidosPortero = (uid) => como(uid, async (tx) => (await tx.query("select id, codigo, titulo from contenido_metodologico where codigo like 'POR.%' order by codigo")).rows)
export const leerTrabajoPortero = (uid, jid) => como(uid, async (tx) => (await tx.query('select id, fecha::text as fecha, seleccion_id, codigo, contenido, minutos, nota from leer_trabajo_portero($1)', [jid])).rows)
export const crearTrabajoPortero = (uid, t) => como(uid, (tx) => tx.query('insert into portero_trabajo (jugador_id, seleccion_id, fecha, contenido_id, minutos, nota) values ($1,$2,$3,$4,$5,$6)',
  [t.jugador_id, t.seleccion_id, t.fecha, t.contenido_id, t.minutos ? Number(t.minutos) : null, t.nota || null]))
export const borrarTrabajoPortero = (uid, id) => como(uid, async (tx) => { const r = await tx.query('delete from portero_trabajo where id = $1', [id]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })

export const listarClips = (uid, sel) => como(uid, async (tx) => ({
  clips: (await tx.query(`select c.id, c.titulo, c.url, c.inicio_seg, c.fin_seg, c.nota, c.jugador_id, c.partido_id, c.concepto_id,
      (select j.nombre || ' ' || j.apellidos from listar_jugadores() j where j.id = c.jugador_id) as jugador,
      (select k.nombre from concepto k where k.id = c.concepto_id) as concepto,
      (select r.nombre || ' · ' || p.fecha::text from partido p left join rival r on r.id = p.rival_id where p.id = c.partido_id) as partido
      from clip_video c where c.seleccion_id = $1 order by c.registrado_en desc`, [sel])).rows,
  conceptos: (await tx.query("select id, codigo, nombre from concepto where estado <> 'retirado' order by codigo")).rows,
  partidos: (await tx.query("select p.id, p.fecha::text as fecha, r.nombre as rival from partido p left join rival r on r.id = p.rival_id where p.seleccion_id = $1 order by p.fecha desc limit 40", [sel])).rows,
  jugadores: (await tx.query("select j.id, j.nombre, j.apellidos from listar_jugadores() j join pertenencia pe on pe.jugador_id = j.id and pe.hasta is null where pe.seleccion_id = $1 order by j.apellidos", [sel])).rows,
}))
export const crearClip = (uid, c) => como(uid, (tx) => tx.query('insert into clip_video (seleccion_id, partido_id, titulo, url, inicio_seg, fin_seg, jugador_id, concepto_id, autorizado, nota) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
  [c.seleccion, c.partido_id || null, c.titulo, c.url, Number(c.inicio_seg || 0), c.fin_seg === '' || c.fin_seg == null ? null : Number(c.fin_seg), c.jugador_id || null, c.concepto_id || null, !!c.autorizado, c.nota || null]))
export const borrarClip = (uid, id) => como(uid, async (tx) => { const r = await tx.query('delete from clip_video where id = $1', [id]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })

export const listarFeedback = (uid, jid) => como(uid, async (tx) => (await tx.query(
  `select id, seleccion_id, fecha::text as fecha, contexto, fortaleza, mejora_1, mejora_2, mejora_3, estado, autor_id, (select nombre from perfil p where p.id = autor_id) as autor, auth.uid() as yo
   from feedback_jugador where jugador_id = $1 order by fecha desc, creado_en desc`, [jid])).rows)
export const crearFeedback = (uid, f) => como(uid, (tx) => tx.query('insert into feedback_jugador (jugador_id, seleccion_id, temporada_id, fecha, contexto, fortaleza, mejora_1, mejora_2, mejora_3) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
  [f.jugador_id, f.seleccion_id, TEMPORADA, f.fecha, f.contexto, f.fortaleza || null, f.mejora_1, f.mejora_2 || null, f.mejora_3 || null]))
export const cerrarFeedback = (uid, id) => como(uid, (tx) => tx.query('select cerrar_feedback_jugador($1)', [id]))
export const borrarFeedback = (uid, id) => como(uid, async (tx) => { const r = await tx.query('delete from feedback_jugador where id = $1', [id]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })

// ---------------- Continuidad entre ventanas y red de seguimiento (migración 33) ----------------
export const repartoVentanas = (uid, sel) => como(uid, async (tx) => (await tx.query(
  'select elemento_id, elemento, tipo, momento, concentracion_id, ventana, inicio::text as inicio, estado, planificado, trabajado from reparto_ventanas($1,$2)', [sel, TEMPORADA])).rows)
export const planificarElemento = (uid, cid, eid, activar) => como(uid, (tx) => (activar
  ? tx.query('insert into concentracion_elemento (concentracion_id, elemento_id) values ($1,$2) on conflict do nothing', [cid, eid])
  : tx.query('delete from concentracion_elemento where concentracion_id=$1 and elemento_id=$2', [cid, eid])))

export const arranqueConcentracion = (uid, cid) => como(uid, async (tx) => {
  const c = (await tx.query('select id, seleccion_id, titulo, inicio::text as inicio, fin::text as fin from concentracion where id = $1', [cid])).rows[0]
  if (!c) return null
  const prev = (await tx.query("select id, titulo, inicio::text as inicio, fin::text as fin, convocatoria_id, objetivos_cumplidos, aspectos_mejora, conclusiones from concentracion where seleccion_id = $1 and estado = 'finalizada' and fin < $2 order by fin desc limit 1", [c.seleccion_id, c.inicio])).rows[0] || null
  const nombres = Object.fromEntries((await tx.query('select id, nombre || \' \' || apellidos as n from listar_jugadores($1)', [c.seleccion_id])).rows.map((r) => [r.id, r.n]))
  const desde = prev ? prev.fin : '1900-01-01'
  return {
    c, prev, sinPrevia: !prev,
    retomar: prev ? (await tx.query("select s.objetivo_principal, s.registro_posterior->>'retomar' as retomar from concentracion_actividad a join sesion s on s.id = a.sesion_id where a.concentracion_id = $1 and coalesce(s.registro_posterior->>'retomar', '') <> ''", [prev.id])).rows : [],
    estuvieron: prev?.convocatoria_id ? (await tx.query("select cd.jugador_id, cd.estado from convocado cd where cd.convocatoria_id = $1 and cd.estado in ('presente','confirmado','convocado')", [prev.convocatoria_id])).rows.map((r) => ({ ...r, nombre: nombres[r.jugador_id] || 'jugador no visible' })) : [],
    pendientesPrev: prev ? (await tx.query("select r.elemento, r.ventana from reparto_ventanas($1,$2) r where r.concentracion_id = $3 and r.planificado and not r.trabajado", [c.seleccion_id, TEMPORADA, prev.id])).rows : [],
    planificadosAqui: (await tx.query('select e.titulo from concentracion_elemento ce join modelo_elemento e on e.id = ce.elemento_id where ce.concentracion_id = $1 order by e.titulo', [cid])).rows,
    desde,
    seguimiento: (await tx.query('select jugador_id, observaciones, ultima::text as ultima, cambios_club from seguimiento_desde($1,$2)', [c.seleccion_id, desde])).rows.map((r) => ({ ...r, nombre: nombres[r.jugador_id] || 'jugador no visible' })).sort((a, b) => a.nombre.localeCompare(b.nombre)),
    acuerdos: (await tx.query("select a.id, a.titulo, a.vence::text as vence, a.estado, (select nombre from perfil p where p.id = a.responsable_id) as responsable from acuerdo_staff a where a.seleccion_id = $1 and a.estado in ('pendiente','en_curso') order by a.vence nulls last", [c.seleccion_id])).rows,
  }
})

export const seguimientoDesde = (uid, sel, desde) => como(uid, async (tx) => {
  const nombres = Object.fromEntries((await tx.query('select id, nombre || \' \' || apellidos as n, club_actual, comunidad_autonoma, demarcacion_principal from listar_jugadores($1)', [sel])).rows.map((r) => [r.id, r]))
  const sco = Object.fromEntries((await tx.query('select jugador_id, proxima_observacion::text as proxima, prioridad from scouting_jugador')).rows.map((r) => [r.jugador_id, r]))
  return (await tx.query('select jugador_id, observaciones, ultima::text as ultima, cambios_club from seguimiento_desde($1,$2)', [sel, desde || '1900-01-01'])).rows
    .map((r) => ({ ...r, nombre: nombres[r.jugador_id]?.n || 'jugador no visible', club: nombres[r.jugador_id]?.club_actual || null, territorio: nombres[r.jugador_id]?.comunidad_autonoma || null, proxima: sco[r.jugador_id]?.proxima || null, prioridad: sco[r.jugador_id]?.prioridad || null }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre))
})
export const ultimaVentanaFinalizada = (uid, sel) => como(uid, async (tx) => (await tx.query("select titulo, fin::text as fin from concentracion where seleccion_id = $1 and estado = 'finalizada' order by fin desc limit 1", [sel])).rows[0] || null)

export const miembrosSeleccion = (uid, sel) => como(uid, async (tx) => (await tx.query('select p.id, p.nombre from miembro m join perfil p on p.id = m.usuario_id where m.seleccion_id = $1 order by p.nombre', [sel])).rows)
export const listarAgenda = (uid, sel) => como(uid, async (tx) => {
  const nombres = Object.fromEntries((await tx.query('select id, nombre || \' \' || apellidos as n from listar_jugadores($1)', [sel])).rows.map((r) => [r.id, r.n]))
  const filas = (await tx.query("select a.id, a.jugador_id, a.fecha::text as fecha, a.lugar, a.competicion, a.estado, a.nota, a.responsable_id, (select nombre from perfil p where p.id = a.responsable_id) as responsable from agenda_observacion a where a.seleccion_id = $1 order by (a.estado = 'pendiente') desc, a.fecha", [sel])).rows
  return filas.map((r) => ({ ...r, jugador: nombres[r.jugador_id] || 'jugador no visible' }))
})
export const crearAgenda = (uid, a) => como(uid, (tx) => tx.query('insert into agenda_observacion (seleccion_id, jugador_id, fecha, lugar, competicion, responsable_id, nota) values ($1,$2,$3,$4,$5,$6,$7)',
  [a.seleccion, a.jugador_id, a.fecha, a.lugar || null, a.competicion || null, a.responsable_id, a.nota || null]))
export const resolverAgenda = (uid, id, estado) => como(uid, async (tx) => { const r = await tx.query('update agenda_observacion set estado = $2 where id = $1', [id, estado]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })

export const listarAcuerdos = (uid, sel) => como(uid, async (tx) => (await tx.query(
  `select a.id, a.titulo, a.detalle, a.vence::text as vence, a.origen, a.estado, a.responsable_id, (select nombre from perfil p where p.id = a.responsable_id) as responsable, a.creado_por, auth.uid() as yo
   from acuerdo_staff a where a.seleccion_id = $1 order by (a.estado in ('pendiente','en_curso')) desc, a.vence nulls last, a.creado_en desc`, [sel])).rows)
export const crearAcuerdo = (uid, a) => como(uid, (tx) => tx.query('insert into acuerdo_staff (seleccion_id, titulo, detalle, responsable_id, vence, origen) values ($1,$2,$3,$4,$5,$6)',
  [a.seleccion, a.titulo, a.detalle || null, a.responsable_id, a.vence || null, a.origen || null]))
export const posponerAcuerdo = (uid, id, vence) => como(uid, async (tx) => { const r = await tx.query('update acuerdo_staff set vence = $2 where id = $1', [id, vence]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })
export const estadoAcuerdo = (uid, id, estado) => como(uid, async (tx) => { const r = await tx.query('update acuerdo_staff set estado = $2 where id = $1', [id, estado]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })

export const resumenSemana = (uid, sel) => como(uid, async (tx) => {
  const nombres = Object.fromEntries((await tx.query('select id, nombre || \' \' || apellidos as n from listar_jugadores($1)', [sel])).rows.map((r) => [r.id, r.n]))
  return {
    eventos: (await tx.query("select id, tipo, titulo, inicio::text as inicio, lugar from evento where seleccion_id = $1 and inicio >= now() and inicio < now() + interval '30 days' order by inicio", [sel])).rows,
    ventanas: (await tx.query("select id, titulo, estado, inicio::text as inicio, fin::text as fin from concentracion where seleccion_id = $1 and estado in ('planificada','en_curso') order by inicio", [sel])).rows,
    acuerdos: (await tx.query("select a.id, a.titulo, a.vence::text as vence, a.estado, (select nombre from perfil p where p.id = a.responsable_id) as responsable from acuerdo_staff a where a.seleccion_id = $1 and a.estado in ('pendiente','en_curso') order by a.vence nulls last", [sel])).rows,
    agenda: (await tx.query("select a.id, a.jugador_id, a.fecha::text as fecha, a.lugar, a.competicion, (select nombre from perfil p where p.id = a.responsable_id) as responsable from agenda_observacion a where a.seleccion_id = $1 and a.estado = 'pendiente' and a.fecha <= current_date + 7 order by a.fecha", [sel])).rows
      .map((r) => ({ ...r, jugador: nombres[r.jugador_id] || 'jugador no visible' })),
    obs: (await tx.query("select count(*)::int as n, count(distinct o.jugador_id)::int as jugadores from observacion_jugador o join pertenencia pe on pe.jugador_id = o.jugador_id and pe.seleccion_id = $1 and pe.hasta is null where o.fecha >= current_date - 7", [sel])).rows[0],
    vencidas: (await tx.query("select count(*)::int as n from scouting_jugador s join pertenencia pe on pe.jugador_id = s.jugador_id and pe.seleccion_id = $1 and pe.hasta is null where s.proxima_observacion < current_date", [sel])).rows[0].n,
    borradores: (await tx.query("select count(*)::int as n from convocatoria where seleccion_id = $1 and estado = 'borrador'", [sel])).rows[0].n,
  }
})

export const torneoDatos = (uid, camp) => como(uid, async (tx) => ({
  partidos: (await tx.query(`select p.id, p.fecha::text as fecha, p.estado, p.goles_favor, p.goles_contra, p.rival_id, r.nombre as rival,
      (select count(*)::int from scouting_rival s where s.rival_id = p.rival_id and s.seleccion_id = p.seleccion_id) as fichas,
      (select max(s.fecha)::text from scouting_rival s where s.rival_id = p.rival_id and s.seleccion_id = p.seleccion_id) as ultima_ficha,
      pl.estado as plan, coalesce(cardinality(pl.abp_ids), 0) as abp
      from partido p left join rival r on r.id = p.rival_id left join plan_partido pl on pl.partido_id = p.id where p.campeonato_id = $1 order by p.fecha`, [camp])).rows,
  minutos: (await tx.query('select jugador_id, nombre, minutos, partidos_con_minutos, partidos_jugados from minutos_campeonato($1)', [camp])).rows,
}))

export const calidadRed = (uid, sel) => como(uid, async (tx) => {
  const nombres = Object.fromEntries((await tx.query('select id, nombre || \' \' || apellidos as n from listar_jugadores($1)', [sel])).rows.map((r) => [r.id, r.n]))
  const filas = (await tx.query('select problema, jugador_id from calidad_red($1)', [sel])).rows
  const total = (await tx.query('select count(*)::int as n from pertenencia where seleccion_id = $1 and hasta is null', [sel])).rows[0].n
  const por = {}
  for (const f of filas) (por[f.problema] ||= []).push({ id: f.jugador_id, nombre: nombres[f.jugador_id] || 'jugador no visible' })
  return { total, por }
})

// Jugadores que juegan POR ENCIMA de su edad en una selección: categoría lógica (por edad) distinta de la selección actual. Hecho informativo.
export const porEncima = (uid, sel) => como(uid, async (tx) => Object.fromEntries((await tx.query('select jugador_id, categoria_logica from juega_por_encima($1,$2)', [sel, TEMPORADA])).rows.map((r) => [r.jugador_id, r.categoria_logica])))

// ---------------- Decisión de convocatoria, notas privadas y puntos ciegos (migración 34) ----------------
// Motivo de cada convocado + observaciones citadas + instantánea de hechos fijada al publicar.
export const motivosConvocatoria = (uid, cid) => como(uid, async (tx) => {
  const filas = (await tx.query('select jugador_id, motivo, observaciones, instantanea, actualizado_en::text as actualizado_en from convocatoria_motivo where convocatoria_id = $1', [cid])).rows
  const ids = [...new Set(filas.flatMap((f) => f.observaciones || []))]
  const obs = ids.length ? (await tx.query('select id, fecha::text as fecha, contexto, fuente from observacion_jugador where id = any($1::uuid[])', [ids])).rows : []
  return { filas, obs: Object.fromEntries(obs.map((o) => [o.id, o])) }
})
export const observacionesDeJugador = (uid, jugador) => como(uid, async (tx) => (await tx.query('select id, fecha::text as fecha, contexto, fuente from observacion_jugador where jugador_id = $1 order by fecha desc limit 30', [jugador])).rows)
// Guarda (o borra, si no hay nada) el motivo de un convocado. Solo en borrador: después de publicar queda fijado.
export const guardarMotivo = (uid, cid, jugador, motivo, observaciones) => como(uid, async (tx) => {
  const m = (motivo || '').trim()
  if (!m && !(observaciones || []).length) { await tx.query('delete from convocatoria_motivo where convocatoria_id = $1 and jugador_id = $2', [cid, jugador]); return }
  await tx.query(`insert into convocatoria_motivo (convocatoria_id, jugador_id, motivo, observaciones) values ($1,$2,$3,$4)
    on conflict (convocatoria_id, jugador_id) do update set motivo = excluded.motivo, observaciones = excluded.observaciones`, [cid, jugador, m || null, observaciones || []])
})

// Notas privadas del usuario sobre un jugador: solo las ve su autor.
export const notasPrivadas = (uid, jugador) => como(uid, async (tx) => (await tx.query('select id, texto, creada_en::text as creada_en, actualizada_en::text as actualizada_en from nota_privada where jugador_id = $1 order by creada_en desc', [jugador])).rows)
export const crearNotaPrivada = (uid, jugador, texto) => como(uid, (tx) => tx.query('insert into nota_privada (jugador_id, texto) values ($1,$2)', [jugador, texto]))
export const cambiarNotaPrivada = (uid, id, texto) => como(uid, async (tx) => { const r = await tx.query('update nota_privada set texto = $2 where id = $1', [id, texto]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })
export const borrarNotaPrivada = (uid, id) => como(uid, async (tx) => { const r = await tx.query('delete from nota_privada where id = $1', [id]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })

// Puntos ciegos: recuentos de plantilla y convocados (listas publicadas o cerradas de la temporada).
export const puntosCiegos = (uid, sel) => como(uid, async (tx) => (await tx.query('select dimension, categoria, en_plantilla, convocados from puntos_ciegos($1,$2)', [sel, TEMPORADA])).rows)

// ---------------- Traspaso de cargo y medición de uso (migración 35) ----------------
const nombresDe = async (tx, sel) => Object.fromEntries((await tx.query('select id, nombre || \' \' || apellidos as n from listar_jugadores($1)', [sel])).rows.map((r) => [r.id, r.n]))
export const traspasos = (uid, sel) => como(uid, async (tx) => (await tx.query(`select t.id, t.titulo, t.estado, t.autor_id = auth.uid() as es_mio, t.creado_en::text as creado_en, t.entregado_en::text as entregado_en,
    (select nombre from perfil p where p.id = t.autor_id) as autor, (select count(*)::int from traspaso_item i where i.traspaso_id = t.id) as notas
    from traspaso t where t.seleccion_id = $1 order by t.creado_en desc`, [sel])).rows)
export const traspasoNotas = (uid, sel, id) => como(uid, async (tx) => {
  const nombres = await nombresDe(tx, sel)
  return (await tx.query('select id, jugador_id, texto, creada_en::text as creada_en from traspaso_item where traspaso_id = $1 order by creada_en', [id])).rows
    .map((r) => ({ ...r, jugador: r.jugador_id ? (nombres[r.jugador_id] || 'jugador no visible') : null }))
})
export const crearTraspaso = (uid, sel, titulo) => como(uid, async (tx) => (await tx.query('insert into traspaso (seleccion_id, temporada_id, titulo) values ($1,$2,$3) returning id', [sel, TEMPORADA, titulo])).rows[0].id)
export const anadirNotaTraspaso = (uid, id, jugador, texto) => como(uid, (tx) => tx.query('insert into traspaso_item (traspaso_id, jugador_id, texto) values ($1,$2,$3)', [id, jugador || null, texto]))
export const borrarNotaTraspaso = (uid, id) => como(uid, async (tx) => { const r = await tx.query('delete from traspaso_item where id = $1', [id]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })
export const borrarTraspaso = (uid, id) => como(uid, async (tx) => { const r = await tx.query('delete from traspaso where id = $1', [id]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })
export const entregarTraspaso = (uid, id) => como(uid, (tx) => tx.query('select entregar_traspaso($1)', [id]))
export const jugadoresParaTraspaso = (uid, sel) => como(uid, async (tx) => (await tx.query('select id, nombre || \' \' || apellidos as n from listar_jugadores($1) order by 2', [sel])).rows)

// Uso agregado: solo secciones y recuentos, sin identidad. Nunca interrumpe la pantalla.
export const registrarUso = (uid, seccion) => como(uid, (tx) => tx.query('select registrar_uso($1)', [seccion])).catch(() => {})
export const resumenUso = (uid, dias = 30) => como(uid, async (tx) => (await tx.query('select seccion, dias_con_uso, aperturas from resumen_uso(current_date - $1::int, current_date)', [dias])).rows)

// ---------------- Traspaso: hechos y estado de entrega (migración 36) ----------------
export const hechosTraspaso = (uid, sel) => como(uid, async (tx) => (await tx.query('select hechos_traspaso($1) as h', [sel])).rows[0].h)
export const hechosGuardados = (uid, id) => como(uid, async (tx) => (await tx.query('select hechos from traspaso where id = $1', [id])).rows[0]?.hechos || null)
export const estadoTraspasos = (uid) => como(uid, async (tx) => (await tx.query('select seleccion_id, usuario, rol_tecnico, estado from estado_traspasos($1)', [TEMPORADA])).rows)

// ---------------- Directorio de fuentes oficiales (migración 38) ----------------
export const listarFuentes = (uid) => como(uid, async (tx) => (await tx.query('select id, nombre_oficial, ambito, territorio, url_oficial, titulo_pagina, rfef_pagina, enlaces, verificada_en::text as verificada_en, metodo_verificacion, estado, notas from fuente_federativa order by ambito, territorio')).rows)
export const registrarComprobacion = (uid, id, metodo) => como(uid, async (tx) => { const r = await tx.query("update fuente_federativa set verificada_en = current_date, metodo_verificacion = $2, estado = 'verificada' where id = $1", [id, metodo]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })

// ---------------- Organización, preferencias y sugerencias (migración 39) ----------------
export const configOrganizacion = (uid) => como(uid, async (tx) => (await tx.query('select nombre, lema, color_principal, color_acento, modulos_ocultos, titulos, personalizada, logo, tipografia from config_organizacion()')).rows[0])
export const guardarConfigOrganizacion = (uid, c) => como(uid, (tx) => tx.query('select guardar_config_organizacion($1,$2,$3,$4,$5,$6::jsonb,$7,$8)', [c.nombre, c.lema || null, c.color_principal, c.color_acento, c.modulos_ocultos || [], JSON.stringify(c.titulos || {}), c.logo || null, c.tipografia || 'sistema']))
export const preferencias = (uid) => como(uid, async (tx) => (await tx.query('select inicio, favoritos, sugerencias_desactivadas, widgets from preferencia_usuario')).rows[0] || { inicio: null, favoritos: [], sugerencias_desactivadas: [], widgets: [] })
export const guardarPreferencias = (uid, p) => como(uid, (tx) => tx.query(`insert into preferencia_usuario (inicio, favoritos, sugerencias_desactivadas, widgets) values ($1,$2,$3,$4)
  on conflict (usuario_id) do update set inicio = excluded.inicio, favoritos = excluded.favoritos, sugerencias_desactivadas = excluded.sugerencias_desactivadas, widgets = excluded.widgets`, [p.inicio || null, p.favoritos || [], p.sugerencias_desactivadas || [], p.widgets || []]))
export const sugerencias = (uid, sel, incluirOcultas = false) => como(uid, async (tx) => (await tx.query('select tipo, clave, titulo, detalle, ruta, n, oculta from sugerencias_para($1,null,$2)', [sel, incluirOcultas])).rows)
const upsertEstado = (uid, clave, estado, dias) => como(uid, (tx) => tx.query(`insert into sugerencia_estado (clave, estado, hasta) values ($1,$2, case when $2 = 'pospuesta' then current_date + $3::int end)
  on conflict (usuario_id, clave) do update set estado = excluded.estado, hasta = excluded.hasta`, [clave, estado, dias || 0]))
export const descartarSugerencia = (uid, clave) => upsertEstado(uid, clave, 'descartada')
export const posponerSugerencia = (uid, clave, dias = 7) => upsertEstado(uid, clave, 'pospuesta', dias)
export const restaurarSugerencia = (uid, clave) => como(uid, (tx) => tx.query('delete from sugerencia_estado where clave = $1', [clave]))

// ---------------- Capa de IA (migración 40) ----------------
export const configIA = (uid) => como(uid, async (tx) => (await tx.query('select activa, proveedor, modelo, url_local, limite_diario, url_proxy from config_ia()')).rows[0])
export const guardarConfigGemini = (uid, c) => como(uid, (tx) => tx.query('select guardar_config_ia_gemini($1,$2,$3,$4)', [!!c.activa, c.modelo || null, c.url_proxy || null, Number(c.limite_diario) || 100]))

// ---------------- Salud: autorizaciones firmadas y lesiones (migración 43). Solo por funciones; cada lectura queda registrada ----------------
export const zonasAnatomicas = (uid) => como(uid, async (tx) => (await tx.query('select id, region, nombre, lado, vistas from zona_anatomica order by id')).rows)
export const leerAutorizacionesSalud = (uid, jid) => como(uid, async (tx) => (await tx.query('select id, firmante, relacion, permite_disponibilidad, permite_ia_externa, sha256, firmada_el::text as firmada_el, vigente_hasta::text as vigente_hasta, revocada_en::text as revocada_en, vigente from leer_autorizaciones_salud($1)', [jid])).rows)
export const registrarAutorizacionSalud = (uid, jid, a) => como(uid, (tx) => tx.query('select registrar_autorizacion_salud($1,$2,$3,true,$4,$5,$6,$7,$8,null)', [jid, a.firmante, a.relacion, !!a.disponibilidad, !!a.ia_externa, a.sha256, a.firmada, a.hasta || null]))
export const revocarAutorizacionSalud = (uid, jid) => como(uid, (tx) => tx.query('select revocar_autorizacion_salud($1)', [jid]))
export const leerLesiones = (uid, jid) => como(uid, async (tx) => (await tx.query('select id, zona_id, zona, lado, fecha::text as fecha, tipo, estado, restriccion, nota, seguimientos from leer_lesiones($1)', [jid])).rows)
export const leerSeguimientoLesion = (uid, lid) => como(uid, async (tx) => (await tx.query('select fecha::text as fecha, estado, restriccion, nota from leer_seguimiento_lesion($1)', [lid])).rows)
export const registrarLesion = (uid, jid, l) => como(uid, (tx) => tx.query('select registrar_lesion($1,$2,$3,$4,$5,$6)', [jid, l.zona, l.fecha, l.tipo, l.restriccion, l.nota || null]))
export const seguimientoLesion = (uid, lid, s) => como(uid, (tx) => tx.query('select seguimiento_lesion($1,$2,$3,$4)', [lid, s.estado, s.restriccion, s.nota || null]))
export const disponibilidadJugador = (uid, jid) => como(uid, async (tx) => (await tx.query('select disponibilidad_jugador($1) as d', [jid])).rows[0].d)
// ---------------- Microciclos y RPE (migración 44). El RPE de cada jugador solo sale por funciones y deja registro de lectura ----------------
export const listarMicrociclos = (uid, sel) => como(uid, async (tx) => (await tx.query('select id, nombre, desde::text as desde, hasta::text as hasta, objetivo, plantilla from microciclo where seleccion_id = $1 order by desde desc', [sel])).rows)
export const crearMicrociclo = (uid, sel, m) => como(uid, async (tx) => (await tx.query('insert into microciclo (seleccion_id, temporada_id, nombre, desde, hasta, objetivo) values ($1,$2,$3,$4,$5,$6) returning id', [sel, TEMPORADA, m.nombre, m.desde, m.hasta, m.objetivo || null])).rows[0].id)
export const duplicarMicrociclo = (uid, id, desde, nombre, plantilla) => como(uid, async (tx) => (await tx.query('select duplicar_microciclo($1,$2,$3,$4) as id', [id, desde, nombre, !!plantilla])).rows[0].id)
export const diasMicrociclo = (uid, mc) => como(uid, async (tx) => (await tx.query('select fecha::text as fecha, tipo, nota from microciclo_dia where microciclo_id = $1 order by fecha', [mc])).rows)
export const fijarDiaMicrociclo = (uid, mc, fecha, tipo, nota) => como(uid, (tx) => tx.query('insert into microciclo_dia (microciclo_id, fecha, tipo, nota) values ($1,$2,$3,$4) on conflict (microciclo_id, fecha) do update set tipo = excluded.tipo, nota = excluded.nota', [mc, fecha, tipo, nota || null]))
export const sesionesMicrociclo = (uid, mc) => como(uid, async (tx) => (await tx.query('select id, fecha::text as fecha, franja, duracion_min, rpe_previsto, objetivo_principal from sesion where microciclo_id = $1 order by fecha, franja', [mc])).rows)
export const crearSesionMicrociclo = (uid, sel, mc, s) => como(uid, (tx) => tx.query('insert into sesion (seleccion_id, microciclo_id, fecha, franja, duracion_min, rpe_previsto, objetivo_principal) values ($1,$2,$3,$4,$5,$6,$7)', [sel, mc, s.fecha, s.franja, Number(s.minutos), s.rpe_previsto ? Number(s.rpe_previsto) : null, s.objetivo || 'Sesión']))
export const resumenMicrociclo = (uid, mc) => como(uid, async (tx) => (await tx.query('select fecha::text as fecha, tipo, sesiones, minutos_previstos, carga_prevista, registros, pendientes, rpe_medio::float as rpe_medio, carga_media::float as carga_media, carga_total from resumen_microciclo($1)', [mc])).rows)
export const rpeSesion = (uid, sid) => como(uid, async (tx) => (await tx.query('select jugador_id, rpe, minutos, carga, semaforo from rpe_sesion($1)', [sid])).rows)
export const registrarRpe = (uid, sid, jid, rpe, minutos) => como(uid, (tx) => tx.query('select registrar_rpe($1,$2,$3,$4)', [sid, jid, Number(rpe), Number(minutos)]))
export const leerAsistencia = (uid, sid) => como(uid, async (tx) => (await tx.query('select jugador_id, estado, motivo from leer_asistencia($1)', [sid])).rows)
export const anotarMotivo = (uid, sid, jid, motivo) => como(uid, async (tx) => { const r = await tx.query('update sesion_asistencia set motivo = $3, registrado_por = auth.uid(), en = now() where sesion_id = $1 and jugador_id = $2', [sid, jid, motivo.trim() || null]); if (!r.affectedRows) throw new Error('permission denied: row-level security') })
// estado null borra la marca
export const marcarAsistencia = (uid, sid, jids, estado) => como(uid, async (tx) => {
  for (const j of jids) {
    if (!estado) await tx.query('delete from sesion_asistencia where sesion_id=$1 and jugador_id=$2', [sid, j])
    else await tx.query('insert into sesion_asistencia (sesion_id, jugador_id, estado) values ($1,$2,$3) on conflict (sesion_id, jugador_id) do update set estado = excluded.estado, registrado_por = auth.uid(), en = now()' + (estado === 'presente' ? ', motivo = null' : ''), [sid, j, estado])
  }
})
export const umbralesRpe = (uid, sel) => como(uid, async (tx) => (await tx.query('select rpe_alto, rpe_bajo, carga_alta, carga_baja from umbrales_rpe($1)', [sel])).rows[0] || null)
export const guardarUmbralesRpe = (uid, sel, u) => como(uid, (tx) => tx.query('select guardar_umbrales_rpe($1,$2,$3,$4,$5)', [sel, ...['rpe_alto', 'rpe_bajo', 'carga_alta', 'carga_baja'].map((k) => (u[k] === '' || u[k] == null ? null : Number(u[k])))]))
export const contextoIASalud = (uid, jid) => como(uid, async (tx) => (await tx.query('select op_id, orden, sujeto, zona, lado, mes, tipo, estado, restriccion from contexto_ia_salud($1)', [jid])).rows)
export const guardarConfigIA = (uid, c) => como(uid, (tx) => tx.query('select guardar_config_ia($1,$2,$3,$4,$5)', [!!c.activa, c.proveedor, c.modelo || null, c.url_local || null, Number(c.limite_diario) || 100]))
export const contextoIA = (uid, tipo, q, doc) => como(uid, async (tx) => (await tx.query('select op_id, doc_id, nombre, version, entidad_emisora, fecha_documento::text as fecha_documento, vigencia, origen, url_origen, fecha_consulta::text as fecha_consulta, orden, texto from contexto_ia($1,$2,$3)', [tipo, q || null, doc || null])).rows)
export const cerrarOperacionIA = (uid, id, aceptada, error) => como(uid, (tx) => tx.query('select cerrar_operacion_ia($1,$2,$3)', [id, aceptada, error || null]))
export const marcarAptoIA = (uid, id, apto, confirmo = false) => como(uid, (tx) => tx.query('select marcar_apto_ia($1,$2,$3)', [id, apto, confirmo]))
export const resumenIA = (uid, dias = 30) => como(uid, async (tx) => (await tx.query('select dia::text as dia, operaciones, usuarios, con_error from resumen_ia($1)', [dias])).rows)

// ---------------- Campos personalizados del jugador (migración 41) ----------------
export const listarCampos = (uid) => como(uid, async (tx) => (await tx.query('select id, clave, etiqueta, tipo, opciones, orden, activo from campo_personalizado order by orden')).rows)
export const crearCampo = (uid, etiqueta, tipo, opciones = []) => como(uid, async (tx) => (await tx.query('select crear_campo_personalizado($1,$2,$3) as id', [etiqueta, tipo, opciones])).rows[0].id)
export const cambiarCampo = (uid, id, etiqueta, opciones, activo) => como(uid, (tx) => tx.query('select cambiar_campo_personalizado($1,$2,$3,$4)', [id, etiqueta ?? null, opciones ?? null, activo ?? null]))
export const valoresCampos = (uid, jugador) => como(uid, async (tx) => Object.fromEntries((await tx.query('select campo_id, valor from valor_campo_jugador where jugador_id = $1', [jugador])).rows.map((r) => [r.campo_id, r.valor])))
export const guardarValorCampo = (uid, campo, jugador, valor) => como(uid, async (tx) => {
  const v = (valor || '').trim()
  if (!v) { await tx.query('delete from valor_campo_jugador where campo_id = $1 and jugador_id = $2', [campo, jugador]); return }
  await tx.query('insert into valor_campo_jugador (campo_id, jugador_id, valor) values ($1,$2,$3) on conflict (campo_id, jugador_id) do update set valor = excluded.valor', [campo, jugador, v])
})

// ---------------- Clasificación con IA, parámetros de procesos y panel (migración 42) ----------------
export const iniciarClasificacionIA = (uid) => como(uid, async (tx) => (await tx.query('select iniciar_clasificacion_ia() as id')).rows[0].id)
export const parametrosProcesos = (uid) => como(uid, async (tx) => (await tx.query('select dias_sin_observar, dias_fuentes, personalizados from parametros_procesos()')).rows[0])
export const guardarParametrosProcesos = (uid, a, b) => como(uid, (tx) => tx.query('select guardar_parametros_procesos($1,$2)', [Number(a), Number(b)]))

// ---------------- Campo: duplicar sesión, traslado al partido, decisiones, observación a ciegas, alta por lista (sql/47) ----------------
const filas = async (tx, sql, p = []) => (await tx.query(sql, p)).rows

export const duplicarSesion = (uid, sid) => como(uid, async (tx) => {
  const id = (await filas(tx, 'insert into sesion (seleccion_id, objetivo_principal, duracion_min, visibilidad, rpe_previsto) select seleccion_id, objetivo_principal, duracion_min, visibilidad, rpe_previsto from sesion where id = $1 returning id', [sid]))[0].id
  await tx.query('insert into sesion_tarea (sesion_id, tarea_id, orden, duracion_min) select $2, tarea_id, orden, duracion_min from sesion_tarea where sesion_id = $1', [sid, id])
  await tx.query('insert into sesion_concepto (sesion_id, concepto_id) select $2, concepto_id from sesion_concepto where sesion_id = $1', [sid, id])
  return id
})

export const trasladoPartido = (uid, pid) => como(uid, async (tx) => ({
  conceptos: await filas(tx, `select c.id, c.codigo, c.nombre, count(s.id)::int as sesiones, t.aparecio, t.nota, t.clip_id
    from partido p join sesion s on s.seleccion_id = p.seleccion_id join sesion_concepto sc on sc.sesion_id = s.id join concepto c on c.id = sc.concepto_id
    left join traslado_partido t on t.partido_id = p.id and t.concepto_id = c.id where p.id = $1 group by c.id, c.codigo, c.nombre, t.aparecio, t.nota, t.clip_id order by sesiones desc, c.codigo`, [pid]),
  clips: await filas(tx, 'select id, titulo from clip_video where partido_id = $1 order by titulo', [pid]),
}))
export const marcarTraslado = (uid, pid, cid, t) => como(uid, (tx) => t.aparecio
  ? tx.query(`insert into traslado_partido (partido_id, concepto_id, aparecio, nota, clip_id) values ($1,$2,$3,$4,$5)
      on conflict (partido_id, concepto_id) do update set aparecio = excluded.aparecio, nota = excluded.nota, clip_id = excluded.clip_id, registrado_por = auth.uid(), en = now()`, [pid, cid, t.aparecio, t.nota || null, t.clip_id || null])
  : tx.query('delete from traslado_partido where partido_id = $1 and concepto_id = $2', [pid, cid]))
export const resumenTraslado = (uid, sel) => como(uid, (tx) => filas(tx, `select c.id, c.nombre, count(*) filter (where t.aparecio = 'si')::int as si, count(*) filter (where t.aparecio = 'a_medias')::int as a_medias, count(*) filter (where t.aparecio = 'no')::int as no
  from traslado_partido t join partido p on p.id = t.partido_id join concepto c on c.id = t.concepto_id where p.seleccion_id = $1 group by c.id, c.nombre order by no desc, c.nombre`, [sel]))

export const listarDecisiones = (uid, sel) => como(uid, (tx) => filas(tx, 'select d.id, d.jugador_id, d.decision, d.espero, d.revisar_el::text as revisar_el, d.paso, d.en::date::text as fecha from decision_revision d where d.seleccion_id = $1 order by (d.paso is not null), d.revisar_el', [sel]))
export const crearDecision = (uid, sel, d) => como(uid, (tx) => tx.query('insert into decision_revision (seleccion_id, jugador_id, decision, espero, revisar_el) values ($1,$2,$3,$4,$5)', [sel, d.jugador_id, d.decision, d.espero, d.revisar_el]))
export const revisarDecision = (uid, id, paso) => como(uid, (tx) => tx.query('update decision_revision set paso = $2, revisado_en = now() where id = $1', [id, paso]))

export const listarRondas = (uid, sel) => como(uid, (tx) => filas(tx, 'select r.id, r.jugador_id, r.contexto, r.en::date::text as fecha, ha_opinado(r.id) as entregada, entregas_ronda(r.id) as entregas from observacion_ronda r where r.seleccion_id = $1 order by r.en desc', [sel]))
export const crearRonda = (uid, sel, jid, contexto) => como(uid, (tx) => tx.query('insert into observacion_ronda (seleccion_id, jugador_id, contexto) values ($1,$2,$3)', [sel, jid, contexto]))
export const entregarObservacion = (uid, rid, o) => como(uid, (tx) => tx.query('insert into observacion_ciega (ronda_id, tecnica, tactica, actitud, fisico, nota) values ($1,$2,$3,$4,$5,$6)', [rid, o.tecnica, o.tactica, o.actitud, o.fisico, o.nota || null]))
export const leerRonda = (uid, rid) => como(uid, (tx) => filas(tx, 'select * from leer_ronda($1)', [rid]))

// Todo o nada: si una fila falla, no entra ninguna.
export const importarJugadores = (uid, sel, nuevos) => como(uid, async (tx) => {
  for (const j of nuevos) {
    const id = crypto.randomUUID()
    await tx.query('insert into jugador (id, nombre, apellidos, nacimiento, club_actual, demarcacion_principal, porta) values ($1,$2,$3,$4,$5,$6,$7)', [id, j.nombre, j.apellidos, j.nacimiento, j.club || null, j.posicion || null, /porter/i.test(j.posicion || '')])
    await tx.query("insert into pertenencia (jugador_id, seleccion_id, temporada_id, estado) values ($1,$2,$3,'seguimiento')", [id, sel, TEMPORADA])
    if (j.dorsal) await tx.query('insert into dorsal_jugador (jugador_id, seleccion_id, temporada_id, dorsal) values ($1,$2,$3,$4)', [id, sel, TEMPORADA, j.dorsal])
  }
  return nuevos.length
})
