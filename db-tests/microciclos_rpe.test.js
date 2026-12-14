// Microciclos y RPE (sql/44): días independientes, 0–2 sesiones por día, RPE solo por funciones y con registro, semáforo sin umbrales por defecto, planificado frente a realizado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';

const q = (db, u, sql, p = []) => como(db, u, d => d.query(sql, p));
const mc = (db, o = {}) => q(db, U.s12, `insert into microciclo (seleccion_id,nombre,desde,hasta,objetivo) values ('u17',$1,$2,$3,$4) returning id`,
  [o.nombre ?? 'Concentración de octubre', o.desde ?? '2026-10-05', o.hasta ?? '2026-10-08', o.obj ?? 'Salida de balón']).then(r => r.rows[0].id);
const dia = (db, id, fecha, tipo, u = U.s12) => q(db, u, `insert into microciclo_dia (microciclo_id,fecha,tipo) values ($1,$2,$3)`, [id, fecha, tipo]);
const ses = (db, id, fecha, franja, o = {}) => q(db, U.s12, `insert into sesion (seleccion_id,objetivo_principal,duracion_min,fecha,franja,microciclo_id,rpe_previsto,autor_id) values ($1,'Sesión',$2,$3,$4,$5,$6,$7) returning id`,
  [o.sel ?? 'u17', o.min ?? 60, fecha, franja, id, o.rpe ?? 5, U.s12]).then(r => r.rows[0].id);

test('microciclo: lo edita quien tiene permiso de sesiones; lo ve su selección y no otra; sin texto de salud; duración acotada', async () => {
  const db = await nuevaBD();
  const id = await mc(db);
  await assert.rejects(q(db, U.ana12, `insert into microciclo (seleccion_id,nombre,desde,hasta) values ('u17','Intruso','2026-10-05','2026-10-06')`), /row-level security/);
  await assert.rejects(q(db, U.s14, `insert into microciclo (seleccion_id,nombre,desde,hasta) values ('u17','Otra selección','2026-10-05','2026-10-06')`), /row-level security/);
  assert.equal((await q(db, U.ana12, `select count(*)::int n from microciclo`)).rows[0].n, 1);       // el analista lo ve
  assert.equal((await q(db, U.s14, `select count(*)::int n from microciclo`)).rows[0].n, 0);          // otra selección no
  await assert.rejects(q(db, U.s12, `insert into microciclo (seleccion_id,nombre,desde,hasta) values ('u17','Demasiado largo','2026-10-01','2026-11-30')`), /check/i);
  await assert.rejects(q(db, U.s12, `update microciclo set nombre = 'x' where id = $1`, [id]), /check/i);
});

test('cada día es independiente: tipos distintos, fuera de rango no se admite, 0–2 sesiones por día, sesión solo dentro del microciclo y de su selección', async () => {
  const db = await nuevaBD(); const id = await mc(db);
  await dia(db, id, '2026-10-05', 'viaje'); await dia(db, id, '2026-10-06', 'entrenamiento'); await dia(db, id, '2026-10-07', 'partido'); await dia(db, id, '2026-10-08', 'libre');
  await assert.rejects(dia(db, id, '2026-10-09', 'libre'), /row-level security/);                      // fuera del microciclo
  await assert.rejects(dia(db, id, '2026-10-06', 'entrenamiento'), /duplicate|unique/i);              // un día, una configuración
  await assert.rejects(dia(db, id, '2026-10-06', 'cualquier_cosa'), /check/i);
  await assert.rejects(dia(db, id, '2026-10-06', 'libre', U.ana12), /row-level security|duplicate/);
  await ses(db, id, '2026-10-06', 'manana'); await ses(db, id, '2026-10-06', 'tarde');              // doble sesión
  await assert.rejects(ses(db, id, '2026-10-06', 'tarde'), /duplicate|unique/i);                     // no dos veces la misma franja
  await ses(db, id, '2026-10-07', 'unica');                                                           // un día con una sola
  await assert.rejects(ses(db, id, '2026-10-20', 'unica'), /dentro del microciclo/);
  await assert.rejects(ses(db, id, '2026-10-06', 'unica', { sel: 'u18' }), /otra selección/);
});

