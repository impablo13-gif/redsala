// Convocatorias (sql/25): tipo y ciclo de vida, convocados con pertenencia vigente, suplentes y bajas, historial de cambios y derivación.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';

const n = async (db, sql) => (await db.query(`select count(*)::int n from (${sql}) x`)).rows[0].n;
const crea = (db, uid, o = {}) => como(db, uid, d => d.query(
  `insert into convocatoria (seleccion_id, titulo, tipo, temporada_id, notas) values ($1,$2,$3,'2026-27',$4) returning id`,
  [o.sel ?? 'u17', o.titulo ?? 'Concentración de noviembre', o.tipo ?? 'preseleccion', o.notas ?? null])).then(r => r.rows[0].id);
const anade = (db, uid, cid, jug, estado = 'convocado') => como(db, uid, d => d.query(`insert into convocado (convocatoria_id, jugador_id, estado) values ($1,$2,$3)`, [cid, jug, estado]));
const fn = (db, uid, nombre, ...args) => como(db, uid, d => d.query(`select ${nombre}(${args.map((_, i) => '$' + (i + 1)).join(',')}) as r`, args)).then(r => r.rows[0].r);

test('convocatorias: la crea quien tiene «convocar» en esa selección; nace en borrador y el estado no se falsea', async () => {
  const db = await nuevaBD();
  const id = await crea(db, U.s12);
  const c = (await como(db, U.s12, d => d.query(`select estado, tipo, publicada_en from convocatoria where id=$1`, [id]))).rows[0];
  assert.deepEqual([c.estado, c.tipo, c.publicada_en], ['borrador', 'preseleccion', null]);
  await assert.rejects(como(db, U.s12, d => d.query(`insert into convocatoria (seleccion_id,titulo,estado) values ('u17','Intento','publicada')`)), /permission denied/);
  await assert.rejects(como(db, U.s12, d => d.query(`update convocatoria set estado='cerrada' where id=$1`, [id])), /permission denied/);
  await assert.rejects(crea(db, U.s14), /row-level security/);                 // seleccionador de otra selección
  await assert.rejects(crea(db, U.baja12), /row-level security/);
  await assert.rejects(crea(db, null), /permission denied/);
  await assert.rejects(crea(db, U.s12, { tipo: 'inventada' }), /check/i);
  await assert.rejects(crea(db, U.s12, { titulo: 'ab' }), /check/i);
});

test('convocados: solo jugadores con pertenencia vigente en la selección; estados válidos (suplente, baja…); sin duplicados', async () => {
  const db = await nuevaBD();
  const id = await crea(db, U.s12);
  await anade(db, U.s12, id, P.j12);
  await assert.rejects(anade(db, U.s12, id, P.j12), /duplicate|primary/);
  await assert.rejects(anade(db, U.s12, id, P.j14), /pertenencia vigente|row-level security/);     // j14 es de otra selección
  await assert.rejects(anade(db, U.s12, id, P.jmov), /pertenencia vigente|row-level security/);    // su pertenencia a u17 está cerrada
  await assert.rejects(anade(db, U.s12, id, P.j12, 'estrella'), /check/i);
  await db.exec(`insert into jugador (id,nombre,apellidos,nacimiento) values ('10000000-0000-0000-0000-0000000000bb','Otro','Demo','2014-01-01');
                 insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado,desde) values ('10000000-0000-0000-0000-0000000000bb','u17','2026-27','seguimiento','2026-09-01')`);
  await anade(db, U.s12, id, '10000000-0000-0000-0000-0000000000bb', 'suplente');
  await assert.rejects(anade(db, U.ana12, id, P.j12), /row-level security|duplicate/);              // analista sin «convocar»
  assert.equal(await n(db, `select 1 from convocado where convocatoria_id='${id}'`), 2);
});

