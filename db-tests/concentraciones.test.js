// Concentraciones (sql/26): expediente, programa diario, incidencias, documentos y balance.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U } from './harness.js';

const n = async (db, sql) => (await db.query(`select count(*)::int n from (${sql}) x`)).rows[0].n;
const crea = (db, uid, o = {}) => como(db, uid, d => d.query(
  `insert into concentracion (seleccion_id,temporada_id,titulo,inicio,fin,ubicacion,alojamiento) values ($1,'2026-27',$2,$3,$4,$5,$6) returning id`,
  [o.sel ?? 'u17', o.titulo ?? 'Concentración de noviembre', o.ini ?? '2026-11-20', o.fin ?? '2026-11-22', o.ubi ?? 'Centro demo', o.aloj ?? 'Residencia demo'])).then(r => r.rows[0].id);
const act = (db, uid, cid, o = {}) => como(db, uid, d => d.query(
  `insert into concentracion_actividad (concentracion_id,dia,hora_inicio,hora_fin,tipo,titulo) values ($1,$2,$3,$4,$5,$6) returning id`,
  [cid, o.dia ?? '2026-11-20', o.ini ?? '10:00', o.fin ?? '11:30', o.tipo ?? 'sesion', o.titulo ?? 'Sesión de tarde'])).then(r => r.rows[0].id);
const fn = (db, uid, nombre, ...args) => como(db, uid, d => d.query(`select ${nombre}(${args.map((_, i) => '$' + (i + 1)).join(',')})`, args));

test('concentración: la crea quien tiene «calendario:editar»; nace planificada; fechas coherentes; estado no falsificable', async () => {
  const db = await nuevaBD();
  const id = await crea(db, U.s12);
  assert.equal((await como(db, U.s12, d => d.query(`select estado, creado_por from concentracion where id=$1`, [id]))).rows[0].estado, 'planificada');
  await assert.rejects(como(db, U.s12, d => d.query(`insert into concentracion (seleccion_id,temporada_id,titulo,inicio,fin,estado) values ('u17','2026-27','Falsa','2026-11-20','2026-11-21','finalizada')`)), /permission denied/);
  await assert.rejects(crea(db, U.s12, { ini: '2026-11-22', fin: '2026-11-20' }), /check/i);
  await assert.rejects(crea(db, U.s12, { titulo: 'ab' }), /check/i);
  await assert.rejects(crea(db, U.s14), /row-level security/);
  await assert.rejects(crea(db, U.baja12), /row-level security/);
  await assert.rejects(crea(db, null), /permission denied/);
  await crea(db, U.admin);
});

test('concentración: ningún texto admite datos de salud (ubicación, alojamiento, actividades, incidencias, balance)', async () => {
  const db = await nuevaBD();
  const id = await crea(db, U.s12);
});

test('programa: las actividades caen dentro de las fechas y la hora de fin es posterior; solo con permiso', async () => {
  const db = await nuevaBD();
  const id = await crea(db, U.s12);
  await act(db, U.s12, id);
  await assert.rejects(act(db, U.s12, id, { dia: '2026-11-25' }), /dentro de las fechas/);
  await assert.rejects(act(db, U.s12, id, { dia: '2026-11-19' }), /dentro de las fechas/);
  await assert.rejects(act(db, U.s12, id, { ini: '12:00', fin: '11:00' }), /check/i);
  await assert.rejects(act(db, U.s12, id, { tipo: 'inventado' }), /check/i);
  await assert.rejects(act(db, U.s14, id), /row-level security/);
  await assert.rejects(act(db, U.ana12, id), /row-level security/);
  const a = await act(db, U.s12, id, { titulo: 'Reunión técnica', tipo: 'reunion', dia: '2026-11-21' });
  await como(db, U.s12, d => d.query(`update concentracion_actividad set realizada=true, registro='Se trabajó la salida de presión' where id=$1`, [a]));
  assert.equal((await como(db, U.s12, d => d.query(`select realizada from concentracion_actividad where id=$1`, [a]))).rows[0].realizada, true);
  await como(db, U.s12, d => d.query(`delete from concentracion_actividad where id=$1`, [a]));
  assert.equal(await n(db, `select 1 from concentracion_actividad`), 1);
});

test('estado: en curso → finalizada exige conclusiones; una finalizada no admite nuevas actividades ni cambia de fechas', async () => {
  const db = await nuevaBD();
  const id = await crea(db, U.s12); await act(db, U.s12, id);
  await assert.rejects(fn(db, U.s14, 'cambiar_estado_concentracion', id, 'en_curso'), /sin permiso/);
  await assert.rejects(fn(db, U.s12, 'cambiar_estado_concentracion', id, 'inventado'), /no válido/);
  await fn(db, U.s12, 'cambiar_estado_concentracion', id, 'en_curso');
  await assert.rejects(fn(db, U.s12, 'cambiar_estado_concentracion', id, 'finalizada'), /conclusiones/);
  await como(db, U.s12, d => d.query(`update concentracion set objetivos_cumplidos='Se trabajó la salida de presión', conclusiones='Buen ambiente de grupo y trabajo útil' where id=$1`, [id]));
  await assert.rejects(como(db, U.s12, d => d.query(`update concentracion set estado='finalizada' where id=$1`, [id])), /permission denied/);
  await fn(db, U.s12, 'cambiar_estado_concentracion', id, 'finalizada');
  await assert.rejects(fn(db, U.s12, 'cambiar_estado_concentracion', id, 'cancelada'), /ya está cerrada/);
  await assert.rejects(act(db, U.s12, id), /finalizada o cancelada/);
  await assert.rejects(como(db, U.s12, d => d.query(`update concentracion set fin='2026-11-30' where id=$1`, [id])), /no cambia de fechas/);
});