test('duplicar y guardar como plantilla: copia los días desplazados; copia sesiones con sus tareas, no lo ya ocurrido; solo con permiso', async () => {
  const db = await nuevaBD(); const id = await mc(db);
  await dia(db, id, '2026-10-05', 'viaje'); await dia(db, id, '2026-10-07', 'partido'); const s0 = await ses(db, id, '2026-10-06', 'manana');
  const tar = (await q(db, U.s12, `insert into tarea (nombre,objetivo) values ('Rondo 4c2','Apoyos') returning id`)).rows[0].id;
  await q(db, U.s12, `insert into sesion_tarea (sesion_id,tarea_id,orden,duracion_min) values ($1,$2,1,12)`, [s0, tar]);
  await q(db, U.s12, `select registrar_rpe($1,$2,7,60)`, [s0, P.j12]);
  const nid = (await q(db, U.s12, `select duplicar_microciclo($1,'2026-11-02','Copia noviembre',true) id`, [id])).rows[0].id;
  const m = (await q(db, U.s12, `select desde::text d, hasta::text h, plantilla from microciclo where id=$1`, [nid])).rows[0];
  assert.deepEqual([m.d, m.h, m.plantilla], ['2026-11-02', '2026-11-05', true]);
  const dias = (await q(db, U.s12, `select fecha::text f, tipo from microciclo_dia where microciclo_id=$1 order by fecha`, [nid])).rows;
  assert.deepEqual(dias.map(x => [x.f, x.tipo]), [['2026-11-02', 'viaje'], ['2026-11-04', 'partido']]);
  const copia = (await q(db, U.s12, `select id, fecha::text f, franja, rpe_previsto from sesion where microciclo_id=$1`, [nid])).rows;
  assert.deepEqual(copia.map(x => [x.f, x.franja, x.rpe_previsto]), [['2026-11-03', 'manana', 5]]);
  assert.equal((await db.query(`select duracion_min from sesion_tarea where sesion_id=$1`, [copia[0].id])).rows[0].duracion_min, 12);
  assert.equal((await db.query(`select count(*)::int n from rpe_registro where sesion_id=$1`, [copia[0].id])).rows[0].n, 0);
  await assert.rejects(q(db, U.ana12, `select duplicar_microciclo($1,'2026-12-01','Intruso')`, [id]), /sin permiso/);
});

test('RPE: solo por funciones y solo seleccionador, ayudante o preparador físico de la selección; jugador de la selección; rangos; carga = RPE × minutos', async () => {
  const db = await nuevaBD(); const id = await mc(db); const s = await ses(db, id, '2026-10-06', 'manana');
  await q(db, U.fis12, `select registrar_rpe($1,$2,7,60)`, [s, P.j12]);
  const r = await q(db, U.fis12, `select rpe, minutos, carga from rpe_sesion($1) where jugador_id=$2`, [s, P.j12]);
  assert.deepEqual([r.rows[0].rpe, r.rows[0].minutos, r.rows[0].carga], [7, 60, 420]);
  await q(db, U.s12, `select registrar_rpe($1,$2,8,50)`, [s, P.j12]);                                  // corregir: se sobrescribe
  assert.equal((await q(db, U.s12, `select carga from rpe_sesion($1) where jugador_id=$2`, [s, P.j12])).rows[0].carga, 400);
  for (const u of [U.ana12, U.s14, U.coord, U.admin]) await assert.rejects(q(db, u, `select registrar_rpe($1,$2,5,60)`, [s, P.j12]), /sin permiso/);
  await assert.rejects(q(db, U.s12, `select registrar_rpe($1,$2,5,60)`, [s, P.j14]), /no pertenece ahora/);   // jugador de otra selección
  await assert.rejects(q(db, U.s12, `select registrar_rpe($1,$2,11,60)`, [s, P.j12]), /check/i);
  await assert.rejects(q(db, U.s12, `select registrar_rpe($1,$2,5,0)`, [s, P.j12]), /check/i);
  for (const u of [U.s12, U.admin, U.fis12]) {
    await assert.rejects(q(db, u, `select * from rpe_registro`), /permission denied/);
    await assert.rejects(q(db, u, `insert into rpe_registro (sesion_id,jugador_id,rpe,minutos) values ($1,$2,5,60)`, [s, P.j12]), /permission denied/);
  }
  await assert.rejects(q(db, U.ana12, `select * from rpe_sesion($1)`, [s]), /sin permiso/);
  const n = (await db.query(`select count(*)::int n from acceso where ambito='estadisticas' and usuario_id=$1 and jugador_id=$2`, [U.fis12, P.j12])).rows[0].n;
  assert.ok(n >= 2);                                                                                  // registrar y leer quedan anotados
});

