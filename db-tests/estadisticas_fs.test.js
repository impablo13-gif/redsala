// Estadísticas propias del fútbol sala: tiros, tiros a puerta, pérdidas y recuperaciones (sql/30)
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';

const R1 = '70000000-0000-0000-0000-0000000000a1', PA = '60000000-0000-0000-0000-0000000000b1', PB = '60000000-0000-0000-0000-0000000000b2';
async function preparar() {
  const db = await nuevaBD();
  await db.exec(`insert into rival (id,nombre) values ('${R1}','Rival Demo');
    insert into partido (id,seleccion_id,temporada_id,rival_id,competicion,fecha,estado,goles_favor,goles_contra) values
      ('${PA}','u17','2026-27','${R1}','Liga demo','2026-11-07','jugado',3,1),('${PB}','u17','2026-27','${R1}','Liga demo','2026-11-14','jugado',1,1)`);
  return db;
}
const q = (db, u, sql, p = []) => como(db, u, d => d.query(sql, p));

test('se guardan y se leen solo por la función registrada; los nulos no se confunden con ceros', async () => {
  const db = await preparar();
  await q(db, U.s12, `insert into partido_jugador (partido_id,jugador_id,minutos,goles,tiros,tiros_a_puerta,perdidas,recuperaciones) values ($1,$2,30,2,6,4,5,3)`, [PA, P.j12]);
  await q(db, U.s12, `insert into partido_jugador (partido_id,jugador_id,minutos,goles) values ($1,$2,20,0)`, [PB, P.j12]);          // sin recuentos nuevos: no registrados
  const e = (await q(db, U.s12, `select * from leer_estadisticas_jugador($1) order by fecha`, [P.j12])).rows;
  assert.equal(e.length, 2);
  assert.deepEqual([e[0].tiros, e[0].tiros_a_puerta, e[0].perdidas, e[0].recuperaciones], [6, 4, 5, 3]);
  assert.deepEqual([e[1].tiros, e[1].tiros_a_puerta, e[1].perdidas, e[1].recuperaciones], [null, null, null, null]);   // NULL = no registrado
  await q(db, U.s12, `update partido_jugador set perdidas=0 where partido_id=$1 and jugador_id=$2`, [PB, P.j12]);
  assert.equal((await q(db, U.s12, `select perdidas from leer_estadisticas_jugador($1) where partido_id=$2`, [P.j12, PB])).rows[0].perdidas, 0);   // 0 = registrado y ninguna
  await assert.rejects(q(db, U.s12, 'select tiros from partido_jugador'), /permission denied/);       // sin lectura directa
  assert.equal((await db.query(`select count(*)::int n from acceso where usuario_id='${U.s12}' and ambito='estadisticas'`)).rows[0].n >= 1, true);   // la lectura queda registrada
});

test('coherencia: sin negativos y los tiros a puerta no superan los tiros', async () => {
  const db = await preparar();
  await assert.rejects(q(db, U.s12, `insert into partido_jugador (partido_id,jugador_id,tiros) values ($1,$2,-1)`, [PA, P.j12]), /check/i);
  await assert.rejects(q(db, U.s12, `insert into partido_jugador (partido_id,jugador_id,perdidas) values ($1,$2,-2)`, [PA, P.j12]), /check/i);
  await assert.rejects(q(db, U.s12, `insert into partido_jugador (partido_id,jugador_id,tiros,tiros_a_puerta) values ($1,$2,3,5)`, [PA, P.j12]), /pj_tiros_coherentes|check/i);
  await q(db, U.s12, `insert into partido_jugador (partido_id,jugador_id,tiros_a_puerta) values ($1,$2,5)`, [PA, P.j12]);               // solo a puerta, sin total: permitido
});

test('permisos: los recuentos siguen la regla de las estadísticas (permiso de partidos, solo jugadores visibles, otra selección no)', async () => {
  const db = await preparar();
  await assert.rejects(q(db, U.ana12, `insert into partido_jugador (partido_id,jugador_id,tiros) values ($1,$2,1)`, [PA, P.j12]), /row-level security/);   // analista sin permiso
  await assert.rejects(q(db, U.s14, `insert into partido_jugador (partido_id,jugador_id,tiros) values ($1,$2,1)`, [PA, P.j12]), /row-level security/);    // otra selección
  await q(db, U.s12, `insert into partido_jugador (partido_id,jugador_id,tiros,recuperaciones) values ($1,$2,2,1)`, [PA, P.j12]);
  assert.equal((await q(db, U.s14, `select * from leer_estadisticas_jugador($1)`, [P.j12])).rows.length, 0);                                           // no ve al jugador ajeno
  assert.equal((await q(db, U.s12, `select * from leer_estadisticas_jugador($1)`, [P.j12])).rows.length, 1);
});
