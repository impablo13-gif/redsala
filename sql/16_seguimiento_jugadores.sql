-- RedSala · base de datos de jugadores: seguimiento (v0.19). Probado en local (PGlite); NO en Supabase real.
-- Dos cosas distintas:
--  1) ESTADO de seguimiento federativo (detectado … histórico): historial append-only por jugador, selección y temporada. Lo ve la selección que lo registra
--     (y coordinación/administración); no se edita ni se borra: un cambio es una fila nueva. La nota es opcional, breve y sin datos de salud.
--  2) «Sigo a este jugador»: marcador PERSONAL de cada usuario. Solo lo ve su dueño (ni administración).
-- No sustituye al criterio de los profesionales: es un registro, no una clasificación automática de talento.

create table seguimiento (
  id uuid primary key default gen_random_uuid(),
  jugador_id uuid not null references jugador,
  seleccion_id text not null references seleccion,
  temporada_id text not null references temporada,
  estado text not null check (estado in ('detectado','observacion','prioritario','evaluado','preseleccionado','convocado','desarrollo','historico')),
  nota text check (length(nota) <= 500),
  registrado_por uuid not null default auth.uid() references perfil,
  en timestamptz not null default now()
);
create index seguimiento_jugador on seguimiento (jugador_id, seleccion_id, temporada_id, en desc);
create index seguimiento_estado on seguimiento (seleccion_id, temporada_id, estado);

create table seguimiento_personal (
  usuario_id uuid not null default auth.uid() references perfil,
  jugador_id uuid not null references jugador,
  desde timestamptz not null default now(),
  primary key (usuario_id, jugador_id)
);

-- Reglas: sin salud; solo sobre un jugador con pertenencia vigente en esa selección (no se "adopta" a jugadores de otras selecciones).
create function seguimiento_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(new.nota) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if not exists (select 1 from pertenencia p where p.jugador_id = new.jugador_id and p.seleccion_id = new.seleccion_id and p.hasta is null) then
    raise exception 'el jugador no tiene pertenencia vigente en esa selección';
  end if;
  return new;
end $$;
create trigger seguimiento_reglas_t before insert on seguimiento for each row execute function seguimiento_reglas();
create trigger aud_seguimiento after insert on seguimiento for each row execute function auditar();

-- Estado vigente: la última fila por jugador, selección y temporada (con los permisos de quien consulta).
create view seguimiento_actual with (security_invoker = true) as
  select distinct on (jugador_id, seleccion_id, temporada_id) id, jugador_id, seleccion_id, temporada_id, estado, nota, registrado_por, en
  from seguimiento order by jugador_id, seleccion_id, temporada_id, en desc, id desc;

alter table seguimiento enable row level security;
alter table seguimiento_personal enable row level security;

create policy seg_ver on seguimiento for select using (activo() and (es_admin() or ve_global() or en_seleccion(seleccion_id)));
create policy seg_alta on seguimiento for insert with check (activo() and registrado_por = auth.uid() and (es_admin() or en_seleccion(seleccion_id, 'jugadores:editar')));
create policy segp_ver on seguimiento_personal for select using (activo() and usuario_id = auth.uid());
create policy segp_alta on seguimiento_personal for insert with check (activo() and usuario_id = auth.uid() and puede_ver_jugador(jugador_id));
create policy segp_baja on seguimiento_personal for delete using (activo() and usuario_id = auth.uid());

-- Privilegios: seguimiento solo se lee e inserta (sin update ni delete, ni siquiera administración).
revoke all on seguimiento, seguimiento_actual, seguimiento_personal from authenticated, anon;
grant select on seguimiento, seguimiento_actual, seguimiento_personal to authenticated;
grant insert (jugador_id, seleccion_id, temporada_id, estado, nota) on seguimiento to authenticated;
grant insert (jugador_id) on seguimiento_personal to authenticated;
grant delete on seguimiento_personal to authenticated;
