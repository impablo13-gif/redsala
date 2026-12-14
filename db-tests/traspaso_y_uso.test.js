// Traspaso de cargo y medición de uso agregada (sql/35)
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';

const q = (db, u, sql, p = []) => como(db, u, d => d.query(sql, p));
const T = '2026-27';

async function preparar() {
  const db = await nuevaBD();
  const id = (await q(db, U.s12, `insert into traspaso (seleccion_id,temporada_id,titulo) values ('u17',$1,'Traspaso de cargo U-17') returning id`, [T])).rows[0].id;
  return { db, id };
}
const nota = (db, u, id, texto, j = null) => q(db, u, `insert into traspaso_item (traspaso_id,jugador_id,texto) values ($1,$2,$3)`, [id, j, texto]);
const ver = async (db, u) => (await q(db, u, `select id from traspaso`)).rows.length;
const verNotas = async (db, u) => (await q(db, u, `select id from traspaso_item`)).rows.length;

test('traspaso: borrador solo del autor; sin salud; no se cita a jugadores que no se ven; entregar exige notas', async () => {
  const { db, id } = await preparar();
  await assert.rejects(q(db, U.s14, `insert into traspaso (seleccion_id,temporada_id,titulo) values ('u17',$1,'Intruso de otra selección')`, [T]), /row-level security/);
  await assert.rejects(q(db, U.ana12, `insert into traspaso (seleccion_id,temporada_id,titulo) values ('u17',$1,'Analista sin convocar')`, [T]), /row-level security/);
  await assert.rejects(q(db, U.s12, `insert into traspaso (seleccion_id,temporada_id,titulo,autor_id) values ('u17',$1,'Falsear autor',$2)`, [T, U.s14]), /permission denied/);
  await assert.rejects(q(db, U.s12, `insert into traspaso (seleccion_id,temporada_id,titulo,estado) values ('u17',$1,'Nace entregado','entregado')`, [T]), /permission denied/);
  await assert.rejects(nota(db, U.s12, id, '   '), /check/i);
  await assert.rejects(nota(db, U.s14, id, 'Nota de otro en mi traspaso'), /row-level security/);
  await assert.rejects(q(db, U.s12, `select entregar_traspaso($1)`, [id]), /sin notas/);
  await nota(db, U.s12, id, 'Reunión con clubes antes de cada ventana: conviene avisar con 10 días');
  await nota(db, U.s12, id, 'Buen carácter competitivo, sube de ritmo en partidos largos', P.j12);
  assert.equal(await ver(db, U.s12), 1); assert.equal(await verNotas(db, U.s12), 2);
  for (const u of [U.ana12, U.s14, U.admin, U.coord, U.fis12]) { assert.equal(await ver(db, u), 0, 'borrador no visible: ' + u); assert.equal(await verNotas(db, u), 0); }
  await q(db, U.s12, `update traspaso set titulo='Traspaso U-17 temporada 26-27' where id=$1`, [id]);
  await q(db, U.s12, `update traspaso_item set texto='Texto corregido en borrador' where traspaso_id=$1 and jugador_id is null`, [id]);
  await assert.rejects(q(db, U.s12, `update traspaso set seleccion_id='u18' where id=$1`, [id]), /permission denied/);
  await assert.rejects(q(db, U.s12, `update traspaso_item set jugador_id=null, traspaso_id=$1 where jugador_id is not null`, [id]), /permission denied/);
  await assert.rejects(q(db, U.s14, `select entregar_traspaso($1)`, [id]), /sin acceso/);
});

