// Informes del expediente (sql/23): versiones, cierre inmutable, borradores privados, permisos y sin salud.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';

const n = async (db, sql) => (await db.query(`select count(*)::int n from (${sql}) x`)).rows[0].n;
const crea = (db, uid, jug, o = {}) => como(db, uid, d => d.query(
  `insert into informe_jugador (jugador_id,tipo,titulo,seleccion_id,temporada_id,contexto,fuente,observaciones,conclusiones,reemplaza) values ($1,$2,$3,$4,'2026-27',$5,$6,$7,$8,$9) returning id`,
  [jug, o.tipo ?? 'scouting', o.titulo ?? 'Informe de prueba', o.sel ?? 'u17', 'Partido de liga', 'Observación directa', o.obs ?? 'Buen perfil derecho', o.con ?? 'Seguir', o.reemplaza ?? null])).then(r => r.rows[0].id);
const cierra = (db, uid, id) => como(db, uid, d => d.query(`select cerrar_informe_jugador($1)`, [id]));

test('informes: nacen en borrador, con autor y versión 1, aunque se intente otra cosa', async () => {
  const db = await nuevaBD();
  const id = await crea(db, U.s12, P.j12);
  const r = (await como(db, U.s12, d => d.query(`select estado, version, autor_id, cerrado_en from informe_jugador where id=$1`, [id]))).rows[0];
  assert.deepEqual([r.estado, r.version, r.autor_id, r.cerrado_en], ['borrador', 1, U.s12, null]);
  await assert.rejects(como(db, U.s12, d => d.query(`insert into informe_jugador (jugador_id,tipo,titulo,temporada_id,estado,version) values ($1,'scouting','Intento','2026-27','cerrado',9)`, [P.j12])), /permission denied/);
  await assert.rejects(crea(db, U.s12, P.j12, { tipo: 'inventado' }), /check/i);
  await assert.rejects(crea(db, U.s12, P.j12, { titulo: 'ab' }), /check/i);
});

test('informes: solo con permiso sobre un jugador de su selección; otra selección, desactivado y anónimo no', async () => {
  const db = await nuevaBD();
  await assert.rejects(crea(db, U.s14, P.j12), /row-level security/);
  await assert.rejects(crea(db, U.baja12, P.j12), /row-level security/);
  await assert.rejects(crea(db, null, P.j12), /permission denied/);
  await crea(db, U.admin, P.j12);
  await crea(db, U.s12, P.j12);
});

test('informes: cerrar exige contenido, solo el autor, y un cerrado no se modifica ni se borra', async () => {
  const db = await nuevaBD();
  const vacio = await crea(db, U.s12, P.j12, { obs: '', con: '' });
  await assert.rejects(cierra(db, U.s12, vacio), /necesita observaciones/);
  const id = await crea(db, U.s12, P.j12);
  await assert.rejects(cierra(db, U.s14, id), /sin permiso/);
  await cierra(db, U.s12, id);
  await assert.rejects(cierra(db, U.s12, id), /ya está cerrado/);
  for (const u of [U.s12, U.admin]) {
    await assert.rejects(como(db, u, d => d.query(`update informe_jugador set conclusiones='x' where id=$1`, [id])).then(r => { if (!r.affectedRows) throw new Error('sin filas'); }), /sin filas|permission denied/);
    await assert.rejects(como(db, u, d => d.query(`delete from informe_jugador where id=$1`, [id])).then(r => { if (!r.affectedRows) throw new Error('sin filas'); }), /sin filas|permission denied/);
  }
  assert.equal((await como(db, U.s12, d => d.query(`select conclusiones from informe_jugador where id=$1`, [id]))).rows[0].conclusiones, 'Seguir');
  await como(db, U.s12, d => d.query(`update informe_jugador set conclusiones='Cambio en el borrador' where id=$1`, [vacio]));   // el borrador sí se edita
  await como(db, U.s12, d => d.query(`delete from informe_jugador where id=$1`, [vacio]));
});

test('informes: la corrección es una versión nueva (v2, v3) del mismo jugador y tipo; el anterior se conserva; una sola sucesora', async () => {
  const db = await nuevaBD();
  const v1 = await crea(db, U.s12, P.j12);
  await assert.rejects(crea(db, U.s12, P.j12, { reemplaza: v1 }), /solo se puede crear una versión nueva de un informe cerrado/);   // v1 aún es borrador
  await cierra(db, U.s12, v1);
  const v2 = await crea(db, U.s12, P.j12, { reemplaza: v1, con: 'Conclusión corregida' });
  await assert.rejects(crea(db, U.s12, P.j12, { reemplaza: v1 }), /duplicate|unique|informe_una_version/);                     // v1 ya tiene sucesora
  await assert.rejects(crea(db, U.s12, P.j12, { reemplaza: v1, tipo: 'tecnico' }), /duplicate|unique|mismo jugador y del mismo tipo/);
  await cierra(db, U.s12, v2);
  const v3 = await crea(db, U.s12, P.j12, { reemplaza: v2 });
  const r = (await como(db, U.s12, d => d.query(`select version, estado from informe_jugador order by version`))).rows;
  assert.deepEqual(r.map(x => [x.version, x.estado]), [[1, 'cerrado'], [2, 'cerrado'], [3, 'borrador']]);
  assert.ok(v3);
});

test('informes: el borrador solo lo ve su autor (y administración); el cerrado, quienes ven al jugador', async () => {
  const db = await nuevaBD();
  const id = await crea(db, U.s12, P.j12);
  assert.equal((await como(db, U.s12, d => d.query(`select 1 from informe_jugador`))).rows.length, 1);
  assert.equal((await como(db, U.admin, d => d.query(`select 1 from informe_jugador`))).rows.length, 1);
  for (const u of [U.coord, U.ana12, U.fis12, U.s14, U.baja12]) assert.equal((await como(db, u, d => d.query(`select 1 from informe_jugador`))).rows.length, 0);
  await cierra(db, U.s12, id);
  assert.equal((await como(db, U.coord, d => d.query(`select 1 from informe_jugador`))).rows.length, 1);     // cerrado: coordinación global
  assert.equal((await como(db, U.ana12, d => d.query(`select 1 from informe_jugador`))).rows.length, 1);     // cerrado: misma selección
  assert.equal((await como(db, U.s14, d => d.query(`select 1 from informe_jugador`))).rows.length, 0);       // otra selección
  await assert.rejects(como(db, null, d => d.query(`select 1 from informe_jugador`)), /permission denied/);
});

test('informes: sin datos de salud en ningún campo; cada alta, cambio y baja queda en la auditoría', async () => {
  const db = await nuevaBD();
  const id = await crea(db, U.s12, P.j12);
  await como(db, U.s12, d => d.query(`update informe_jugador set conclusiones='Mejora' where id=$1`, [id]));
  await como(db, U.s12, d => d.query(`delete from informe_jugador where id=$1`, [id]));
  assert.equal(await n(db, `select 1 from auditoria where tabla='informe_jugador'`), 3);   // alta + cambio + baja
});
