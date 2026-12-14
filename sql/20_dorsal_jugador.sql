-- RedSala · dorsal de cada jugador por selección y temporada (v0.24). Probado en local (PGlite); NO en Supabase real.
-- Sirve para vincular las estadísticas de un informe de partido (que identifica a los jugadores solo por su DORSAL) con el expediente del jugador.
-- El informe no se guarda aquí: solo la correspondencia dorsal ↔ jugador. Un dorsal no puede estar en uso por dos jugadores de la misma selección y temporada.
-- Lo asigna quien tiene permiso `jugadores:editar` en esa selección (o administración); lo ve quien pertenece a la selección, coordinación y administración.

create table dorsal_jugador (
  jugador_id uuid not null references jugador,
  seleccion_id text not null references seleccion,
  temporada_id text not null references temporada,
  dorsal int not null check (dorsal between 0 and 99),
  registrado_por uuid not null default auth.uid() references perfil,
  en timestamptz not null default now(),
  primary key (seleccion_id, temporada_id, jugador_id),
  -- diferida: permite intercambiar dos dorsales dentro de una misma transacción
  constraint dorsal_unico unique (seleccion_id, temporada_id, dorsal) deferrable initially deferred
);

create function dorsal_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from pertenencia p where p.jugador_id = new.jugador_id and p.seleccion_id = new.seleccion_id and p.hasta is null) then
    raise exception 'el jugador no tiene pertenencia vigente en esa selección';
  end if;
  return new;
end $$;
create trigger dorsal_reglas_t before insert on dorsal_jugador for each row execute function dorsal_reglas();
create trigger aud_dorsal after insert or update or delete on dorsal_jugador for each row execute function auditar();

alter table dorsal_jugador enable row level security;
create policy dor_ver on dorsal_jugador for select using (activo() and (es_admin() or ve_global() or en_seleccion(seleccion_id)));
create policy dor_alta on dorsal_jugador for insert with check (activo() and registrado_por = auth.uid() and (es_admin() or en_seleccion(seleccion_id, 'jugadores:editar')));
create policy dor_mod on dorsal_jugador for update using (activo() and (es_admin() or en_seleccion(seleccion_id, 'jugadores:editar')))
  with check (activo() and (es_admin() or en_seleccion(seleccion_id, 'jugadores:editar')));
create policy dor_baja on dorsal_jugador for delete using (activo() and (es_admin() or en_seleccion(seleccion_id, 'jugadores:editar')));

revoke all on dorsal_jugador from authenticated, anon;
grant select on dorsal_jugador to authenticated;
grant insert (jugador_id, seleccion_id, temporada_id, dorsal) on dorsal_jugador to authenticated;
grant update (dorsal) on dorsal_jugador to authenticated;      -- solo se cambia el número; no se reasigna a otro jugador ni a otra selección
grant delete on dorsal_jugador to authenticated;