test('entregado: lo ve el personal con convocar de la selección, queda fijado y quien deja la selección pierde el acceso', async () => {
  const { db, id } = await preparar();
  await nota(db, U.s12, id, 'Aviso general de continuidad del grupo');
  await nota(db, U.s12, id, 'Observar más de cerca su rendimiento en pista pequeña', P.j12);
  await q(db, U.s12, `select entregar_traspaso($1)`, [id]);
  await assert.rejects(q(db, U.s12, `select entregar_traspaso($1)`, [id]), /ya está entregado/);
  // fijado: ni cambiar, ni borrar, ni añadir
  await q(db, U.s12, `update traspaso set titulo='Cambio posterior al entregar' where id=$1`, [id]);
  await q(db, U.s12, `update traspaso_item set texto='Cambio posterior al entregar' where traspaso_id=$1`, [id]);
  await q(db, U.s12, `delete from traspaso_item where traspaso_id=$1`, [id]);
  await q(db, U.s12, `delete from traspaso where id=$1`, [id]);
  await assert.rejects(nota(db, U.s12, id, 'Añadido después de entregar'), /row-level security/);
  const t = (await db.query(`select titulo, estado from traspaso`)).rows[0]; assert.equal(t.titulo, 'Traspaso de cargo U-17'); assert.equal(t.estado, 'entregado');
  assert.equal((await db.query(`select count(*)::int n from traspaso_item where texto like 'Cambio posterior%'`)).rows[0].n, 0);
  assert.equal((await db.query(`select count(*)::int n from traspaso_item`)).rows[0].n, 2);
  // un nuevo seleccionador de la U-17 lo ve; otras selecciones, analista, físico, administración y coordinación no
  await db.exec(`insert into auth.users (id) values ('90000000-0000-0000-0000-000000000099') on conflict do nothing;
    insert into perfil (id,nombre,cargo) values ('90000000-0000-0000-0000-000000000099','Nuevo seleccionador','Seleccionador') on conflict do nothing;
    insert into miembro (usuario_id,seleccion_id,rol_tecnico) values ('90000000-0000-0000-0000-000000000099','u17','seleccionador')`);
  const nuevo = '90000000-0000-0000-0000-000000000099';
  assert.equal(await ver(db, nuevo), 1); assert.equal(await verNotas(db, nuevo), 2);
  for (const u of [U.ana12, U.s14, U.admin, U.coord, U.fis12]) { assert.equal(await ver(db, u), 0, 'no debe verlo ' + u); assert.equal(await verNotas(db, u), 0); }
  // el saliente, al dejar de ser miembro, pierde el acceso
  await db.exec(`delete from miembro where usuario_id='${U.s12}' and seleccion_id='u17'`);
  assert.equal(await ver(db, U.s12), 0); assert.equal(await verNotas(db, U.s12), 0);
  assert.equal(await ver(db, nuevo), 1);
});

test('derechos del titular: la exportación incluye las notas de traspaso; seudonimizar las vacía y borrar las elimina', async () => {
  const { db, id } = await preparar();
  await nota(db, U.s12, id, 'Nota general sin jugador');
  await nota(db, U.s12, id, 'Nota que cita al jugador', P.j12);
  await q(db, U.s12, `select entregar_traspaso($1)`, [id]);
  const ex = (await q(db, U.admin, `select exportar_jugador($1) r`, [P.j12])).rows[0].r;
  assert.equal(ex.notas_traspaso.length, 1);
  await q(db, U.admin, `select suprimir_jugador('${P.j12}','seudonimizar','solicitud_titular')`);
  const r = (await db.query(`select jugador_id, texto from traspaso_item`)).rows;
  assert.equal(r.length, 2);
  assert.equal(r.find(x => x.jugador_id).texto, '[suprimido]');                                      // se vacía la nota del jugador
  assert.equal(r.find(x => !x.jugador_id).texto, 'Nota general sin jugador');                         // la general se conserva
  await q(db, U.admin, `select suprimir_jugador('${P.j12}','borrar','solicitud_titular')`);
  assert.equal((await db.query(`select count(*)::int n from traspaso_item where jugador_id is not null`)).rows[0].n, 0);
  assert.equal((await db.query(`select count(*)::int n from traspaso_item`)).rows[0].n, 1);
});

