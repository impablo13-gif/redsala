// sql/47: traslado al partido, decisiones propias y observación a ciegas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';

const q = (db, u, sql, p = []) => como(db, u, d => d.query(sql, p));

test('decisiones: solo las ve su autor y lo esperado no se reescribe', async () => {
  const db = await nuevaBD();
  const id = (await q(db, U.s12, `insert into decision_revision (seleccion_id,jugador_id,decision,espero,revisar_el) values ('u17',$1,'convocar','Que defienda el 1x1','2027-03-01') returning id`, [P.j12])).rows[0].id;
  for (const u of [U.ana12, U.s14, U.admin]) assert.equal((await q(db, u, `select * from decision_revision`)).rows.length, 0);
  await assert.rejects(q(db, U.s12, `update decision_revision set espero='otra cosa' where id=$1`, [id]), /permission denied/);
  await q(db, U.s12, `update decision_revision set paso='Mejoró', revisado_en=now() where id=$1`, [id]);
  await assert.rejects(q(db, U.s14, `insert into decision_revision (seleccion_id,jugador_id,decision,espero,revisar_el) values ('u17',$1,'seguir','Intruso aquí','2027-03-01')`, [P.j12]), /row-level security/);
});

test('observación a ciegas: no se ve lo ajeno hasta entregar; lo entregado no se cambia', async () => {
  const db = await nuevaBD();
  const r = (await q(db, U.s12, `insert into observacion_ronda (seleccion_id,jugador_id,contexto) values ('u17',$1,'Amistoso') returning id`, [P.j12])).rows[0].id;
  const entrega = (u) => q(db, u, `insert into observacion_ciega (ronda_id,tecnica,tactica,actitud,fisico) values ($1,'destaca','correcto','correcto','no_visto')`, [r]);
  await entrega(U.s12);
  assert.equal((await q(db, U.ana12, `select autor_id from observacion_ciega`)).rows.length, 0);
  assert.equal((await q(db, U.ana12, `select entregas_ronda($1) n`, [r])).rows[0].n, 1);
  await assert.rejects(q(db, U.ana12, `select * from leer_ronda($1)`, [r]), /sin permiso/);
  await entrega(U.ana12);
  assert.equal((await q(db, U.ana12, `select * from leer_ronda($1)`, [r])).rows.length, 2);
  assert.equal((await q(db, U.ana12, `select autor_id from observacion_ciega`)).rows.length, 2);
  await assert.rejects(q(db, U.ana12, `update observacion_ciega set tecnica='a_mejorar'`), /permission denied/);
  assert.equal((await q(db, U.s14, `select autor_id from observacion_ciega`)).rows.length, 0);
  await assert.rejects(entrega(U.s14), /row-level security/);
});

test('traslado al partido: lo anota quien edita partidos; otra selección ni lo ve ni lo escribe', async () => {
  const db = await nuevaBD();
  const p = (await q(db, U.s12, `insert into partido (seleccion_id,temporada_id,fecha) values ('u17','2026-27','2026-12-01') returning id`)).rows[0].id;
  const c = (await db.query(`insert into concepto (codigo,nombre,area,nivel,definicion) values ('PR.1','Cobertura','grupal',3,'Ayuda al compañero superado') returning id`)).rows[0].id;
  const pon = (u) => q(db, u, `insert into traslado_partido (partido_id,concepto_id,aparecio) values ($1,$2,'a_medias')`, [p, c]);
  await assert.rejects(pon(U.s14), /row-level security/);
  await pon(U.s12);
  assert.equal((await q(db, U.s14, `select * from traslado_partido`)).rows.length, 0);
  assert.equal((await q(db, U.s12, `select * from traslado_partido`)).rows.length, 1);
});
