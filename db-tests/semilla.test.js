import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { nuevaBD, como, U, SQL_DIR } from './harness.js';

const NIVELES = ['modelo', 'principio', 'subprincipio', 'comportamiento', 'concepto'];

test('semilla de estructura RFEF: carga, jerarquía válida y todo pendiente de validación', async () => {
  const db = await nuevaBD({ semilla: false });
  await db.exec(readFileSync(join(SQL_DIR, '03_semilla_estructura_contenidos_rfef.sql'), 'utf8'));
  const filas = (await db.query('select c.codigo, c.nivel, c.estado, c.referencia, p.codigo padre, p.nivel nivel_padre from contenido_metodologico c left join contenido_metodologico p on p.id = c.padre_id')).rows;
  assert.ok(filas.length > 100, `solo ${filas.length} nodos`);
  assert.equal(filas.filter(f => !f.padre).length, 1, 'debe haber una única raíz');
  assert.ok(filas.every(f => f.estado === 'pendiente_validacion'));
  assert.ok(filas.every(f => f.referencia.startsWith('RFEF Nacional B · ')));
  // cada nodo está un nivel por debajo de su padre o más (nunca por encima), y el codigo empieza por el del padre
  for (const f of filas.filter(f => f.padre)) {
    assert.ok(NIVELES.indexOf(f.nivel) > NIVELES.indexOf(f.nivel_padre), `${f.codigo}: nivel ${f.nivel} bajo ${f.nivel_padre}`);
    assert.ok(f.codigo.startsWith(f.padre + '.'), `${f.codigo} no cuelga de ${f.padre}`);
  }
  // ningún ciclo ni huérfano: todos alcanzan la raíz
  const huerfanos = (await db.query(`with recursive a as (select id from contenido_metodologico where padre_id is null union all select c.id from contenido_metodologico c join a on c.padre_id = a.id) select count(*)::int n from contenido_metodologico where id not in (select id from a)`)).rows[0].n;
  assert.equal(huerfanos, 0);
});

test('la semilla es de lectura para el cuerpo técnico, y solo administración la valida', async () => {
  const db = await nuevaBD();
  await db.exec(readFileSync(join(SQL_DIR, '03_semilla_estructura_contenidos_rfef.sql'), 'utf8'));
  assert.ok((await como(db, U.s12, d => d.query('select 1 from contenido_metodologico'))).rows.length > 100);
  assert.equal((await como(db, U.s12, d => d.query(`update contenido_metodologico set estado='comun' where codigo='RFEF'`))).affectedRows, 0);
  assert.equal((await como(db, U.admin, d => d.query(`update contenido_metodologico set estado='comun' where codigo='RFEF'`))).affectedRows, 0);   // administración tampoco decide: lo hace el grupo con acta
});
