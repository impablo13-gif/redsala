// Directorio de fuentes oficiales (sql/38): datos comprobados, sin inventar; solo administración los cambia.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U } from './harness.js';

const q = (db, u, sql, p = []) => como(db, u, d => d.query(sql, p));

test('directorio: RFEF y las 19 territoriales, todas con fecha y método de comprobación y con enlace seguro; las enlaces solo de tipos conocidos', async () => {
  const db = await nuevaBD();
  const r = (await q(db, U.s12, `select id, ambito, url_oficial, estado, verificada_en, metodo_verificacion, enlaces, rfef_pagina from fuente_federativa order by id`)).rows;
  assert.equal(r.length, 20);
  assert.equal(r.filter(x => x.ambito === 'nacional').length, 1);
  assert.equal(r.filter(x => x.ambito === 'autonomico').length, 19);
  for (const x of r) {
    assert.equal(x.estado, 'verificada', x.id);
    assert.ok(x.verificada_en && x.metodo_verificacion, x.id);
    assert.match(x.url_oficial, /^https:\/\//, x.id);
    for (const [k, v] of Object.entries(x.enlaces)) { assert.match(k, /^(futsal|normativa|circulares|competiciones|licencias|formacion|selecciones|disciplina)$/); assert.match(v.url, /^https?:\/\//); assert.ok(v.etiqueta); }
    if (x.ambito === 'autonomico') assert.match(x.rfef_pagina, /^https:\/\/rfef\.es\/es\/federaciones\//, x.id);
  }
  const ids = r.map(x => x.id).sort();
  assert.deepEqual(ids, ['and', 'ara', 'ast', 'bal', 'can', 'cat', 'ceu', 'clm', 'cnt', 'cyl', 'ext', 'gal', 'mad', 'mel', 'mur', 'nav', 'pva', 'rfef', 'rio', 'val']);
});

test('directorio: lo leen todos los usuarios activos; solo administración cambia; una fuente «verificada» exige fecha y método; enlaces validados', async () => {
  const db = await nuevaBD();
  assert.ok((await q(db, U.ana12, `select count(*)::int n from fuente_federativa`)).rows[0].n === 20);
  await q(db, U.s12, `update fuente_federativa set notas='x' where id='mad'`);                       // sin permiso de fila: no cambia nada
  assert.notEqual((await db.query(`select notas from fuente_federativa where id='mad'`)).rows[0].notas, 'x');
  await assert.rejects(q(db, U.admin, `update fuente_federativa set nombre_oficial='Otro' where id='mad'`), /permission denied/);
  await assert.rejects(q(db, U.admin, `update fuente_federativa set estado='verificada', verificada_en=null where id='mad'`), /check/i);
  await assert.rejects(q(db, U.admin, `update fuente_federativa set enlaces='{"inventado":{"etiqueta":"x","url":"https://a.b"}}' where id='mad'`), /tipo de enlace no válido/);
  await assert.rejects(q(db, U.admin, `update fuente_federativa set enlaces='{"normativa":{"etiqueta":"x","url":"javascript:alert(1)"}}' where id='mad'`), /enlace no válido/);
  await q(db, U.admin, `update fuente_federativa set verificada_en=current_date, metodo_verificacion='Comprobación manual', notas='Revisada de nuevo' where id='mad'`);
  assert.equal((await db.query(`select notas from fuente_federativa where id='mad'`)).rows[0].notas, 'Revisada de nuevo');
  assert.ok((await db.query(`select count(*)::int n from auditoria where tabla='fuente_federativa'`)).rows[0].n >= 1);
});
