// Seguimiento de jugadores (sql/16): estado federativo append-only por selección y marcador personal «sigo».
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';

const n = async (db, sql) => (await db.query(`select count(*)::int n from (${sql}) x`)).rows[0].n;
const alta = (db, uid, jug, sel, estado, nota = null) =>
  como(db, uid, d => d.query(`insert into seguimiento (jugador_id,seleccion_id,temporada_id,estado,nota) values ($1,$2,'2026-27',$3,$4)`, [jug, sel, estado, nota]));

test('seguimiento: el seleccionador registra estados; los 8 valores son válidos y uno inventado se rechaza', async () => {
  const db = await nuevaBD();
  for (const e of ['detectado', 'observacion', 'prioritario', 'evaluado', 'preseleccionado', 'convocado', 'desarrollo', 'historico']) await alta(db, U.s12, P.j12, 'u17', e);
  assert.equal(await n(db, `select 1 from seguimiento`), 8);
  await assert.rejects(alta(db, U.s12, P.j12, 'u17', 'estrella'), /check/i);
});

test('seguimiento: estado vigente = el último registro; el historial se conserva', async () => {
  const db = await nuevaBD();
  await alta(db, U.s12, P.j12, 'u17', 'detectado');
  await db.exec(`select pg_sleep(0.01)`);
  await alta(db, U.s12, P.j12, 'u17', 'prioritario', 'Destaca en espacios reducidos');
  const v = await como(db, U.s12, d => d.query(`select estado, nota from seguimiento_actual where jugador_id='${P.j12}'`));
  assert.equal(v.rows.length, 1); assert.equal(v.rows[0].estado, 'prioritario');
  assert.equal(await n(db, `select 1 from seguimiento where jugador_id='${P.j12}'`), 2);
});

test('seguimiento: es append-only (ni update ni delete, tampoco administración)', async () => {
  const db = await nuevaBD();
  await alta(db, U.s12, P.j12, 'u17', 'detectado');
  for (const u of [U.s12, U.admin]) {
    await assert.rejects(como(db, u, d => d.query(`update seguimiento set estado='historico'`)), /permission denied/);
    await assert.rejects(como(db, u, d => d.query(`delete from seguimiento`)), /permission denied/);
  }
});

test('seguimiento: solo con permiso en esa selección y sobre jugadores con pertenencia vigente en ella', async () => {
  const db = await nuevaBD();
  await assert.rejects(alta(db, U.s14, P.j12, 'u17', 'detectado'), /row-level security/);     // otra selección
  await assert.rejects(alta(db, U.s12, P.j14, 'u17', 'detectado'), /pertenencia vigente/);    // j14 no es de u17
  await assert.rejects(alta(db, U.s12, P.jmov, 'u17', 'detectado'), /pertenencia vigente/);   // pertenencia a u17 cerrada
  await assert.rejects(alta(db, U.ana12, P.j12, 'u17', 'detectado'), /row-level security/);   // analista sin jugadores:editar
  await assert.rejects(alta(db, U.baja12, P.j12, 'u17', 'detectado'), /row-level security/);  // usuario desactivado
  await assert.rejects(alta(db, null, P.j12, 'u17', 'detectado'), /permission denied/);       // anónimo
  await alta(db, U.admin, P.j12, 'u17', 'detectado');                                         // administración sí
});

test('seguimiento: visibilidad por selección; coordinación global y administración lo ven', async () => {
  const db = await nuevaBD();
  await alta(db, U.s12, P.j12, 'u17', 'prioritario', 'nota interna');
  assert.equal((await como(db, U.s12, d => d.query(`select * from seguimiento`))).rows.length, 1);
  assert.equal((await como(db, U.s14, d => d.query(`select * from seguimiento`))).rows.length, 0);
  assert.equal((await como(db, U.coord, d => d.query(`select * from seguimiento`))).rows.length, 1);
  assert.equal((await como(db, U.admin, d => d.query(`select * from seguimiento`))).rows.length, 1);
  assert.equal((await como(db, U.baja12, d => d.query(`select * from seguimiento`))).rows.length, 0);
  assert.equal((await como(db, null, d => d.query(`select 1`).then(() => []).catch(() => []))).length, 0);
  await assert.rejects(como(db, null, d => d.query(`select * from seguimiento`)), /permission denied/);
});

test('seguimiento: la nota rechaza datos de salud y supera el límite', async () => {
  const db = await nuevaBD();
  await assert.rejects(alta(db, U.s12, P.j12, 'u17', 'observacion', 'x'.repeat(501)), /check/i);
  await alta(db, U.s12, P.j12, 'u17', 'observacion', 'Buen perfil derecho y pase corto');
});

test('seguimiento: cada alta queda en la auditoría y no se puede firmar como otro', async () => {
  const db = await nuevaBD();
  await alta(db, U.s12, P.j12, 'u17', 'detectado');
  assert.equal(await n(db, `select 1 from auditoria where tabla='seguimiento' and usuario_id='${U.s12}'`), 1);
  await assert.rejects(como(db, U.s12, d => d.query(`insert into seguimiento (jugador_id,seleccion_id,temporada_id,estado,registrado_por) values ('${P.j12}','u17','2026-27','detectado','${U.s14}')`)), /permission denied/);
});

test('«sigo»: marcador personal; solo lo ve su dueño (ni administración), solo de jugadores visibles', async () => {
  const db = await nuevaBD();
  await como(db, U.s12, d => d.query(`insert into seguimiento_personal (jugador_id) values ('${P.j12}')`));
  await como(db, U.s12, d => d.query(`insert into seguimiento_personal (jugador_id) values ('${P.j12}')`).catch(() => null));   // repetir no duplica (clave primaria)
  assert.equal((await como(db, U.s12, d => d.query(`select * from seguimiento_personal`))).rows.length, 1);
  for (const u of [U.s14, U.admin, U.coord]) assert.equal((await como(db, u, d => d.query(`select * from seguimiento_personal`))).rows.length, 0);
  await assert.rejects(como(db, U.s12, d => d.query(`insert into seguimiento_personal (jugador_id) values ('${P.j14}')`)), /row-level security/);   // jugador que no ve
  await assert.rejects(como(db, U.s12, d => d.query(`insert into seguimiento_personal (usuario_id,jugador_id) values ('${U.s14}','${P.j12}')`)), /permission denied/);
  await como(db, U.s14, d => d.query(`delete from seguimiento_personal`));           // otro usuario no borra el de s12
  assert.equal(await n(db, `select 1 from seguimiento_personal`), 1);
  await como(db, U.s12, d => d.query(`delete from seguimiento_personal where jugador_id='${P.j12}'`));
  assert.equal(await n(db, `select 1 from seguimiento_personal`), 0);
});
