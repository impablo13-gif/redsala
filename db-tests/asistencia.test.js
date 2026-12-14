// Asistencia (sql/45): la anota y la ve quien puede editar la sesión; solo jugadores de esa selección; el motivo (con salud) solo sale por función y registrado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';

const q = (db, u, sql, p = []) => como(db, u, d => d.query(sql, p));

test('asistencia: la marca el seleccionador; ni el analista ni otra selección la ven o la escriben; jugador ajeno rechazado', async () => {
  const db = await nuevaBD();
  const s = (await q(db, U.s12, `insert into sesion (seleccion_id,objetivo_principal,duracion_min,autor_id) values ('u17','Sesión',60,$1) returning id`, [U.s12])).rows[0].id;
  const marca = (u, j, e = 'presente') => q(db, u, `insert into sesion_asistencia (sesion_id,jugador_id,estado) values ($1,$2,$3)`, [s, j, e]);
  await marca(U.s12, P.j12);
  await assert.rejects(marca(U.ana12, P.j12), /row-level security/);
  await assert.rejects(marca(U.s14, P.j12), /row-level security/);
  const ajeno = (await db.query(`select id from jugador where id not in (select jugador_id from pertenencia where seleccion_id='u17' and hasta is null) limit 1`)).rows[0].id;
  await assert.rejects(marca(U.s12, ajeno), /row-level security/);
  for (const u of [U.ana12, U.s14]) assert.equal((await q(db, u, `select estado from sesion_asistencia`)).rows.length, 0);
  assert.equal((await q(db, U.s12, `select estado from sesion_asistencia`)).rows.length, 1);
  await q(db, U.s12, `update sesion_asistencia set estado='ausente', motivo='Lesión de rodilla' where sesion_id=$1`, [s]);
  await assert.rejects(q(db, U.s12, `select motivo from sesion_asistencia`), /permission denied/);
  for (const u of [U.ana12, U.s14]) await assert.rejects(q(db, u, `select * from leer_asistencia($1)`, [s]), /sin permiso/);
  assert.equal((await q(db, U.s12, `select * from leer_asistencia($1)`, [s])).rows[0].motivo, 'Lesión de rodilla');
  assert.equal((await db.query(`select count(*)::int n from acceso where ambito='salud' and jugador_id=$1`, [P.j12])).rows[0].n, 1);
});
