// Límite de edad por competición (sql/19): lo fijan administración y coordinación; supuesto «año − N» mientras no haya dato confirmado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U } from './harness.js';

const n = async (db, sql) => (await db.query(`select count(*)::int n from (${sql}) x`)).rows[0].n;
const alta = (db, uid, sel, comp, anio, origen = 'confirmado', fuente = 'Bases del campeonato, art. 5') =>
  como(db, uid, d => d.query(`insert into limite_edad (seleccion_id,temporada_id,competicion,anio_nacimiento_min,origen,fuente) values ($1,'2026-27',$2,$3,$4,$5)`, [sel, comp, anio, origen, fuente]));
const ref = (db, uid, sel) => como(db, uid, d => d.query(`select * from anio_limite_edad($1,'2026-27')`, [sel])).then(r => r.rows);

test('límite de edad: sin dato registrado se usa el supuesto «año en que termina la temporada − N» (2027 − N)', async () => {
  const db = await nuevaBD();
  assert.deepEqual((await ref(db, U.s12, 'u17')).map(r => [r.anio, r.origen]), [[2010, 'supuesto_por_defecto']]);
  assert.deepEqual((await ref(db, U.s12, 'u23')).map(r => [r.anio, r.origen]), [[2004, 'supuesto_por_defecto']]);
  assert.deepEqual((await ref(db, U.s12, 'u15f')).map(r => r.anio), [2012]);          // la rama femenina sigue la misma regla
  assert.equal((await ref(db, U.s12, 'sin_numero')).length, 0);                       // sin número en el id, no se inventa nada
});

test('límite de edad: solo administración y coordinación lo fijan; el resto, no', async () => {
  const db = await nuevaBD();
  await alta(db, U.admin, 'u17', 'Campeonato A', 2010);
  await alta(db, U.coord, 'u17', 'Campeonato B', 2010);
  for (const u of [U.s12, U.ana12, U.fis12, U.baja12]) await assert.rejects(alta(db, u, 'u17', 'Intento', 2010), /row-level security/);
  await assert.rejects(alta(db, null, 'u17', 'Anónimo', 2010), /permission denied/);
  assert.equal(await n(db, `select 1 from limite_edad`), 2);
});

test('límite de edad: confirmado exige fuente; el año debe ser plausible; el origen, válido', async () => {
  const db = await nuevaBD();
  await assert.rejects(alta(db, U.admin, 'u17', 'Sin fuente', 2010, 'confirmado', null), /check/i);
  await assert.rejects(alta(db, U.admin, 'u17', 'Fuente vacía', 2010, 'confirmado', ''), /check/i);
  await assert.rejects(alta(db, U.admin, 'u17', 'Año absurdo', 1850), /check/i);
  await assert.rejects(alta(db, U.admin, 'u17', 'Origen raro', 2010, 'inventado'), /check/i);
  await alta(db, U.admin, 'u17', 'Supuesto sin fuente', 2010, 'supuesto', null);          // un supuesto no necesita fuente
});

test('límite de edad: historial append-only; vale el último; la referencia lo usa', async () => {
  const db = await nuevaBD();
  await alta(db, U.admin, 'u19', 'Campeonato de España', 2007);
  await db.exec(`select pg_sleep(0.01)`);
  await alta(db, U.coord, 'u19', 'Campeonato de España', 2008, 'confirmado', 'Circular nº 12, art. 3');
  assert.equal(await n(db, `select 1 from limite_edad`), 2);
  const v = await como(db, U.admin, d => d.query(`select anio_nacimiento_min, fuente from limite_edad_actual where seleccion_id='u19'`));
  assert.deepEqual(v.rows.map(r => r.anio_nacimiento_min), [2008]);
  assert.deepEqual((await ref(db, U.coord, 'u19')).map(r => [r.anio, r.origen, r.competicion]), [[2008, 'confirmado', 'Campeonato de España']]);
  for (const u of [U.admin, U.coord]) {
    await assert.rejects(como(db, u, d => d.query(`update limite_edad set anio_nacimiento_min = 1999`)), /permission denied/);
    await assert.rejects(como(db, u, d => d.query(`delete from limite_edad`)), /permission denied/);
  }
});

test('límite de edad: cada selección ve solo los suyos; coordinación y administración, todos; queda en auditoría', async () => {
  const db = await nuevaBD();
  await alta(db, U.admin, 'u17', 'Campeonato A', 2010);
  await alta(db, U.admin, 'u18', 'Campeonato B', 2009);
  assert.equal((await como(db, U.s12, d => d.query(`select * from limite_edad`))).rows.length, 1);      // seleccionador de u17
  assert.equal((await como(db, U.s14, d => d.query(`select * from limite_edad`))).rows.length, 1);      // seleccionador de u18
  assert.equal((await como(db, U.coord, d => d.query(`select * from limite_edad`))).rows.length, 2);
  assert.equal((await como(db, U.baja12, d => d.query(`select * from limite_edad`))).rows.length, 0);
  await assert.rejects(como(db, null, d => d.query(`select * from limite_edad`)), /permission denied/);
  assert.equal(await n(db, `select 1 from auditoria where tabla='limite_edad'`), 2);
});
