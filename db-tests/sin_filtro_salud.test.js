// Sin filtro de salud en los campos (sql/46), pero un documento con salud sigue sin poder salir hacia la IA.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U } from './harness.js';

test('el texto con salud se guarda; el detector sigue vivo solo para la IA', async () => {
  const db = await nuevaBD();
  await como(db, U.s12, (d) => d.query(`insert into microciclo (seleccion_id,nombre,desde,hasta,objetivo) values ('u17','Semana','2026-10-05','2026-10-06','Recuperar la lesión del delantero')`));
  const r = (await db.query(`select texto_sensible('tiene una lesión') as campos, texto_salud('tiene una lesión') as ia, pg_get_functiondef('marcar_apto_ia'::regproc) like '%texto_salud(%' as protege`)).rows[0];
  assert.deepEqual([r.campos, r.ia, r.protege], [false, true, true]);
});
