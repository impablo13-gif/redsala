// Arnés de pruebas: emula lo mínimo de Supabase (esquema auth, roles, auth.uid()) sobre PGlite (Postgres real en WASM).
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
export const SQL_DIR = join(here, '..', 'sql');

const SHIM = `
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as
  $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create role anon nologin; create role authenticated nologin;
grant usage on schema public, auth to anon, authenticated;
-- Igual que Supabase: las tablas nuevas conceden todo a 'anon' y 'authenticated' por defecto; el esquema recorta con REVOKE.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
`;

export const U = {
  admin:  '00000000-0000-0000-0000-0000000000a1',
  coord:  '00000000-0000-0000-0000-0000000000c1',
  s12:    '00000000-0000-0000-0000-000000000121',
  s14:    '00000000-0000-0000-0000-000000000141',
  fis12:  '00000000-0000-0000-0000-0000000001f2',
  ana12:  '00000000-0000-0000-0000-0000000001a2',
  baja12: '00000000-0000-0000-0000-0000000001b2',
};
export const P = { j12: '10000000-0000-0000-0000-000000000012', j14: '10000000-0000-0000-0000-000000000014', jmov: '10000000-0000-0000-0000-0000000000f0' };

export async function nuevaBD({ semilla = true } = {}) {
  const db = new PGlite();
  await db.exec(SHIM);
  for (const f of readdirSync(SQL_DIR).filter(f => /^(0[1245-9]|(1[1345679]|(2[0-9]|3[0-9]|4[0-8]))|99)_.*\.sql$/.test(f)).sort()) await db.exec(readFileSync(join(SQL_DIR, f), 'utf8'));
  if (semilla) { await sembrar(db); await db.exec(readFileSync(join(SQL_DIR, 'semilla_fuentes_federativas.sql'), 'utf8')); }
  return db;
}

// Datos 100 % sintéticos. Se insertan como superusuario (sin RLS).
async function sembrar(db) {
  const ids = Object.values(U).map(u => `('${u}')`).join(',');
  await db.exec(`
    insert into auth.users values ${ids};
    insert into configuracion values ('entorno','sintetico');   -- entorno de desarrollo declarado: sin esto la plataforma arranca cerrada
    insert into temporada values ('2026-27','2026-27',true);
    insert into seleccion values ('u15','U-15',1),('u17','U-17',2),('u18','U-18',3),('u19','U-19',4),('u21','U-21',5);
    insert into perfil (id,nombre,es_admin,ve_global,activo) values
      ('${U.admin}','Admin Demo',true,false,true),('${U.coord}','Coordinación Demo',false,true,true),
      ('${U.s12}','Seleccionador12 Demo',false,false,true),('${U.s14}','Seleccionador14 Demo',false,false,true),
      ('${U.fis12}','Físico12 Demo',false,false,true),('${U.ana12}','Analista12 Demo',false,false,true),
      ('${U.baja12}','Baja12 Demo',false,false,false);
    insert into miembro values
      ('${U.s12}','u17','seleccionador','{}'),('${U.s14}','u18','seleccionador','{}'),
      ('${U.fis12}','u17','preparador_fisico','{}'),
      ('${U.ana12}','u17','analista','{}'),('${U.baja12}','u17','seleccionador','{}');
    insert into jugador (id,nombre,apellidos,nacimiento) values
      ('${P.j12}','Jugador','Demo 12','2014-03-01'),('${P.j14}','Jugador','Demo 14','2013-05-01'),('${P.jmov}','Jugador','Demo Mov','2014-09-01');
    insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado,desde,hasta) values
      ('${P.j12}','u17','2026-27','convocable','2026-09-01',null),
      ('${P.j14}','u18','2026-27','convocable','2026-09-01',null),
      ('${P.jmov}','u17','2026-27','baja','2025-09-01','2026-06-30'),
      ('${P.jmov}','u18','2026-27','seguimiento','2026-09-01',null);
    insert into evaluacion (id,jugador_id,seleccion_id,temporada_id,evaluador_id,contexto,dimension,nivel,visibilidad,compartida_con) values
      ('20000000-0000-0000-0000-000000000001','${P.jmov}','u17','2026-27','${U.s12}','partido','orientacion',2,'seleccion','{}'),
      ('20000000-0000-0000-0000-000000000002','${P.jmov}','u17','2026-27','${U.s12}','tarea','pase',3,'selecciones','{u18}'),
      ('20000000-0000-0000-0000-000000000003','${P.jmov}','u17','2026-27','${U.s12}','tarea','lectura',1,'privado','{}');
  `);
}

// Ejecuta una consulta como un usuario autenticado concreto (o anónimo si uid = null).
// opts.aal: nivel de aseguramiento de la sesión ('aal1' por defecto, 'aal2' = segundo factor verificado), como la reclamación `aal` del JWT de Supabase
export async function como(db, uid, fn, { aal = 'aal1' } = {}) {
  await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ aal })}', false);`);
  await db.exec(uid ? `set role authenticated; select set_config('request.jwt.claim.sub','${uid}',false);` : `set role anon; select set_config('request.jwt.claim.sub','',false);`);
  try { return await fn(db); }
  finally { await db.exec(`reset role; select set_config('request.jwt.claim.sub','',false); select set_config('request.jwt.claims','',false);`); }
}
