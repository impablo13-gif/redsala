-- RedSala · microciclos flexibles y RPE / carga interna (v0.44). Diseño: docs/10 §6 y §10.
-- Probado en local (PGlite). NO ejecutado en Supabase real.
-- Reutiliza `sesion` (no hay un segundo modelo de sesiones). RPE = esfuerzo percibido (1–10); carga interna = RPE × minutos.
-- El RPE de cada jugador NO se lee con SELECT: solo por funciones, con registro de lectura. Los umbrales del semáforo los fija el cuerpo técnico: NO hay valores por defecto.

-- ============ 1. Microciclos ============
create table microciclo (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text not null references seleccion,
  temporada_id text references temporada,
  nombre text not null check (length(trim(nombre)) between 3 and 80),
  desde date not null, hasta date not null,
  objetivo text check (length(objetivo) <= 300),
  plantilla boolean not null default false,
  evento_id uuid references evento,                          -- competición o concentración a la que se asocia
  creado_por uuid not null default auth.uid() references perfil, creado_en timestamptz not null default now(),
  check (hasta >= desde and hasta - desde <= 20)
);
create index microciclo_sel on microciclo (seleccion_id, desde);
-- Cada día se configura de forma independiente: 0, 1 o 2 sesiones (franjas), partido, recuperación, viaje, libre o concentración.
create table microciclo_dia (
  microciclo_id uuid not null references microciclo on delete cascade, fecha date not null,
  tipo text not null check (tipo in ('entrenamiento','partido','recuperacion','viaje','libre','concentracion')),
  nota text check (length(nota) <= 200),
  primary key (microciclo_id, fecha)
);
create trigger mc_sin_salud before insert or update on microciclo for each row execute function tg_texto_sin_salud();
create trigger mcd_sin_salud before insert or update on microciclo_dia for each row execute function tg_texto_sin_salud();

alter table sesion add column fecha date, add column franja text check (franja in ('manana','tarde','unica')),
  add column microciclo_id uuid references microciclo on delete set null, add column rpe_previsto int check (rpe_previsto between 1 and 10);
create unique index sesion_microciclo_franja on sesion (microciclo_id, fecha, franja) where microciclo_id is not null;
create function sesion_en_microciclo() returns trigger language plpgsql as $$
declare m microciclo;
begin
  if new.microciclo_id is null then return new; end if;
  select * into m from microciclo where id = new.microciclo_id;
  if not found or m.seleccion_id <> new.seleccion_id then raise exception 'el microciclo es de otra selección'; end if;
  if new.fecha is null or new.fecha not between m.desde and m.hasta then raise exception 'la fecha de la sesión debe estar dentro del microciclo'; end if;
  return new;
end $$;
create trigger sesion_microciclo_t before insert or update of microciclo_id, fecha, seleccion_id on sesion for each row execute function sesion_en_microciclo();

alter table microciclo enable row level security; alter table microciclo_dia enable row level security;
create policy mc_ver on microciclo for select using (activo() and ve_seleccion(seleccion_id));
create policy mc_edit on microciclo for all using (acceso_datos_menores() and en_seleccion(seleccion_id, 'sesiones:editar'))
  with check (acceso_datos_menores() and en_seleccion(seleccion_id, 'sesiones:editar') and creado_por = auth.uid());
create policy mcd_ver on microciclo_dia for select using (exists (select 1 from microciclo m where m.id = microciclo_id));
create policy mcd_edit on microciclo_dia for all
  using (exists (select 1 from microciclo m where m.id = microciclo_id and acceso_datos_menores() and en_seleccion(m.seleccion_id, 'sesiones:editar')))
  with check (exists (select 1 from microciclo m where m.id = microciclo_id and acceso_datos_menores() and en_seleccion(m.seleccion_id, 'sesiones:editar')
                        and fecha between m.desde and m.hasta));
revoke all on microciclo, microciclo_dia from anon;

