// Base nacional (sql/21): territorio, scouting, observaciones y filtros guardados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';

const n = async (db, sql) => (await db.query(`select count(*)::int n from (${sql}) x`)).rows[0].n;
const scout = (db, uid, jug, campos = {}) => {
  const c = { prioridad: 'alta', interes: 4, ...campos };
  const k = Object.keys(c);
  return como(db, uid, d => d.query(`insert into scouting_jugador (jugador_id, ${k.join(',')}) values ($1, ${k.map((_, i) => '$' + (i + 2)).join(',')})`, [jug, ...Object.values(c)]));
};
const obs = (db, uid, jug, contexto = 'Torneo de prueba', nota = 'Buen perfil derecho') =>
  como(db, uid, d => d.query(`insert into observacion_jugador (jugador_id, fecha, contexto, nota) values ($1, '2026-11-01', $2, $3)`, [jug, contexto, nota]));

test('territorio: los campos nuevos se guardan y solo salen por listar_jugadores (con registro)', async () => {
  const db = await nuevaBD();
  await como(db, U.s12, d => d.query(`update jugador set comunidad_autonoma='Galicia', provincia='A Coruña', municipio='Noia', federacion_territorial='Federación demo', nacionalidad='Española', posiciones_alternativas='{ala,cierre}' where id=$1`, [P.j12]));
  await assert.rejects(como(db, U.s12, d => d.query(`select comunidad_autonoma from jugador`)), /permission denied/);          // sin lectura directa de la identidad
  const r = (await como(db, U.s12, d => d.query(`select id, comunidad_autonoma, provincia, posiciones_alternativas from listar_jugadores()`))).rows;
  const j = r.find(x => x.id === P.j12);
  assert.deepEqual([j.comunidad_autonoma, j.provincia, j.posiciones_alternativas], ['Galicia', 'A Coruña', ['ala', 'cierre']]);
  await assert.rejects(como(db, U.s12, d => d.query(`update jugador set provincia = $1 where id=$2`, ['x'.repeat(61), P.j12])), /check/i);
});

test('scouting: lo escribe quien tiene jugadores:editar en una selección del jugador (o administración); valores acotados', async () => {
  const db = await nuevaBD();
  await scout(db, U.s12, P.j12, { territorio_seguimiento: 'Galicia', proxima_observacion: '2026-12-01', fortalezas: 'Pase corto' });
  await assert.rejects(scout(db, U.s14, P.j12), /row-level security/);                  // otra selección
  await assert.rejects(scout(db, U.ana12, P.j12), /row-level security/);                // analista sin permiso de edición
  await assert.rejects(scout(db, U.baja12, P.j12), /row-level security/);
  await assert.rejects(scout(db, null, P.j12), /permission denied/);
  await assert.rejects(scout(db, U.admin, P.jmov, { prioridad: 'urgente' }), /check/i);   // valor fuera de catálogo
  await assert.rejects(scout(db, U.admin, P.jmov, { interes: 9 }), /check/i);
  await scout(db, U.admin, P.jmov);                                                       // administración sí
  const s = (await como(db, U.s12, d => d.query(`select prioridad, interes, actualizado_por from scouting_jugador where jugador_id=$1`, [P.j12]))).rows[0];
  assert.deepEqual([s.prioridad, s.interes, s.actualizado_por], ['alta', 4, U.s12]);
});

test('scouting: se actualiza sin cambiar de jugador, deja auditoría y rechaza datos de salud', async () => {
  const db = await nuevaBD();
  await scout(db, U.s12, P.j12);
  await como(db, U.s12, d => d.query(`update scouting_jugador set prioridad='media', recomendaciones='Seguir en el próximo torneo' where jugador_id=$1`, [P.j12]));
  await assert.rejects(como(db, U.s12, d => d.query(`update scouting_jugador set jugador_id=$1`, [P.j14])), /permission denied/);
  assert.equal(await n(db, `select 1 from auditoria where tabla='scouting_jugador'`), 2);   // alta + cambio
});

