// Vínculo tarea/sesión ↔ concepto (sql/28)
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U } from './harness.js';

async function preparar() {
  const db = await nuevaBD();
  await como(db, U.admin, d => d.query(`select admin_grupo_alta($1,'metodologia')`, [U.s12]));
  const c = (await como(db, U.s12, d => d.query(`insert into concepto (codigo,nombre,area,nivel,definicion) values ('TEC.PAS','Pase','tecnica',2,'Definición suficientemente larga.') returning id`))).rows[0].id;
  const t = (await como(db, U.s12, d => d.query(`insert into tarea (nombre,objetivo,seleccion_id,visibilidad) values ('Rondo 4c2','Mejorar el pase','u17','seleccion') returning id`))).rows[0].id;
  const s = (await como(db, U.s12, d => d.query(`insert into sesion (seleccion_id,objetivo_principal,visibilidad) values ('u17','Salida de presión','seleccion') returning id`))).rows[0].id;
  return { db, c, t, s };
}

test('tarea_concepto: solo el autor vincula y desvincula; la ve quien ve la tarea', async () => {
  const { db, c, t } = await preparar();
  await como(db, U.s12, d => d.query(`insert into tarea_concepto (tarea_id,concepto_id) values ($1,$2)`, [t, c]));
  await assert.rejects(como(db, U.ana12, d => d.query(`insert into tarea_concepto (tarea_id,concepto_id) values ($1,$2)`, [t, c])), /row-level security|duplicate/);
  assert.equal((await como(db, U.ana12, d => d.query(`select 1 from tarea_concepto`))).rows.length, 1);      // la misma selección la ve
  assert.equal((await como(db, U.s14, d => d.query(`select 1 from tarea_concepto`))).rows.length, 0);        // otra selección no
  await assert.rejects(como(db, null, d => d.query(`select 1 from tarea_concepto`)), /permission denied/);
  assert.equal((await como(db, U.ana12, d => d.query(`delete from tarea_concepto`))).affectedRows, 0);        // no es el autor
  await como(db, U.s12, d => d.query(`delete from tarea_concepto where tarea_id=$1`, [t]));
});

test('sesion_concepto: igual que las tareas; no se duplica el vínculo', async () => {
  const { db, c, s } = await preparar();
  await como(db, U.s12, d => d.query(`insert into sesion_concepto (sesion_id,concepto_id) values ($1,$2)`, [s, c]));
  await assert.rejects(como(db, U.s12, d => d.query(`insert into sesion_concepto (sesion_id,concepto_id) values ($1,$2)`, [s, c])), /duplicate|primary/);
  await assert.rejects(como(db, U.s14, d => d.query(`insert into sesion_concepto (sesion_id,concepto_id) values ($1,$2)`, [s, c])), /row-level security/);
  assert.equal((await como(db, U.s14, d => d.query(`select 1 from sesion_concepto`))).rows.length, 0);
});

test('borrar una tarea o un concepto arrastra sus vínculos', async () => {
  const { db, c, t } = await preparar();
  await como(db, U.s12, d => d.query(`insert into tarea_concepto (tarea_id,concepto_id) values ($1,$2)`, [t, c]));
  await como(db, U.s12, d => d.query(`delete from tarea where id=$1`, [t]));
  assert.equal((await db.query(`select count(*)::int n from tarea_concepto`)).rows[0].n, 0);
});
