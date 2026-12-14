// Guardia: tras todas las migraciones, ninguna función de public es ejecutable por el rol anónimo y las internas (prefijo `_`) no lo son por los usuarios.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD } from './harness.js';

test('funciones de public: anon no ejecuta ninguna; las internas no son ejecutables por usuarios autenticados', async () => {
  const db = await nuevaBD({ semilla: false });
  const anon = (await db.query(`select p.proname from pg_proc p where p.pronamespace='public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')`)).rows.map(r => r.proname);
  assert.deepEqual(anon, [], `anon puede ejecutar: ${anon}`);
  const internas = (await db.query(`select p.proname from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like '\\_%' escape '\\' and has_function_privilege('authenticated', p.oid, 'execute')`)).rows.map(r => r.proname);
  assert.deepEqual(internas, [], `usuarios pueden ejecutar internas: ${internas}`);
  const hay = (await db.query(`select count(*)::int n from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like '\\_%' escape '\\'`)).rows[0].n;
  assert.ok(hay >= 4, 'se esperaban funciones internas (_log_acceso, _aplicar_supresiones, ...)');
  const normales = (await db.query(`select count(*)::int n from pg_proc p where p.pronamespace='public'::regnamespace and p.proname = 'ver_jugador' and has_function_privilege('authenticated', p.oid, 'execute')`)).rows[0].n;
  assert.equal(normales, 1);                                                    // el barrido no rompe las funciones públicas de la aplicación
});