test('scouting: lo ven quienes ven al jugador; otra selección no; coordinación sí', async () => {
  const db = await nuevaBD();
  await scout(db, U.s12, P.j12);
  assert.equal((await como(db, U.s12, d => d.query(`select 1 from scouting_jugador`))).rows.length, 1);
  assert.equal((await como(db, U.s14, d => d.query(`select 1 from scouting_jugador`))).rows.length, 0);
  assert.equal((await como(db, U.coord, d => d.query(`select 1 from scouting_jugador`))).rows.length, 1);
  assert.equal((await como(db, U.baja12, d => d.query(`select 1 from scouting_jugador`))).rows.length, 0);
});

test('observaciones: historial que no se edita ni se borra; con autor, sin salud y con permisos como el scouting', async () => {
  const db = await nuevaBD();
  await obs(db, U.s12, P.j12);
  await obs(db, U.s12, P.j12, 'Partido de liga', 'Mejora la orientación al recibir');
  await assert.rejects(obs(db, U.s14, P.j12), /row-level security/);
  await assert.rejects(obs(db, U.s12, P.j12, 'ab'), /check/i);                                        // contexto demasiado corto
  for (const u of [U.s12, U.admin]) {
    await assert.rejects(como(db, u, d => d.query(`update observacion_jugador set nota='x'`)), /permission denied/);
    await assert.rejects(como(db, u, d => d.query(`delete from observacion_jugador`)), /permission denied/);
  }
  await assert.rejects(como(db, U.s12, d => d.query(`insert into observacion_jugador (jugador_id,fecha,contexto,observador_id) values ($1,'2026-11-02','Partido',$2)`, [P.j12, U.s14])), /permission denied/);   // no se firma como otro
  assert.equal((await como(db, U.s12, d => d.query(`select 1 from observacion_jugador where jugador_id=$1`, [P.j12]))).rows.length, 2);
  assert.equal((await como(db, U.s14, d => d.query(`select 1 from observacion_jugador`))).rows.length, 0);
  assert.equal(await n(db, `select 1 from auditoria where tabla='observacion_jugador'`), 2);
});

test('filtros guardados: privados de cada usuario (ni administración los ve); acotados y sin salud', async () => {
  const db = await nuevaBD();
  const guarda = (uid, nombre, def) => como(db, uid, d => d.query(`insert into filtro_guardado (nombre, definicion) values ($1, $2::jsonb)`, [nombre, JSON.stringify(def)]));
  await guarda(U.s12, 'Cierres derechos U-17', { posicion: 'Cierre', pierna: 'derecha', categoria: 'u17' });
  await assert.rejects(guarda(U.s12, 'Cierres derechos U-17', {}), /duplicate|unique/);          // nombre único por usuario
  await assert.rejects(guarda(U.s12, 'x', {}), /check/i);
  await assert.rejects(guarda(U.s12, 'Enorme', { texto: 'a'.repeat(4100) }), /check/i);
  await assert.rejects(como(db, U.s12, d => d.query(`insert into filtro_guardado (nombre, definicion) values ('a b','[]'::jsonb)`)), /check/i);   // debe ser un objeto
  assert.equal((await como(db, U.s12, d => d.query(`select 1 from filtro_guardado`))).rows.length, 1);
  for (const u of [U.s14, U.admin, U.coord]) assert.equal((await como(db, u, d => d.query(`select 1 from filtro_guardado`))).rows.length, 0);
  await como(db, U.s12, d => d.query(`update filtro_guardado set nombre='Cierres derechos'`));
  await como(db, U.s14, d => d.query(`delete from filtro_guardado`));                              // no borra el de otro
  assert.equal(await n(db, `select 1 from filtro_guardado`), 1);
  await como(db, U.s12, d => d.query(`delete from filtro_guardado`));
  assert.equal(await n(db, `select 1 from filtro_guardado`), 0);
  await assert.rejects(como(db, null, d => d.query(`select 1 from filtro_guardado`)), /permission denied/);
});
