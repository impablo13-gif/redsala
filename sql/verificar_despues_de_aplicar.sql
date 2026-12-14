-- RedSala · comprobaciones tras aplicar las migraciones en Supabase. Solo lectura. El resultado NO contiene secretos: se puede compartir.
-- Cada bloque indica lo ESPERADO. Cualquier fila en un bloque que debe estar vacío es un problema.

-- 1. Tablas de public sin RLS (ESPERADO: ninguna)
select 'sin_rls' as comprobacion, tablename as detalle from pg_tables where schemaname = 'public' and not rowsecurity;

-- 2. Privilegios de tabla del rol anónimo en public (ESPERADO: ninguno)
select 'anon_con_privilegios_de_tabla' as comprobacion, table_name || ' (' || privilege_type || ')' as detalle
  from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public';

-- 3. Funciones de public ejecutables por el rol anónimo (ESPERADO: ninguna)
select 'anon_puede_ejecutar' as comprobacion, p.proname as detalle
  from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute');

-- 4. Funciones internas ejecutables por usuarios autenticados (ESPERADO: ninguna)
select 'interna_expuesta_a_usuarios' as comprobacion, p.proname as detalle
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like '\_%' escape '\'
   and has_function_privilege('authenticated', p.oid, 'execute');

-- 5. Columnas de identidad del menor legibles por usuarios autenticados (ESPERADO: ninguna)
select 'identidad_legible_directamente' as comprobacion, c as detalle
  from unnest(array['nombre','apellidos','nacimiento','club_actual','localidad','creado_por']) c
 where has_column_privilege('authenticated', 'public.jugador', c, 'select');

-- 6. Columnas de privilegio de perfil legibles por usuarios autenticados (ESPERADO: ninguna)
select 'privilegios_de_perfil_legibles' as comprobacion, c as detalle
  from unnest(array['es_admin','ve_global','es_auditor']) c
 where has_column_privilege('authenticated', 'public.perfil', c, 'select');

-- 7. Evaluaciones legibles directamente (ESPERADO: ninguna; solo por leer_evaluaciones)
select 'evaluacion_legible_directamente' as comprobacion, 'select' as detalle
 where has_table_privilege('authenticated', 'public.evaluacion', 'select');

-- 8. La función auxiliar movida a un esquema no expuesto (ESPERADO: 1 fila en privado y ninguna en public)
select 'sin_pertenencia_ubicacion' as comprobacion, n.nspname as detalle
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.proname = 'sin_pertenencia';

-- 9. Entorno declarado (ESPERADO en proyecto de PRUEBAS: 'sintetico'; en producción: 'real' tras activar_datos_reales())
select 'entorno' as comprobacion, coalesce((select valor from configuracion where clave = 'entorno'), '(sin declarar: cerrado)') as detalle;

-- 10. Resumen: número de tablas en public y de funciones expuestas a usuarios autenticados (informativo)
select 'resumen' as comprobacion,
       (select count(*) from pg_tables where schemaname = 'public')::text || ' tablas; ' ||
       (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute'))::text || ' funciones ejecutables por usuarios' as detalle;
