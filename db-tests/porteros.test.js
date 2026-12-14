// Porteros (sql/17 y 18): estadísticas específicas solo para porteros, lectura con registro y semilla de dimensiones sin validar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { nuevaBD, como, U, P, SQL_DIR } from './harness.js';

const n = async (db, sql) => (await db.query(`select count(*)::int n from (${sql}) x`)).rows[0].n;
const PORT = '10000000-0000-0000-0000-0000000000a9';
const PART = '60000000-0000-0000-0000-0000000000b1';

async function conPortero(db) {
  await db.exec(`
    insert into jugador (id,nombre,apellidos,nacimiento,porta) values ('${PORT}','Portero','Demo','2013-02-01',true);
    insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado,desde) values ('${PORT}','u17','2026-27','convocable','2026-09-01');
    insert into partido (id,seleccion_id,temporada_id,fecha,estado,goles_favor,goles_contra) values ('${PART}','u17','2026-27','2026-11-07','jugado',3,1);`);
}

test('porteros: solo un jugador marcado como portero admite estadísticas de portero, y son coherentes', async () => {
  const db = await nuevaBD();
  await conPortero(db);
  await db.exec(`insert into partido_jugador (partido_id,jugador_id,titular,minutos) values ('${PART}','${P.j12}',true,20)`);
  await assert.rejects(db.query(`update partido_jugador set paradas=3 where jugador_id='${P.j12}'`), /solo se registran para jugadores marcados como porteros/);
  await como(db, U.s12, d => d.query(`insert into partido_jugador (partido_id,jugador_id,titular,minutos,tiros_a_puerta_recibidos,paradas,goles_encajados,minutos_portero_jugador) values ('${PART}','${PORT}',true,40,6,5,1,4)`));
  await assert.rejects(db.query(`update partido_jugador set paradas=9 where jugador_id='${PORT}'`), /pj_portero_coherente|check/i);
  assert.equal(await n(db, `select 1 from partido_jugador where jugador_id='${PORT}' and paradas=5`), 1);
});

test('porteros: lectura solo por función, con registro, y solo la selección del portero la ve', async () => {
  const db = await nuevaBD();
  await conPortero(db);
  await db.exec(`insert into partido_jugador (partido_id,jugador_id,titular,minutos,tiros_a_puerta_recibidos,paradas,goles_encajados) values ('${PART}','${PORT}',true,40,6,5,1)`);
  await assert.rejects(como(db, U.s12, d => d.query(`select paradas from partido_jugador`)), /permission denied/);   // sin lectura directa
  const antes = await n(db, `select 1 from acceso where jugador_id='${PORT}' and ambito='estadisticas'`);
  const r = (await como(db, U.s12, d => d.query(`select * from leer_estadisticas_portero('${PORT}')`))).rows;
  assert.equal(r.length, 1); assert.equal(r[0].paradas, 5); assert.equal(r[0].goles_encajados, 1);
  assert.equal(await n(db, `select 1 from acceso where jugador_id='${PORT}' and ambito='estadisticas'`), antes + 1);   // queda registrado
  assert.equal((await como(db, U.s14, d => d.query(`select * from leer_estadisticas_portero('${PORT}')`))).rows.length, 0);   // otra selección: nada
  assert.equal((await como(db, U.s12, d => d.query(`select * from leer_estadisticas_portero('${P.j12}')`))).rows.length, 0);   // jugador de campo: nada
  await assert.rejects(como(db, null, d => d.query(`select * from leer_estadisticas_portero('${PORT}')`)), /permission denied/);   // anónimo
});

test('semilla de porteros: carga como pendiente de validación y no aparece como decidida', async () => {
  const db = await nuevaBD();
  await db.exec(readFileSync(join(SQL_DIR, '18_semilla_porteros.sql'), 'utf8'));
  assert.equal(await n(db, `select 1 from contenido_metodologico where codigo like 'POR%'`), 11);
  assert.equal(await n(db, `select 1 from contenido_metodologico where codigo like 'POR%' and estado <> 'pendiente_validacion'`), 0);
  assert.equal(await n(db, `select 1 from contenido_metodologico where codigo like 'POR.%' and padre_id is null`), 0);
});
