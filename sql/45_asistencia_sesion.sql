-- RedSala · asistencia a la sesión (v0.45). Probado en local (PGlite). NO ejecutado en Supabase real.
-- El motivo de un retraso o una falta es texto libre SIN filtro de salud (decisión del usuario, 12-12-2026).
-- La ve y la anota quien puede editar la sesión. El motivo solo se lee por función y cada lectura queda registrada como «salud».

create table sesion_asistencia (
  sesion_id uuid not null references sesion on delete cascade, jugador_id uuid not null references jugador,
  estado text not null check (estado in ('presente','tarde','ausente')),
  motivo text check (motivo is null or (estado <> 'presente' and length(motivo) <= 200)),
  registrado_por uuid not null default auth.uid() references perfil, en timestamptz not null default now(),
  primary key (sesion_id, jugador_id)
);
alter table sesion_asistencia enable row level security;
create policy asis on sesion_asistencia for all
  using (puede_editar_sesion(sesion_id))
  with check (puede_editar_sesion(sesion_id) and registrado_por = auth.uid()
    and exists (select 1 from sesion s join pertenencia p on p.seleccion_id = s.seleccion_id and p.hasta is null where s.id = sesion_id and p.jugador_id = sesion_asistencia.jugador_id));
revoke all on sesion_asistencia from authenticated, anon;
grant select (sesion_id, jugador_id, estado), delete on sesion_asistencia to authenticated;
grant insert (sesion_id, jugador_id, estado) on sesion_asistencia to authenticated;
grant update (estado, motivo, registrado_por, en) on sesion_asistencia to authenticated;

create function leer_asistencia(p_sesion uuid) returns table (jugador_id uuid, estado text, motivo text)
language plpgsql security definer set search_path = public as $$
declare j uuid;
begin
  if not puede_editar_sesion(p_sesion) then raise exception 'sin permiso'; end if;
  for j in select a.jugador_id from sesion_asistencia a where a.sesion_id = p_sesion and a.motivo is not null loop perform _log_acceso(j, 'salud'); end loop;
  return query select a.jugador_id, a.estado, a.motivo from sesion_asistencia a where a.sesion_id = p_sesion;
end $$;
revoke execute on function leer_asistencia from public, anon;
grant execute on function leer_asistencia to authenticated;

-- Derechos del titular: supresión y exportación incluyen la asistencia (mismo método que la migración 44).
do $$
declare d text; nuevo text;
begin
  d := pg_get_functiondef('_aplicar_supresiones'::regproc);
  nuevo := replace(d, 'delete from rpe_registro where jugador_id = s.jugador_id;', E'delete from rpe_registro where jugador_id = s.jugador_id;\n      delete from sesion_asistencia where jugador_id = s.jugador_id;');
  if nuevo = d then raise exception 'migración 45: punto de inserción del borrado no encontrado'; end if;
  execute nuevo;
  revoke execute on function _aplicar_supresiones from public, anon, authenticated;
  d := pg_get_functiondef('exportar_jugador'::regproc);
  nuevo := replace(d, '''rpe'', coalesce(', '''asistencia'', coalesce((select jsonb_agg(to_jsonb(x)) from sesion_asistencia x where x.jugador_id = jid), ''[]''),' || E'\n    ' || '''rpe'', coalesce(');
  if nuevo = d then raise exception 'migración 45: punto de inserción de la exportación no encontrado'; end if;
  execute nuevo;
  revoke execute on function exportar_jugador from public, anon;
  grant execute on function exportar_jugador to authenticated;
end $$;