-- Duplicar (o guardar como plantilla): copia los días y sus tipos desplazados a la nueva fecha de inicio. Las sesiones no se copian: se programan sobre los días.
create function duplicar_microciclo(p_id uuid, p_desde date, p_nombre text, p_plantilla boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare m microciclo; nid uuid;
begin
  select * into m from microciclo where id = p_id;
  if not found or not acceso_datos_menores() or not en_seleccion(m.seleccion_id, 'sesiones:editar') then raise exception 'sin permiso'; end if;
  insert into microciclo (seleccion_id, temporada_id, nombre, desde, hasta, objetivo, plantilla) values
    (m.seleccion_id, m.temporada_id, p_nombre, p_desde, p_desde + (m.hasta - m.desde), m.objetivo, coalesce(p_plantilla, false)) returning id into nid;
  insert into microciclo_dia (microciclo_id, fecha, tipo, nota) select nid, d.fecha + (p_desde - m.desde), d.tipo, d.nota from microciclo_dia d where d.microciclo_id = p_id;
  return nid;
end $$;

-- ============ 2. RPE y carga interna ============
create function _puede_rpe(sel text) returns boolean language sql stable security definer set search_path = public as $$
  select acceso_datos_menores() and exists (select 1 from miembro m join perfil p on p.id = m.usuario_id
    where m.usuario_id = auth.uid() and m.seleccion_id = sel and p.activo and m.rol_tecnico in ('seleccionador','ayudante','preparador_fisico')) $$;

create table rpe_config (                                    -- sin valores por defecto: sin configuración no hay semáforo, solo valores
  seleccion_id text primary key references seleccion,
  rpe_alto int check (rpe_alto between 1 and 10), rpe_bajo int check (rpe_bajo between 1 and 10),
  carga_alta int check (carga_alta > 0), carga_baja int check (carga_baja >= 0),
  actualizado_por uuid references perfil default auth.uid(), actualizado_en timestamptz not null default now(),
  check (rpe_bajo is null or rpe_alto is null or rpe_bajo < rpe_alto), check (carga_baja is null or carga_alta is null or carga_baja < carga_alta)
);
create table rpe_registro (
  sesion_id uuid not null references sesion on delete cascade, jugador_id uuid not null references jugador,
  rpe int not null check (rpe between 1 and 10), minutos int not null check (minutos between 1 and 300),
  carga int generated always as (rpe * minutos) stored,
  registrado_por uuid not null default auth.uid() references perfil, en timestamptz not null default now(),
  primary key (sesion_id, jugador_id)
);
alter table rpe_config enable row level security; alter table rpe_registro enable row level security;
revoke all on rpe_config, rpe_registro from authenticated, anon;                 -- solo por funciones

create function guardar_umbrales_rpe(p_sel text, p_rpe_alto int, p_rpe_bajo int, p_carga_alta int, p_carga_baja int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not _puede_rpe(p_sel) then raise exception 'sin permiso'; end if;
  insert into rpe_config (seleccion_id, rpe_alto, rpe_bajo, carga_alta, carga_baja) values (p_sel, p_rpe_alto, p_rpe_bajo, p_carga_alta, p_carga_baja)
  on conflict (seleccion_id) do update set rpe_alto = excluded.rpe_alto, rpe_bajo = excluded.rpe_bajo, carga_alta = excluded.carga_alta, carga_baja = excluded.carga_baja,
    actualizado_por = auth.uid(), actualizado_en = now();
end $$;
create function umbrales_rpe(p_sel text) returns table (rpe_alto int, rpe_bajo int, carga_alta int, carga_baja int) language sql stable security definer set search_path = public as $$
  select c.rpe_alto, c.rpe_bajo, c.carga_alta, c.carga_baja from rpe_config c where c.seleccion_id = p_sel and ve_seleccion(p_sel) and activo() $$;

create function registrar_rpe(p_sesion uuid, p_jugador uuid, p_rpe int, p_minutos int) returns void language plpgsql security definer set search_path = public as $$
declare s sesion;
begin
  select * into s from sesion where id = p_sesion;
  if not found or not _puede_rpe(s.seleccion_id) then raise exception 'sin permiso'; end if;
  if not exists (select 1 from pertenencia where jugador_id = p_jugador and seleccion_id = s.seleccion_id and hasta is null) then raise exception 'el jugador no pertenece ahora a esa selección'; end if;
  insert into rpe_registro (sesion_id, jugador_id, rpe, minutos) values (p_sesion, p_jugador, p_rpe, p_minutos)
  on conflict (sesion_id, jugador_id) do update set rpe = excluded.rpe, minutos = excluded.minutos, registrado_por = auth.uid(), en = now();
  perform _log_acceso(p_jugador, 'estadisticas');
end $$;

-- Semáforo: «pendiente» (sin registro), «sin_umbrales» (el cuerpo técnico no los ha fijado), o alto / medio / bajo según SUS umbrales. Siempre con el valor al lado.
create function _semaforo(sel text, r int, c int) returns text language sql stable security definer set search_path = public as $$
  select case when r is null then 'pendiente' when k.seleccion_id is null or (k.rpe_alto is null and k.rpe_bajo is null and k.carga_alta is null and k.carga_baja is null) then 'sin_umbrales'
    when (k.rpe_alto is not null and r >= k.rpe_alto) or (k.carga_alta is not null and c >= k.carga_alta) then 'alto'
    when (k.rpe_bajo is not null and r <= k.rpe_bajo) or (k.carga_baja is not null and c <= k.carga_baja) then 'bajo' else 'medio' end
  from (select 1) x left join rpe_config k on k.seleccion_id = sel $$;

-- Todos los jugadores con pertenencia vigente, con su RPE o «pendiente».
create function rpe_sesion(p_sesion uuid) returns table (jugador_id uuid, rpe int, minutos int, carga int, semaforo text)
language plpgsql security definer set search_path = public as $$
declare s sesion; j uuid;
begin
  select * into s from sesion where id = p_sesion;
  if not found or not _puede_rpe(s.seleccion_id) then raise exception 'sin permiso'; end if;
  for j in select p.jugador_id from pertenencia p where p.seleccion_id = s.seleccion_id and p.hasta is null loop perform _log_acceso(j, 'estadisticas'); end loop;
  return query select p.jugador_id, r.rpe, r.minutos, r.carga, _semaforo(s.seleccion_id, r.rpe, r.carga)
    from pertenencia p left join rpe_registro r on r.sesion_id = p_sesion and r.jugador_id = p.jugador_id
    where p.seleccion_id = s.seleccion_id and p.hasta is null order by (r.rpe is null) desc, r.carga desc nulls last;
end $$;

create function rpe_evolucion_jugador(p_jugador uuid, p_desde date default current_date - 90, p_hasta date default current_date)
returns table (fecha date, sesion_id uuid, rpe int, minutos int, carga int, semaforo text) language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from pertenencia p where p.jugador_id = p_jugador and p.hasta is null and _puede_rpe(p.seleccion_id)) then raise exception 'sin permiso'; end if;
  perform _log_acceso(p_jugador, 'estadisticas');
  return query select s.fecha, r.sesion_id, r.rpe, r.minutos, r.carga, _semaforo(s.seleccion_id, r.rpe, r.carga)
    from rpe_registro r join sesion s on s.id = r.sesion_id where r.jugador_id = p_jugador and s.fecha between p_desde and p_hasta order by s.fecha, s.franja;
end $$;

-- Planificado frente a realizado, por día del microciclo (agregado: sin identificar jugadores).
create function resumen_microciclo(p_id uuid) returns table (fecha date, tipo text, sesiones int, minutos_previstos int, carga_prevista int, registros int, pendientes int, rpe_medio numeric, carga_media numeric, carga_total int)
language plpgsql security definer set search_path = public as $$
declare m microciclo;
begin
  select * into m from microciclo where id = p_id;
  if not found or not _puede_rpe(m.seleccion_id) then raise exception 'sin permiso'; end if;
  perform _log_acceso(null, 'estadisticas');
  return query
    with plantel as (select count(*)::int n from pertenencia where seleccion_id = m.seleccion_id and hasta is null),
    dias as (select g::date f from generate_series(m.desde, m.hasta, interval '1 day') g)
    select d.f, coalesce(x.tipo, 'sin_definir'), coalesce(count(s.id), 0)::int, coalesce(sum(s.duracion_min), 0)::int,
           coalesce(sum(s.rpe_previsto * s.duracion_min), 0)::int,
           coalesce(sum((select count(*) from rpe_registro r where r.sesion_id = s.id)), 0)::int,
           coalesce(sum(pl.n - (select count(*) from rpe_registro r where r.sesion_id = s.id)), 0)::int,
           round(avg((select avg(r.rpe) from rpe_registro r where r.sesion_id = s.id)), 1),
           round(avg((select avg(r.carga) from rpe_registro r where r.sesion_id = s.id)), 0),
           coalesce(sum((select sum(r.carga) from rpe_registro r where r.sesion_id = s.id)), 0)::int
      from dias d cross join plantel pl left join microciclo_dia x on x.microciclo_id = p_id and x.fecha = d.f
      left join sesion s on s.microciclo_id = p_id and s.fecha = d.f
     group by d.f, x.tipo order by d.f;
end $$;

revoke execute on function _puede_rpe, _semaforo from public, anon, authenticated;
revoke execute on function duplicar_microciclo, guardar_umbrales_rpe, umbrales_rpe, registrar_rpe, rpe_sesion, rpe_evolucion_jugador, resumen_microciclo from public, anon;
grant execute on function duplicar_microciclo, guardar_umbrales_rpe, umbrales_rpe, registrar_rpe, rpe_sesion, rpe_evolucion_jugador, resumen_microciclo to authenticated;

-- ============ 3. Derechos del titular: supresión y exportación incluyen el RPE (mismo método que la migración 43) ============
do $$
declare d text; nuevo text;
begin
  d := pg_get_functiondef('_aplicar_supresiones'::regproc);
  nuevo := replace(d, E'      update autorizacion_salud set firmante = ''[suprimido]'' where jugador_id = s.jugador_id;', E'      update autorizacion_salud set firmante = ''[suprimido]'' where jugador_id = s.jugador_id;\n      delete from rpe_registro where jugador_id = s.jugador_id;');
  if nuevo = d then raise exception 'migración 44: punto de inserción de la seudonimización no encontrado'; end if;
  d := nuevo;
  nuevo := replace(d, E'      delete from autorizacion_salud where jugador_id = s.jugador_id;', E'      delete from autorizacion_salud where jugador_id = s.jugador_id;\n      delete from rpe_registro where jugador_id = s.jugador_id;');
  if nuevo = d then raise exception 'migración 44: punto de inserción del borrado no encontrado'; end if;
  execute nuevo;
  revoke execute on function _aplicar_supresiones from public, anon, authenticated;
  d := pg_get_functiondef('exportar_jugador'::regproc);
  nuevo := replace(d, '''autorizaciones_salud'', coalesce(', '''rpe'', coalesce((select jsonb_agg(to_jsonb(x)) from rpe_registro x where x.jugador_id = jid), ''[]''),' || E'\n    ' || '''autorizaciones_salud'', coalesce(');
  if nuevo = d then raise exception 'migración 44: punto de inserción de la exportación no encontrado'; end if;
  execute nuevo;
  revoke execute on function exportar_jugador from public, anon;
  grant execute on function exportar_jugador to authenticated;
end $$;
