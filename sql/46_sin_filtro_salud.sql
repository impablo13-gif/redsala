-- RedSala · fin del filtro de salud en los campos de texto (decisión del usuario, 12-12-2026). Probado en local (PGlite).
-- El detector se conserva como `texto_salud` SOLO para impedir que un documento con salud se marque como apto para IA.
-- Las lesiones siguen en su módulo, con autorización firmada obligatoria (sql/43).

do $$
declare d text; nuevo text;
begin
  d := pg_get_functiondef('texto_sensible'::regproc);
  nuevo := replace(d, 'texto_sensible', 'texto_salud');
  if nuevo = d then raise exception 'migración 46: no se pudo copiar el detector'; end if;
  execute nuevo;
  d := pg_get_functiondef('marcar_apto_ia'::regproc);
  nuevo := replace(d, 'texto_sensible(', 'texto_salud(');
  if nuevo = d then raise exception 'migración 46: marcar_apto_ia sin punto de sustitución'; end if;
  execute nuevo;
end $$;

-- Todos los disparadores y restricciones llaman a esta función: aquí se apaga de una vez.
create or replace function texto_sensible(t text) returns boolean language sql immutable as $$ select false $$;
