// Personalización (sql/41): logotipo, tipografía y campos personalizados del jugador.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';

const q = (db, u, sql, p = []) => como(db, u, d => d.query(sql, p));
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const guarda = (db, u, o = {}) => q(db, u, `select guardar_config_organizacion($1,$2,$3,$4,$5,$6::jsonb,$7,$8)`,
  [o.nombre ?? 'Mi organización', null, '#1F4E79', '#7FD0E8', [], '{}', o.logo ?? null, o.tipo ?? 'sistema']);
const campo = (db, u, et, tipo, op = []) => q(db, u, `select crear_campo_personalizado($1,$2,$3) id`, [et, tipo, op]).then(r => r.rows[0].id);

test('logotipo y tipografía: imagen PNG/JPEG/WebP acotada, sin SVG ni enlaces; tipografía de una lista cerrada', async () => {
  const db = await nuevaBD();
  await guarda(db, U.admin, { logo: PNG, tipo: 'serif' });
  const c = (await q(db, U.ana12, `select logo, tipografia from config_organizacion()`)).rows[0];
  assert.deepEqual([c.logo, c.tipografia], [PNG, 'serif']);
  await assert.rejects(guarda(db, U.admin, { logo: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }), /PNG, JPEG o WebP/);
  await assert.rejects(guarda(db, U.admin, { logo: 'https://ejemplo.invalid/logo.png' }), /PNG, JPEG o WebP/);
  await assert.rejects(guarda(db, U.admin, { logo: 'data:image/png;base64,' + 'A'.repeat(200100) }), /pesa demasiado|check/i);
  await assert.rejects(guarda(db, U.admin, { tipo: 'Comic Sans' }), /check/i);
  await assert.rejects(guarda(db, U.s12, { logo: PNG }), /solo administración/);
  await guarda(db, U.admin, { logo: '' });                                                         // quitar el logotipo
  assert.equal((await q(db, U.s12, `select logo from config_organizacion()`)).rows[0].logo, null);
});

test('campos personalizados: los define solo administración; tipos fijos; clave única y estable', async () => {
  const db = await nuevaBD();
  await assert.rejects(campo(db, U.s12, 'Mi criterio', 'texto'), /solo administración/);
  await assert.rejects(campo(db, U.admin, 'Estado', 'lista', ['Una sola']), /check/i);
  await assert.rejects(campo(db, U.admin, 'Texto', 'texto', ['sobra']), /check/i);
  await assert.rejects(campo(db, U.admin, 'Raro', 'imagen'), /check/i);
  await assert.rejects(campo(db, U.admin, '!!', 'texto'), /no es válida|check/i);
  const a = await campo(db, U.admin, 'Criterio propio', 'texto');
  const b = await campo(db, U.admin, 'Criterio propio', 'numero');
  const claves = (await db.query(`select clave from campo_personalizado order by orden`)).rows.map(r => r.clave);
  assert.deepEqual(claves, ['criterio_propio', 'criterio_propio_2']);
  assert.equal((await q(db, U.ana12, `select count(*)::int n from campo_personalizado`)).rows[0].n, 2);        // todos los activos lo leen
  await q(db, U.admin, `select cambiar_campo_personalizado($1,'Criterio renombrado',null,null)`, [a]);
  assert.equal((await db.query(`select etiqueta, clave from campo_personalizado where id='${a}'`)).rows[0].etiqueta, 'Criterio renombrado');
  assert.equal((await db.query(`select clave from campo_personalizado where id='${a}'`)).rows[0].clave, 'criterio_propio');   // la clave no cambia
  await assert.rejects(q(db, U.s12, `update campo_personalizado set activo=false where id=$1`, [b]), /permission denied/);
  assert.ok((await db.query(`select count(*)::int n from auditoria where tabla='campo_personalizado'`)).rows[0].n >= 2);
});

test('valores: validan el tipo, solo los edita quien puede editar al jugador, y los ve quien puede verlo', async () => {
  const db = await nuevaBD();
  const txt = await campo(db, U.admin, 'Criterio propio', 'texto');
  const num = await campo(db, U.admin, 'Nivel interno', 'numero');
  const fec = await campo(db, U.admin, 'Fecha de revisión', 'fecha');
  const sn = await campo(db, U.admin, 'Disponible fines de semana', 'si_no');
  const lis = await campo(db, U.admin, 'Perfil', 'lista', ['Pívot', 'Ala', 'Cierre']);
  const pon = (u, c, v, j = P.j12) => q(db, u, `insert into valor_campo_jugador (campo_id,jugador_id,valor) values ($1,$2,$3)`, [c, j, v]);
  await assert.rejects(pon(U.s12, num, 'alto'), /número/);
  await assert.rejects(pon(U.s12, fec, '31/02/2026'), /fecha/);
  await assert.rejects(pon(U.s12, sn, 'quizá'), /sí o no/);
  await assert.rejects(pon(U.s12, lis, 'Portero'), /opciones/);
  await assert.rejects(pon(U.s14, txt, 'otra selección'), /row-level security/);                    // j12 es de la u17
  await assert.rejects(pon(U.ana12, txt, 'el analista no edita jugadores'), /row-level security/);
  await pon(U.s12, num, '7,5'); await pon(U.s12, fec, '2026-11-01'); await pon(U.s12, sn, 'si'); await pon(U.s12, lis, 'Ala'); await pon(U.s12, txt, 'Lee bien el cierre de espacios');
  await q(db, U.s12, `update valor_campo_jugador set valor='Lee muy bien el cierre' where campo_id=$1 and jugador_id=$2`, [txt, P.j12]);
  assert.equal((await q(db, U.s12, `select valor from valor_campo_jugador where campo_id=$1`, [txt])).rows[0].valor, 'Lee muy bien el cierre');
  assert.equal((await q(db, U.ana12, `select count(*)::int n from valor_campo_jugador`)).rows[0].n, 5);   // quien puede ver al jugador, ve los valores
  assert.equal((await q(db, U.s14, `select count(*)::int n from valor_campo_jugador`)).rows[0].n, 0);      // otra selección, no
  await assert.rejects(q(db, U.s12, `update valor_campo_jugador set jugador_id=$2 where campo_id=$1`, [txt, P.j14]), /permission denied/);
  // un campo desactivado ya no admite valores nuevos
  await q(db, U.admin, `select cambiar_campo_personalizado($1,null,null,false)`, [num]);
  await assert.rejects(q(db, U.s12, `update valor_campo_jugador set valor='9' where campo_id=$1`, [num]), /desactivado/);
  await q(db, U.s12, `delete from valor_campo_jugador where campo_id=$1`, [txt]);
  assert.equal((await q(db, U.s12, `select count(*)::int n from valor_campo_jugador where campo_id=$1`, [txt])).rows[0].n, 0);
});

test('exportación del titular incluye los campos personalizados con su etiqueta; seudonimizar y borrar los eliminan', async () => {
  const db = await nuevaBD();
  const c = await campo(db, U.admin, 'Criterio propio', 'texto');
  await q(db, U.s12, `insert into valor_campo_jugador (campo_id,jugador_id,valor) values ($1,$2,'Lee bien el juego')`, [c, P.j12]);
  const x = (await q(db, U.admin, `select exportar_jugador($1) r`, [P.j12])).rows[0].r;
  assert.deepEqual(x.campos_personalizados, [{ campo: 'Criterio propio', valor: 'Lee bien el juego' }]);
  await q(db, U.admin, `select suprimir_jugador('${P.j12}','seudonimizar','solicitud_titular')`);
  assert.equal((await db.query(`select count(*)::int n from valor_campo_jugador`)).rows[0].n, 0);
});
