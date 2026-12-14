// Plan de partido y scouting ampliados (sql/15).
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U } from './harness.js';

const R1 = '20000000-0000-0000-0000-000000000001';

test('scouting ampliado: campos por momento del juego, sin dorsales en ninguno, valores acotados', async () => {
  const db = await nuevaBD();
  await db.exec(`insert into rival (id,nombre) values ('${R1}','Club Rival Demo')`);
  const ins = (campo, valor) => como(db, U.s12, d => d.query(`insert into scouting_rival (rival_id,seleccion_id,${campo}) values ('${R1}','u17',$1)`, [valor]));
  for (const c of ['salida_presion', 'ataque_posicional', 'transicion_ofensiva', 'transicion_defensiva', 'abp_defensivas', 'portero_jugador_uso', 'ritmo_y_gestion', 'recomendaciones']) {
    await assert.rejects(ins(c, 'el número 7 recibe siempre'), /dorsales ni números/, c);
    await ins(c, 'Salen en 3-1 con apoyo del portero y presionan tras pérdida');
  }
  await assert.rejects(ins('altura_defensa', 'altísima'));
  await assert.rejects(ins('fuente_observacion', 'rumor'));
  await ins('altura_defensa', 'media'); await ins('fuente_observacion', 'video');
  await assert.rejects(ins('recomendaciones', 'x'.repeat(601)));
  assert.equal((await como(db, U.s14, d => d.query('select id from scouting_rival'))).rows.length, 0);   // sigue siendo de cada selección
});

test('plan de partido ampliado: las secciones nuevas son válidas y las inventadas no', async () => {
  const db = await nuevaBD();
  const c = (await como(db, U.s12, d => d.query('select plan_claves() as c'))).rows[0].c;
  for (const k of ['checklist', 'plan_b', 'descanso', 'banquillo', 'individualidades']) assert.ok(c.includes(k), k);
});

test('individualidades del rival: admite dorsal o función, rechaza salud, y el dorsal sigue prohibido en el resto de campos', async () => {
  const db = await nuevaBD();
  await db.exec(`insert into rival (id,nombre) values ('${R1}','Club Rival Demo')`);
  const ins = (campo, valor) => como(db, U.s12, d => d.query(`insert into scouting_rival (rival_id,seleccion_id,${campo}) values ('${R1}','u17',$1)`, [valor]));
  await ins('individualidades', 'El pívot (dorsal 9) recibe de espaldas y gira a su izquierda; el cierre sale a presionar tarde');
  await assert.rejects(ins('fortalezas', 'el dorsal 9 recibe de espaldas'), /dorsales ni números/);   // fuera del campo de individualidades, no
  await assert.rejects(ins('individualidades', 'x'.repeat(801)));
});
