-- RedSala · base de datos nacional de jugadores: territorio, scouting, observaciones y filtros guardados (v0.1). Probado en local (PGlite); NO en Supabase real.
-- Amplía el expediente único (`jugador`) sin duplicarlo: un jugador sigue siendo UNA fila aunque cambie de categoría, club o selección.
-- Todo el texto libre rechaza datos de salud (decisión vigente: la plataforma no almacena salud). Ninguna cifra es una puntuación automática de talento:
-- prioridad e interés son valoraciones de los profesionales, con autor y fecha.

-- ============ 1. Expediente: identificación y territorio ============
alter table jugador
  add column segundo_apellido text check (length(segundo_apellido) <= 80),
  add column nacionalidad text check (length(nacionalidad) <= 60),
  add column id_federativo text check (length(id_federativo) <= 40),
  add column federacion_territorial text check (length(federacion_territorial) <= 80),
  add column comunidad_autonoma text check (length(comunidad_autonoma) <= 60),
  add column provincia text check (length(provincia) <= 60),
  add column municipio text check (length(municipio) <= 80),
  add column nivel_competitivo text check (length(nivel_competitivo) <= 60),
  add column competicion_habitual text check (length(competicion_habitual) <= 100),
  add column posiciones_alternativas text[] check (cardinality(posiciones_alternativas) <= 6);
grant insert (segundo_apellido, nacionalidad, id_federativo, federacion_territorial, comunidad_autonoma, provincia, municipio, nivel_competitivo, competicion_habitual, posiciones_alternativas) on jugador to authenticated;
grant update (segundo_apellido, nacionalidad, id_federativo, federacion_territorial, comunidad_autonoma, provincia, municipio, nivel_competitivo, competicion_habitual, posiciones_alternativas) on jugador to authenticated;
create index jugador_territorio on jugador (comunidad_autonoma, provincia);

-- ============ 2. Scouting del jugador (una ficha viva por jugador) ============
create table scouting_jugador (
  jugador_id uuid primary key references jugador,
  detectado_en date,
  detectado_por text check (length(detectado_por) <= 120),
  responsable_id uuid references perfil,
  territorio_seguimiento text check (length(territorio_seguimiento) <= 80),
  prioridad text check (prioridad in ('baja','media','alta')),
  interes int check (interes between 1 and 5),
  proxima_observacion date,
  perfil_jugador text check (length(perfil_jugador) <= 200),
  potencial_observado text check (length(potencial_observado) <= 600),
  fortalezas text check (length(fortalezas) <= 600),
  aspectos_mejora text check (length(aspectos_mejora) <= 600),
  recomendaciones text check (length(recomendaciones) <= 600),
  actualizado_por uuid not null default auth.uid() references perfil,
  actualizado_en timestamptz not null default now()
);
create index scouting_prioridad on scouting_jugador (prioridad, proxima_observacion);

-- ============ 3. Observaciones (partidos o sesiones vistas): historial que no se reescribe ============
create table observacion_jugador (
  id uuid primary key default gen_random_uuid(),
  jugador_id uuid not null references jugador,
  fecha date not null,
  contexto text not null check (length(contexto) between 3 and 160),   -- partido, torneo o sesión observada
  club_observado text check (length(club_observado) <= 100),
  nota text check (length(nota) <= 800),
  observador_id uuid not null default auth.uid() references perfil,
  creada_en timestamptz not null default now()
);
create index observacion_jugador_idx on observacion_jugador (jugador_id, fecha desc);

-- ============ 4. Filtros guardados (privados de cada usuario) ============
create table filtro_guardado (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null default auth.uid() references perfil,
  nombre text not null check (length(nombre) between 2 and 80),
  definicion jsonb not null check (jsonb_typeof(definicion) = 'object' and length(definicion::text) <= 4000),
  creado_en timestamptz not null default now(),
  unique (usuario_id, nombre)
);

-- ============ Reglas ============
create function nacional_sin_salud() returns trigger language plpgsql as $$
declare t text;
begin
  t := to_jsonb(new)::text;
  if texto_sensible(t) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  return new;
end $$;
create trigger scouting_sin_salud before insert or update on scouting_jugador for each row execute function nacional_sin_salud();
create trigger observacion_sin_salud before insert on observacion_jugador for each row execute function nacional_sin_salud();
create trigger filtro_sin_salud before insert or update on filtro_guardado for each row execute function nacional_sin_salud();

-- Quién puede escribir sobre un jugador: administración, o permiso `jugadores:editar` en una selección donde tenga pertenencia vigente.
create function puede_scoutear_jugador(jid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select activo() and (es_admin() or exists (select 1 from pertenencia p where p.jugador_id = jid and p.hasta is null and en_seleccion(p.seleccion_id, 'jugadores:editar'))) $$;

create function scouting_marca() returns trigger language plpgsql as $$
begin new.actualizado_por := auth.uid(); new.actualizado_en := now(); return new; end $$;
create trigger scouting_marca_t before insert or update on scouting_jugador for each row execute function scouting_marca();
create trigger aud_scouting after insert or update or delete on scouting_jugador for each row execute function auditar();
create trigger aud_observacion after insert on observacion_jugador for each row execute function auditar();

-- ============ RLS ============
alter table scouting_jugador enable row level security;
alter table observacion_jugador enable row level security;
alter table filtro_guardado enable row level security;

create policy sco_ver on scouting_jugador for select using (puede_ver_jugador(jugador_id));
create policy sco_alta on scouting_jugador for insert with check (puede_scoutear_jugador(jugador_id));
create policy sco_mod on scouting_jugador for update using (puede_scoutear_jugador(jugador_id)) with check (puede_scoutear_jugador(jugador_id));
create policy obs_ver on observacion_jugador for select using (puede_ver_jugador(jugador_id));
create policy obs_alta on observacion_jugador for insert with check (puede_scoutear_jugador(jugador_id) and observador_id = auth.uid());
create policy fil_ver on filtro_guardado for select using (activo() and usuario_id = auth.uid());
create policy fil_alta on filtro_guardado for insert with check (activo() and usuario_id = auth.uid());
create policy fil_mod on filtro_guardado for update using (activo() and usuario_id = auth.uid()) with check (activo() and usuario_id = auth.uid());
create policy fil_baja on filtro_guardado for delete using (activo() and usuario_id = auth.uid());

-- ============ Privilegios ============
revoke all on scouting_jugador, observacion_jugador, filtro_guardado from authenticated, anon;
grant select on scouting_jugador, observacion_jugador, filtro_guardado to authenticated;
grant insert (jugador_id, detectado_en, detectado_por, responsable_id, territorio_seguimiento, prioridad, interes, proxima_observacion, perfil_jugador, potencial_observado, fortalezas, aspectos_mejora, recomendaciones) on scouting_jugador to authenticated;
grant update (detectado_en, detectado_por, responsable_id, territorio_seguimiento, prioridad, interes, proxima_observacion, perfil_jugador, potencial_observado, fortalezas, aspectos_mejora, recomendaciones) on scouting_jugador to authenticated;
grant insert (jugador_id, fecha, contexto, club_observado, nota) on observacion_jugador to authenticated;   -- las observaciones no se editan ni se borran
grant insert (nombre, definicion) on filtro_guardado to authenticated;
grant update (nombre, definicion) on filtro_guardado to authenticated;
grant delete on filtro_guardado to authenticated;
