-- RedSala · límite de edad por competición (v0.23). Probado en local (PGlite); NO en Supabase real.
-- U-N significa «Under N»: jugadores MENORES de N años. Cada competición fija un año de nacimiento mínimo («nacidos en ese año o después»).
-- Ese año lo indica el usuario al leer las bases de cada campeonato; mientras no exista, se usa el SUPUESTO «año en que termina la temporada − N» (la competición se juega en ese año: 2026-27 → 2027; decisión del usuario, 04-11-2026).
-- Se guarda con su origen (supuesto | confirmado) y, si está confirmado, con la fuente. Historial append-only: un cambio es una fila nueva.
-- Referencia de contraste (no es dato de esta base): el reglamento UEFA U-19 Futsal 2026/27 (art. 27.03) fija «nacidos el 1-1-2008 o después» = año de la fase final (2027) − 19, que coincide con el supuesto.

create table limite_edad (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text not null references seleccion,
  temporada_id text not null references temporada,
  competicion text not null check (length(competicion) between 3 and 120),
  anio_nacimiento_min int not null check (anio_nacimiento_min between 1990 and 2040),
  origen text not null check (origen in ('supuesto','confirmado')),
  fuente text check (length(fuente) <= 300),
  registrado_por uuid not null default auth.uid() references perfil,
  en timestamptz not null default now(),
  check (origen = 'supuesto' or length(coalesce(fuente, '')) >= 3)    -- un límite confirmado exige citar la fuente (bases, circular, artículo)
);
create index limite_edad_clave on limite_edad (seleccion_id, temporada_id, competicion, en desc);

create view limite_edad_actual with (security_invoker = true) as
  select distinct on (seleccion_id, temporada_id, competicion) id, seleccion_id, temporada_id, competicion, anio_nacimiento_min, origen, fuente, registrado_por, en
  from limite_edad order by seleccion_id, temporada_id, competicion, en desc, id desc;

alter table limite_edad enable row level security;
create policy lim_ver on limite_edad for select using (activo() and (es_admin() or ve_global() or en_seleccion(seleccion_id)));
create policy lim_alta on limite_edad for insert with check (activo() and registrado_por = auth.uid() and (es_admin() or ve_global()));   -- lo fijan administración y coordinación
create trigger aud_limite_edad after insert on limite_edad for each row execute function auditar();

revoke all on limite_edad, limite_edad_actual from authenticated, anon;
grant select on limite_edad, limite_edad_actual to authenticated;
grant insert (seleccion_id, temporada_id, competicion, anio_nacimiento_min, origen, fuente) on limite_edad to authenticated;

-- Límite de referencia de una selección en una temporada: el último registrado; si no hay ninguno, el supuesto «año en que termina la temporada − N» (2026-27 → 2027 − N).
create function anio_limite_edad(p_seleccion text, p_temporada text)
returns table (anio int, origen text, competicion text, fuente text) language plpgsql stable as $$
declare n int := nullif(substring(p_seleccion from '^u(\d+)'), '')::int; a int := nullif(substring(p_temporada from '^(\d{4})'), '')::int + 1;   -- año en que termina la temporada
begin
  return query select l.anio_nacimiento_min, l.origen, l.competicion, l.fuente from limite_edad_actual l
    where l.seleccion_id = p_seleccion and l.temporada_id = p_temporada order by l.en desc limit 1;
  if found then return; end if;
  if n is null or a is null then return; end if;
  return query select a - n, 'supuesto_por_defecto'::text, null::text, null::text;
end $$;