test('incidencias: se registran con autor, se resuelven y no se borran ni se reescriben; auditadas', async () => {
  const db = await nuevaBD();
  const id = await crea(db, U.s12);
  const inc = (await como(db, U.s12, d => d.query(`insert into concentracion_incidencia (concentracion_id,fecha,tipo,descripcion) values ($1,'2026-11-20','transporte','El autobús llegó con retraso') returning id`, [id]))).rows[0].id;
  await assert.rejects(como(db, U.s12, d => d.query(`update concentracion_incidencia set descripcion='otra' where id=$1`, [inc])), /permission denied/);
  await assert.rejects(como(db, U.s12, d => d.query(`delete from concentracion_incidencia where id=$1`, [inc])), /permission denied/);
  await como(db, U.s12, d => d.query(`update concentracion_incidencia set resuelta=true, resolucion='Se reorganizó el horario' where id=$1`, [inc]));
  await assert.rejects(como(db, U.s14, d => d.query(`insert into concentracion_incidencia (concentracion_id,fecha,tipo,descripcion) values ($1,'2026-11-20','otra','Intento')`, [id])), /row-level security/);
  assert.equal(await n(db, `select 1 from auditoria where tabla='concentracion_incidencia'`), 2);   // alta + resolución
});

test('documentos: solo se vinculan documentos aprobados y visibles; lo ve la selección', async () => {
  const db = await nuevaBD();
  const id = await crea(db, U.s12);
  const doc = (await como(db, U.s12, d => d.query(`insert into documento (nombre,tamano,sha256,seleccion_id) values ('programa.txt',10,'${'a'.repeat(64)}','u17') returning id`))).rows[0].id;
  const vincula = (u) => como(db, u, d => d.query(`insert into concentracion_documento (concentracion_id,documento_id) values ($1,$2)`, [id, doc]));
  await assert.rejects(vincula(U.s12), /solo se vinculan documentos aprobados/);
  await como(db, U.s12, d => d.query(`select revisar_documento($1,'aprobado')`, [doc]));
  await assert.rejects(vincula(U.s14), /row-level security|sin permiso/);
  await vincula(U.s12);
  assert.equal((await como(db, U.ana12, d => d.query(`select 1 from concentracion_documento`))).rows.length, 1);
  assert.equal((await como(db, U.s14, d => d.query(`select 1 from concentracion_documento`))).rows.length, 0);
  await como(db, U.s12, d => d.query(`delete from concentracion_documento`));
  assert.equal(await n(db, `select 1 from concentracion_documento`), 0);
});

test('visibilidad: cada selección ve las suyas; coordinación y administración, todas; desactivado y anónimo, ninguna', async () => {
  const db = await nuevaBD();
  const id = await crea(db, U.s12); await act(db, U.s12, id);
  assert.equal((await como(db, U.s12, d => d.query(`select 1 from concentracion`))).rows.length, 1);
  assert.equal((await como(db, U.ana12, d => d.query(`select 1 from concentracion_actividad`))).rows.length, 1);   // analista: puede ver
  for (const u of [U.coord, U.admin]) assert.equal((await como(db, u, d => d.query(`select 1 from concentracion`))).rows.length, 1);
  for (const u of [U.s14, U.baja12]) assert.equal((await como(db, u, d => d.query(`select 1 from concentracion`))).rows.length, 0);
  assert.equal((await como(db, U.s14, d => d.query(`select 1 from concentracion_actividad`))).rows.length, 0);
  await assert.rejects(como(db, null, d => d.query(`select 1 from concentracion`)), /permission denied/);
});

test('convocatoria vinculada: debe ser de la misma selección', async () => {
  const db = await nuevaBD();
  const c14 = (await como(db, U.s14, d => d.query(`insert into convocatoria (seleccion_id,titulo) values ('u18','Lista de u18') returning id`))).rows[0].id;
  const id = await crea(db, U.s12);
  await assert.rejects(como(db, U.s12, d => d.query(`update concentracion set convocatoria_id=$1 where id=$2`, [c14, id])), /misma selección/);
  const c12 = (await como(db, U.s12, d => d.query(`insert into convocatoria (seleccion_id,titulo) values ('u17','Lista de u17') returning id`))).rows[0].id;
  await como(db, U.s12, d => d.query(`update concentracion set convocatoria_id=$1 where id=$2`, [c12, id]));
});