test('ciclo: publicar exige jugadores; publicada permite altas y cambios pero no eliminar; cerrada no se toca', async () => {
  const db = await nuevaBD();
  const id = await crea(db, U.s12);
  await assert.rejects(fn(db, U.s12, 'publicar_convocatoria', id), /al menos un jugador/);
  await anade(db, U.s12, id, P.j12);
  await assert.rejects(fn(db, U.s14, 'publicar_convocatoria', id), /sin permiso/);
  await fn(db, U.s12, 'publicar_convocatoria', id);
  await assert.rejects(fn(db, U.s12, 'publicar_convocatoria', id), /solo se publica/);
  await como(db, U.s12, d => d.query(`update convocado set estado='baja' where convocatoria_id=$1 and jugador_id=$2`, [id, P.j12]));         // baja, no eliminación
  await assert.rejects(como(db, U.s12, d => d.query(`delete from convocado where convocatoria_id=$1`, [id])), /no se elimina a nadie/);
  await fn(db, U.s12, 'cerrar_convocatoria', id);
  await assert.rejects(fn(db, U.s12, 'cerrar_convocatoria', id), /solo se cierra/);
  await assert.rejects(como(db, U.s12, d => d.query(`update convocado set estado='convocado' where convocatoria_id=$1`, [id])), /cerrada no se modifica/);
  await assert.rejects(como(db, U.s12, d => d.query(`update convocatoria set titulo='Nuevo título' where id=$1`, [id])), /cerrada no se modifica/);
  await assert.rejects(anade(db, U.s12, id, P.j12), /cerrada no se modifica|duplicate/);
});

test('historial de cambios: altas, cambios de estado y bajas quedan registrados y no se editan; lo ve quien ve la selección', async () => {
  const db = await nuevaBD();
  const id = await crea(db, U.s12);
  await anade(db, U.s12, id, P.j12);
  await como(db, U.s12, d => d.query(`update convocado set estado='confirmado' where convocatoria_id=$1`, [id]));
  await como(db, U.s12, d => d.query(`update convocado set estado='confirmado' where convocatoria_id=$1`, [id]));      // sin cambio real: no se registra
  await como(db, U.s12, d => d.query(`delete from convocado where convocatoria_id=$1`, [id]));                          // en borrador sí se puede quitar
  const h = (await como(db, U.s12, d => d.query(`select accion, estado_anterior, estado_nuevo from convocatoria_cambio order by en, accion`))).rows;
  assert.deepEqual(h.map(x => x.accion).sort(), ['alta', 'cambio', 'quitado']);
  for (const u of [U.s12, U.admin]) {
    await assert.rejects(como(db, u, d => d.query(`update convocatoria_cambio set accion='alta'`)), /permission denied/);
    await assert.rejects(como(db, u, d => d.query(`delete from convocatoria_cambio`)), /permission denied/);
  }
  assert.equal((await como(db, U.s14, d => d.query(`select 1 from convocatoria_cambio`))).rows.length, 0);
});

test('derivar: de preselección a ampliada copia a quienes siguen disponibles (sin bajas) y nace en borrador; no desde un borrador', async () => {
  const db = await nuevaBD();
  await db.exec(`insert into jugador (id,nombre,apellidos,nacimiento) values ('10000000-0000-0000-0000-0000000000bb','Otro','Demo','2014-01-01'),('10000000-0000-0000-0000-0000000000cc','Tercero','Demo','2014-01-01');
                 insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado,desde) values ('10000000-0000-0000-0000-0000000000bb','u17','2026-27','seguimiento','2026-09-01'),('10000000-0000-0000-0000-0000000000cc','u17','2026-27','seguimiento','2026-09-01')`);
  const id = await crea(db, U.s12);
  await assert.rejects(fn(db, U.s12, 'derivar_convocatoria', id, 'ampliada'), /publicada o cerrada/);
  await anade(db, U.s12, id, P.j12); await anade(db, U.s12, id, '10000000-0000-0000-0000-0000000000bb', 'suplente'); await anade(db, U.s12, id, '10000000-0000-0000-0000-0000000000cc');
  await fn(db, U.s12, 'publicar_convocatoria', id);
  await como(db, U.s12, d => d.query(`update convocado set estado='baja' where jugador_id='10000000-0000-0000-0000-0000000000cc'`));
  await assert.rejects(fn(db, U.s12, 'derivar_convocatoria', id, 'preseleccion'), /no válido/);
  await assert.rejects(fn(db, U.s14, 'derivar_convocatoria', id, 'ampliada'), /sin permiso/);
  const nuevo = await fn(db, U.s12, 'derivar_convocatoria', id, 'ampliada');
  const c = (await como(db, U.s12, d => d.query(`select tipo, estado, deriva_de from convocatoria where id=$1`, [nuevo]))).rows[0];
  assert.deepEqual([c.tipo, c.estado, c.deriva_de], ['ampliada', 'borrador', id]);
  const l = (await como(db, U.s12, d => d.query(`select jugador_id, estado from convocado where convocatoria_id=$1 order by estado`, [nuevo]))).rows;
  assert.deepEqual(l.map(x => x.estado), ['convocado', 'suplente']);                          // la baja no pasa
});

