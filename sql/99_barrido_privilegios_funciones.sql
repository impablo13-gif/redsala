-- RedSala · barrido de privilegios de funciones (v0.99). EJECUTAR SIEMPRE EL ÚLTIMO (por eso se llama 99).
-- Motivo: en PostgreSQL toda función nueva nace ejecutable por PUBLIC y `alter default privileges ... in schema public` NO lo evita
-- (el comentario de la migración 04 sobre esto era incorrecto). Este barrido deja el estado correcto con independencia de lo que se haya creado antes.
-- Regla: el rol anónimo no ejecuta nada en public; los usuarios autenticados ejecutan lo necesario menos las funciones internas (prefijo `_`).
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as firma from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like '\_%' escape '\' loop
    execute format('revoke execute on function %s from authenticated', f.firma);
  end loop;
end $$;