test('uso: solo cuenta aperturas por sección y día, sin identidad; lo lee administración o coordinación; valida el nombre', async () => {
  const db = await nuevaBD();
  await q(db, U.s12, `select registrar_uso('convocatorias')`);
  await q(db, U.s12, `select registrar_uso('convocatorias')`);
  await q(db, U.s14, `select registrar_uso('convocatorias')`);
  await q(db, U.ana12, `select registrar_uso('red')`);
  await assert.rejects(q(db, U.s12, `select registrar_uso('Nombre con espacios y datos')`), /no válida/);
  await assert.rejects(q(db, U.s12, `select registrar_uso('')`), /no válida/);
  const cols = (await db.query(`select column_name from information_schema.columns where table_name='uso_diario' order by 1`)).rows.map(r => r.column_name);
  assert.deepEqual(cols, ['dia', 'n', 'seccion']);                                                    // ni usuario ni jugador
  await assert.rejects(q(db, U.s12, `select * from uso_diario`), /permission denied/);
  await assert.rejects(q(db, U.s12, `insert into uso_diario (seccion,n) values ('x',100)`), /permission denied/);
  await assert.rejects(q(db, U.s12, `select * from resumen_uso()`), /solo administración/);
  for (const u of [U.admin, U.coord]) {
    const r = (await q(db, u, `select * from resumen_uso()`)).rows;
    assert.deepEqual(r.map(x => [x.seccion, x.aperturas, x.dias_con_uso]), [['convocatorias', 3, 1], ['red', 1, 1]]);
  }
  assert.equal((await q(db, U.admin, `select * from resumen_uso(current_date + 1, current_date + 2)`)).rows.length, 0);   // fuera del rango
});

test('hechos del traspaso: recuentos sin nombres, fijados al entregar y no falseables', async () => {
  const { db, id } = await preparar();
  await assert.rejects(q(db, U.s14, `select hechos_traspaso('u17')`), /sin acceso/);
  await assert.rejects(q(db, U.ana12, `select hechos_traspaso('u17')`), /sin acceso/);
  const vivo = (await q(db, U.s12, `select hechos_traspaso('u17') h`)).rows[0].h;
  assert.equal(typeof vivo.jugadores_en_plantilla, 'number');
  assert.ok(!/Jugador|Demo/.test(JSON.stringify(vivo)), 'sin nombres');
  await assert.rejects(q(db, U.s12, `update traspaso set hechos='{}' where id=$1`, [id]), /permission denied/);
  await assert.rejects(q(db, U.s12, `insert into traspaso (seleccion_id,temporada_id,titulo,hechos) values ('u17',$1,'Con hechos falsos','{}')`, [T]), /permission denied/);
  assert.equal((await db.query(`select hechos from traspaso where id='${id}'`)).rows[0].hechos, null);              // borrador: aún sin hechos
  await nota(db, U.s12, id, 'Nota general');
  await q(db, U.s12, `select entregar_traspaso($1)`, [id]);
  const h = (await db.query(`select hechos from traspaso where id='${id}'`)).rows[0].hechos;
  assert.equal(h.jugadores_en_plantilla, vivo.jugadores_en_plantilla);
  await db.exec(`insert into jugador (id,nombre,apellidos,nacimiento) values ('10000000-0000-0000-0000-0000000000c9','Nuevo','Llegado','2014-05-05');
    insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado,desde) values ('10000000-0000-0000-0000-0000000000c9','u17','${T}','seguimiento','2026-09-01')`);
  const despues = (await q(db, U.s12, `select hechos_traspaso('u17') h`)).rows[0].h;
  assert.equal((await db.query(`select hechos from traspaso where id='${id}'`)).rows[0].hechos.jugadores_en_plantilla, vivo.jugadores_en_plantilla);   // la foto no cambia
  assert.equal(despues.jugadores_en_plantilla, vivo.jugadores_en_plantilla + 1);
});

test('estado de entrega: administración y coordinación ven quién ha entregado, nunca el contenido', async () => {
  const { db, id } = await preparar();
  const est = async (u) => (await q(db, u, `select seleccion_id, usuario, estado from estado_traspasos('${T}')`)).rows;
  await assert.rejects(est(U.s12), /solo administración/);
  await assert.rejects(est(U.ana12), /solo administración/);
  const de = (r, sel) => r.filter(x => x.seleccion_id === sel);
  let r = await est(U.admin);
  assert.ok(de(r, 'u17').length >= 1); assert.ok(de(r, 'u17').every(x => x.estado === 'borrador'));     // s12 tiene borrador
  assert.ok(de(r, 'u18').every(x => x.estado === 'sin traspaso'));
  await nota(db, U.s12, id, 'Nota para entregar');
  await q(db, U.s12, `select entregar_traspaso($1)`, [id]);
  r = await est(U.coord); assert.ok(de(r, 'u17').every(x => x.estado === 'entregado'));
  assert.deepEqual(Object.keys(r[0]).sort(), ['estado', 'seleccion_id', 'usuario']);                     // ni títulos ni notas
});
