-- RedSala · del entrenamiento al partido, revisión de decisiones y observación a ciegas (v0.47). Probado en local (PGlite). NO ejecutado en Supabase real.

-- 1) ¿Lo entrenado apareció en el partido?
create table traslado_partido (
  partido_id uuid not null references partido on delete cascade, concepto_id uuid not null references concepto,
  aparecio text not null check (aparecio in ('si','a_medias','no')), nota text check (length(nota) <= 300),
  clip_id uuid references clip_video on delete set null,
  registrado_por uuid not null default auth.uid() references perfil, en timestamptz not null default now(),
  primary key (partido_id, concepto_id)
);
alter table traslado_partido enable row level security;
create policy traslado_ver on traslado_partido for select using (exists (select 1 from partido p where p.id = partido_id and ve_seleccion(p.seleccion_id)));
create policy traslado_edit on traslado_partido for all
  using (exists (select 1 from partido p where p.id = partido_id and en_seleccion(p.seleccion_id, 'partidos:editar')))
  with check (registrado_por = auth.uid() and exists (select 1 from partido p where p.id = partido_id and en_seleccion(p.seleccion_id, 'partidos:editar')));
revoke all on traslado_partido from anon;

-- 2) Mis decisiones: qué espero ver y qué pasó. Solo su autor; lo esperado no se reescribe.
create table decision_revision (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text not null references seleccion, jugador_id uuid not null references jugador,
  decision text not null check (decision in ('convocar','no_convocar','seguir')),
  espero text not null check (length(trim(espero)) between 5 and 500),
  revisar_el date not null,
  autor_id uuid not null default auth.uid() references perfil, en timestamptz not null default now(),
  paso text check (length(paso) <= 500), revisado_en timestamptz
);
alter table decision_revision enable row level security;
create policy decision_propia_ver on decision_revision for select
  using (acceso_datos_menores() and autor_id = auth.uid() and en_seleccion(seleccion_id));
create policy decision_propia_alta on decision_revision for insert
  with check (acceso_datos_menores() and autor_id = auth.uid() and en_seleccion(seleccion_id) and puede_ver_jugador(jugador_id));
create policy decision_propia_revisar on decision_revision for update
  using (acceso_datos_menores() and autor_id = auth.uid() and en_seleccion(seleccion_id)) with check (autor_id = auth.uid());
revoke all on decision_revision from authenticated, anon;
grant select on decision_revision to authenticated;
grant insert (seleccion_id, jugador_id, decision, espero, revisar_el) on decision_revision to authenticated;
grant update (paso, revisado_en) on decision_revision to authenticated;

-- 3) Observación a ciegas: nadie ve lo de los demás hasta que entrega lo suyo. Lo entregado no se cambia.
create table observacion_ronda (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text not null references seleccion, jugador_id uuid not null references jugador,
  contexto text not null check (length(trim(contexto)) between 3 and 160),
  creada_por uuid not null default auth.uid() references perfil, en timestamptz not null default now()
);
create table observacion_ciega (
  ronda_id uuid not null references observacion_ronda on delete cascade,
  autor_id uuid not null default auth.uid() references perfil,
  tecnica text not null check (tecnica in ('destaca','correcto','a_mejorar','no_visto')),
  tactica text not null check (tactica in ('destaca','correcto','a_mejorar','no_visto')),
  actitud text not null check (actitud in ('destaca','correcto','a_mejorar','no_visto')),
  fisico  text not null check (fisico  in ('destaca','correcto','a_mejorar','no_visto')),
  nota text check (length(nota) <= 500), en timestamptz not null default now(),
  primary key (ronda_id, autor_id)
);
create function ha_opinado(rid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from observacion_ciega where ronda_id = rid and autor_id = auth.uid()) $$;
create function entregas_ronda(rid uuid) returns int language sql stable security definer set search_path = public as
  $$ select count(*)::int from observacion_ciega c join observacion_ronda r on r.id = c.ronda_id
     where r.id = rid and en_seleccion(r.seleccion_id) $$;
alter table observacion_ronda enable row level security;
alter table observacion_ciega enable row level security;
create policy ronda_ver on observacion_ronda for select using (acceso_datos_menores() and en_seleccion(seleccion_id));
create policy ronda_alta on observacion_ronda for insert
  with check (acceso_datos_menores() and en_seleccion(seleccion_id) and creada_por = auth.uid() and puede_ver_jugador(jugador_id));
create policy ciega_ver on observacion_ciega for select
  using (exists (select 1 from observacion_ronda r where r.id = ronda_id) and (autor_id = auth.uid() or ha_opinado(ronda_id)));
create policy ciega_alta on observacion_ciega for insert
  with check (autor_id = auth.uid() and exists (select 1 from observacion_ronda r where r.id = ronda_id));
revoke all on observacion_ronda, observacion_ciega from authenticated, anon;
grant select, insert on observacion_ronda to authenticated;
-- La nota libre sobre un menor solo sale por función, con la lectura registrada.
grant insert on observacion_ciega to authenticated;
grant select (ronda_id, autor_id, tecnica, tactica, actitud, fisico, en) on observacion_ciega to authenticated;
create function leer_ronda(rid uuid) returns table (autor text, mia boolean, tecnica text, tactica text, actitud text, fisico text, nota text)
language plpgsql security definer set search_path = public as $$
declare j uuid;
begin
  select r.jugador_id into j from observacion_ronda r where r.id = rid and acceso_datos_menores() and en_seleccion(r.seleccion_id);
  if j is null or not ha_opinado(rid) then raise exception 'sin permiso: entrega primero tu observación'; end if;
  perform _log_acceso(j, 'evaluaciones');
  return query select p.nombre, c.autor_id = auth.uid(), c.tecnica, c.tactica, c.actitud, c.fisico, c.nota
    from observacion_ciega c join perfil p on p.id = c.autor_id where c.ronda_id = rid order by c.en;
end $$;
revoke execute on function leer_ronda from public, anon;
grant execute on function leer_ronda to authenticated;

-- Derechos del titular: supresión y exportación (mismo método que la migración 45).
do $$
declare d text; nuevo text;
begin
  d := pg_get_functiondef('_aplicar_supresiones'::regproc);
  nuevo := replace(d, 'delete from sesion_asistencia where jugador_id = s.jugador_id;', E'delete from sesion_asistencia where jugador_id = s.jugador_id;\n      delete from decision_revision where jugador_id = s.jugador_id;\n      delete from observacion_ronda where jugador_id = s.jugador_id;');
  if nuevo = d then raise exception 'migración 47: punto de inserción del borrado no encontrado'; end if;
  execute nuevo;
  revoke execute on function _aplicar_supresiones from public, anon, authenticated;
  d := pg_get_functiondef('exportar_jugador'::regproc);
  nuevo := replace(d, '''rpe'', coalesce(', '''decisiones'', coalesce((select jsonb_agg(to_jsonb(x)) from decision_revision x where x.jugador_id = jid), ''[]''),' || E'\n    ' || '''observaciones_ciegas'', coalesce((select jsonb_agg(to_jsonb(xc) || to_jsonb(ron)) from observacion_ronda ron join observacion_ciega xc on xc.ronda_id = ron.id where ron.jugador_id = jid), ''[]''),' || E'\n    ' || '''rpe'', coalesce(');
  if nuevo = d then raise exception 'migración 47: punto de inserción de la exportación no encontrado'; end if;
  execute nuevo;
  revoke execute on function exportar_jugador from public, anon;
  grant execute on function exportar_jugador to authenticated;
end $$;