test('visibilidad: cada selección ve sus convocatorias; coordinación y administración, todas; historial del jugador entre categorías', async () => {
  const db = await nuevaBD();
  await db.exec(`insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado,desde) values ('${P.j12}','u18','2026-27','seguimiento','2026-09-01')`);   // j12 también en u18
  const id = await crea(db, U.s12, { titulo: 'Concentración U-17' });
  await anade(db, U.s12, id, P.j12);
  await fn(db, U.s12, 'publicar_convocatoria', id);
  assert.equal((await como(db, U.s14, d => d.query(`select 1 from convocatoria`))).rows.length, 0);                // el seleccionador de u18 no ve la convocatoria de u17
  assert.equal((await como(db, U.coord, d => d.query(`select 1 from convocatoria`))).rows.length, 1);
  assert.equal((await como(db, U.admin, d => d.query(`select 1 from convocatoria`))).rows.length, 1);
  assert.equal((await como(db, U.baja12, d => d.query(`select 1 from convocatoria`))).rows.length, 0);
  const h = (await como(db, U.s14, d => d.query(`select seleccion_id, titulo, estado_jugador from historial_convocatorias($1)`, [P.j12]))).rows;   // sí ve el historial del jugador
  assert.deepEqual(h.map(x => [x.seleccion_id, x.titulo, x.estado_jugador]), [['u17', 'Concentración U-17', 'convocado']]);
  assert.equal((await como(db, U.s14, d => d.query(`select 1 from historial_convocatorias($1)`, [P.j14]))).rows.length, 0);   // jugador que no ve: nada
  const borrador = await crea(db, U.s12, { titulo: 'Borrador sin publicar' }); await anade(db, U.s12, borrador, P.j12);
  assert.equal((await como(db, U.s14, d => d.query(`select 1 from historial_convocatorias($1)`, [P.j12]))).rows.length, 1);   // los borradores no aparecen
  await assert.rejects(como(db, null, d => d.query(`select 1 from historial_convocatorias($1)`, [P.j12])), /permission denied/);
});

test('justificaciones: la nota de un convocado no admite salud; cada alta y publicación quedan en la auditoría', async () => {
  const db = await nuevaBD();
  const id = await crea(db, U.s12); await anade(db, U.s12, id, P.j12);
  await como(db, U.s12, d => d.query(`insert into convocado_nota (convocatoria_id, jugador_id, nota) values ($1,$2,'Primera convocatoria con la selección')`, [id, P.j12]));
  await assert.rejects(como(db, U.s12, d => d.query(`insert into convocado_nota (convocatoria_id, jugador_id, nota) values ($1,$2,'Baja por una lesión de rodilla')`, [id, P.j12])), /datos de salud|duplicate/);
  await fn(db, U.s12, 'publicar_convocatoria', id);
  assert.equal(await n(db, `select 1 from auditoria where tabla='convocatoria'`), 2);       // alta + publicación
});
