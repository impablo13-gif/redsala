// Dorsal de cada jugador (sql/20): vincula las estadísticas por dorsal de un informe con el expediente.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';

const n = async (db, sql) => (await db.query(`select count(*)::int n from (${sql}) x`)).rows[0].n;
const asigna = (db, uid, jug, sel, dorsal) =>
  como(db, uid, d => d.query(`insert into dorsal_jugador (jugador_id,seleccion_id,temporada_id,dorsal) values ($1,$2,'2026-27',$3)`, [jug, sel, dorsal]));

test('dorsal: el seleccionador lo asigna a un jugador de su selección; no se repite en la misma selección y temporada', async () => {
  const db = await nuevaBD();
  await asigna(db, U.s12, P.j12, 'u17', 7);
  await db.exec(`insert into jugador (id,nombre,apellidos,nacimiento) values ('10000000-0000-0000-0000-0000000000aa','Otro','Demo','2014-01-01');
                 insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado,desde) values ('10000000-0000-0000-0000-0000000000aa','u17','2026-27','seguimiento','2026-09-01')`);
  await assert.rejects(asigna(db, U.s12, '10000000-0000-0000-0000-0000000000aa', 'u17', 7), /dorsal_unico|duplicate/);   // dorsal en uso
  await asigna(db, U.s12, '10000000-0000-0000-0000-0000000000aa', 'u17', 9);
  assert.equal(await n(db, `select 1 from dorsal_jugador`), 2);
});

test('dorsal: entre 0 y 99; el jugador debe tener pertenencia vigente en esa selección', async () => {
  const db = await nuevaBD();
  await assert.rejects(asigna(db, U.s12, P.j12, 'u17', 100), /check/i);
  await assert.rejects(asigna(db, U.s12, P.j12, 'u17', -1), /check/i);
  await assert.rejects(asigna(db, U.s12, P.jmov, 'u17', 5), /pertenencia vigente/);    // su pertenencia a u17 está cerrada
  await assert.rejects(asigna(db, U.s12, P.j14, 'u17', 5), /pertenencia vigente/);     // j14 es de u18
  await asigna(db, U.s12, P.j12, 'u17', 0);                                            // el 0 es válido
});

test('dorsal: solo con permiso en la selección; coordinación, analista, otra selección, desactivado y anónimo no escriben', async () => {
  const db = await nuevaBD();
  await assert.rejects(asigna(db, U.s14, P.j12, 'u17', 3), /row-level security/);      // seleccionador de otra selección
  for (const u of [U.coord, U.ana12, U.fis12, U.baja12]) await assert.rejects(asigna(db, u, P.j12, 'u17', 3), /row-level security/);
  await assert.rejects(asigna(db, null, P.j12, 'u17', 3), /permission denied/);
  await asigna(db, U.admin, P.j12, 'u17', 3);                                          // administración sí
});

test('dorsal: se puede cambiar solo el número, intercambiar dos en una transacción y borrar; el resto de columnas no', async () => {
  const db = await nuevaBD();
  await db.exec(`insert into jugador (id,nombre,apellidos,nacimiento) values ('10000000-0000-0000-0000-0000000000aa','Otro','Demo','2014-01-01');
                 insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado,desde) values ('10000000-0000-0000-0000-0000000000aa','u17','2026-27','seguimiento','2026-09-01')`);
  await asigna(db, U.s12, P.j12, 'u17', 7);
  await asigna(db, U.s12, '10000000-0000-0000-0000-0000000000aa', 'u17', 9);
  await como(db, U.s12, d => d.query(`update dorsal_jugador set dorsal = 11 where jugador_id = $1`, [P.j12]));
  await assert.rejects(como(db, U.s12, d => d.query(`update dorsal_jugador set jugador_id = '10000000-0000-0000-0000-0000000000aa' where dorsal = 11`)), /permission denied/);
  await assert.rejects(como(db, U.s12, d => d.query(`update dorsal_jugador set seleccion_id = 'u18'`)), /permission denied/);
  await como(db, U.s12, d => d.exec(`begin; update dorsal_jugador set dorsal = 9 where jugador_id = '${P.j12}'; update dorsal_jugador set dorsal = 11 where jugador_id = '10000000-0000-0000-0000-0000000000aa'; commit;`));   // intercambio
  const r = (await db.query(`select jugador_id, dorsal from dorsal_jugador order by dorsal`)).rows;
  assert.deepEqual(r.map(x => x.dorsal), [9, 11]);
  assert.equal(r.find(x => x.jugador_id === P.j12).dorsal, 9);
  await como(db, U.s12, d => d.query(`delete from dorsal_jugador where jugador_id = $1`, [P.j12]));
  assert.equal(await n(db, `select 1 from dorsal_jugador`), 1);
  await assert.rejects(como(db, U.s14, d => d.query(`update dorsal_jugador set dorsal = 50`)).then(r => { if (!r.affectedRows) throw new Error('sin filas'); }), /sin filas|row-level/);   // otra selección: no afecta a nada
});

test('dorsal: cada selección ve los suyos; coordinación y administración, todos; los cambios quedan en la auditoría', async () => {
  const db = await nuevaBD();
  await asigna(db, U.s12, P.j12, 'u17', 7);
  await asigna(db, U.s14, P.j14, 'u18', 10);
  assert.equal((await como(db, U.s12, d => d.query(`select * from dorsal_jugador`))).rows.length, 1);
  assert.equal((await como(db, U.coord, d => d.query(`select * from dorsal_jugador`))).rows.length, 2);
  assert.equal((await como(db, U.admin, d => d.query(`select * from dorsal_jugador`))).rows.length, 2);
  assert.equal((await como(db, U.baja12, d => d.query(`select * from dorsal_jugador`))).rows.length, 0);
  await assert.rejects(como(db, null, d => d.query(`select * from dorsal_jugador`)), /permission denied/);
  await como(db, U.s12, d => d.query(`update dorsal_jugador set dorsal = 8`));
  await como(db, U.s12, d => d.query(`delete from dorsal_jugador`));
  assert.equal(await n(db, `select 1 from auditoria where tabla='dorsal_jugador'`), 4);   // 2 altas + 1 cambio + 1 baja
});