test('semáforo: sin umbrales solo hay valores; con los de la selección, alto/medio/bajo; los umbrales los fija quien puede y deben ser coherentes', async () => {
  const db = await nuevaBD(); const id = await mc(db); const s = await ses(db, id, '2026-10-06', 'manana');
  await q(db, U.s12, `select registrar_rpe($1,$2,9,60)`, [s, P.j12]);
  const sem = async () => (await q(db, U.s12, `select semaforo, rpe from rpe_sesion($1) where jugador_id=$2`, [s, P.j12])).rows[0];
  assert.deepEqual(await sem(), { semaforo: 'sin_umbrales', rpe: 9 });                                // no se inventan umbrales
  await assert.rejects(q(db, U.ana12, `select guardar_umbrales_rpe('u17',8,3,null,null)`), /sin permiso/);
  await assert.rejects(q(db, U.s12, `select guardar_umbrales_rpe('u17',3,8,null,null)`), /check/i);   // bajo debe ser menor que alto
  await q(db, U.s12, `select guardar_umbrales_rpe('u17',8,3,null,null)`);
  assert.equal((await sem()).semaforo, 'alto');
  await q(db, U.s12, `select registrar_rpe($1,$2,5,60)`, [s, P.j12]); assert.equal((await sem()).semaforo, 'medio');
  await q(db, U.s12, `select registrar_rpe($1,$2,2,60)`, [s, P.j12]); assert.equal((await sem()).semaforo, 'bajo');
  const u = (await q(db, U.ana12, `select * from umbrales_rpe('u17')`)).rows[0];                       // el analista ve los umbrales, no los RPE
  assert.deepEqual([u.rpe_alto, u.rpe_bajo], [8, 3]);
  assert.equal((await q(db, U.s14, `select count(*)::int n from umbrales_rpe('u17')`)).rows[0].n, 0);
});

test('pendientes, evolución individual y planificado frente a realizado por día', async () => {
  const db = await nuevaBD(); const id = await mc(db);
  await dia(db, id, '2026-10-06', 'entrenamiento');
  const s = await ses(db, id, '2026-10-06', 'manana', { min: 60, rpe: 5 });
  const antes = (await q(db, U.s12, `select * from rpe_sesion($1)`, [s])).rows;
  assert.ok(antes.length >= 1 && antes.every(x => x.semaforo === 'pendiente' && x.rpe === null));       // todos pendientes
  await q(db, U.s12, `select registrar_rpe($1,$2,7,60)`, [s, P.j12]);
  const d = (await q(db, U.s12, `select fecha::text f, tipo, sesiones, minutos_previstos, carga_prevista, registros, pendientes, rpe_medio::float r, carga_media::float c, carga_total from resumen_microciclo($1)`, [id])).rows;
  assert.equal(d.length, 4);                                                                           // un renglón por día del microciclo
  const x = d.find(r => r.f === '2026-10-06');
  assert.deepEqual([x.tipo, x.sesiones, x.minutos_previstos, x.carga_prevista, x.registros, x.r, x.c, x.carga_total], ['entrenamiento', 1, 60, 300, 1, 7, 420, 420]);   // previsto 300 · real 420
  assert.equal(x.pendientes, antes.length - 1);
  assert.equal(d.find(r => r.f === '2026-10-05').tipo, 'sin_definir');
  const ev = (await q(db, U.s12, `select fecha::text f, rpe, carga from rpe_evolucion_jugador($1,'2026-10-01','2026-10-31')`, [P.j12])).rows;
  assert.deepEqual(ev, [{ f: '2026-10-06', rpe: 7, carga: 420 }]);
  await assert.rejects(q(db, U.s14, `select * from rpe_evolucion_jugador($1)`, [P.j12]), /sin permiso/);
  await assert.rejects(q(db, U.ana12, `select * from resumen_microciclo($1)`, [id]), /sin permiso/);
});
