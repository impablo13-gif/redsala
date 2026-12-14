-- RedSala · herramientas del cuerpo técnico en concentración y torneo (v0.1). Probado en local (PGlite); NO en Supabase real.
-- 1) Una actividad de tipo «sesión» del programa puede enlazar una sesión (tareas y conceptos planificados).
-- 2) Registro de la sesión: por cada tarea, hecha / modificada / omitida (+ minutos reales) y qué conceptos se trabajaron DE VERDAD.
-- 3) Minutos previstos por jugador en una concentración y comparación con los minutos jugados (solo minutos y participación: ninguna carga fisiológica).
-- 4) Quintetos: qué cinco jugadores estuvieron en pista, cuánto tiempo y el parcial. Lectura solo por función (freno y registro de lecturas).
-- 5) Porteros: trabajo específico por fecha (contenidos POR.*) y recuentos del equipo con portero-jugador.
-- 6) Clips: referencias https a un minuto de un vídeo alojado fuera (RedSala no guarda vídeo). Exigen declaración de autorización.
-- 7) Feedback individual: hoja breve de 1 a 3 puntos a mejorar, solo para el cuerpo técnico (no existe vía de entrega al jugador ni a su familia).
-- Todo texto libre pasa por el bloqueo de datos de salud. Los recuentos los introduce el cuerpo técnico; NULL = no registrado, 0 = registrado y ninguno.

-- ============ 1. Actividad ↔ sesión ============
alter table concentracion_actividad add column sesion_id uuid references sesion on delete set null;
grant insert (sesion_id) on concentracion_actividad to authenticated;
grant update (sesion_id) on concentracion_actividad to authenticated;

create or replace function concentracion_hija_reglas() returns trigger language plpgsql security definer set search_path = public as $$
declare c concentracion; cid uuid := coalesce(new.concentracion_id, old.concentracion_id);
begin
  select * into c from concentracion where id = cid;
  if tg_op <> 'DELETE' and texto_sensible(to_jsonb(new)::text) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if tg_table_name = 'concentracion_actividad' then
    if tg_op <> 'UPDATE' and c.estado in ('finalizada','cancelada') then raise exception 'la concentración está finalizada o cancelada: no se añaden ni se quitan actividades'; end if;
    if tg_op <> 'DELETE' and (new.dia < c.inicio or new.dia > c.fin) then raise exception 'la actividad debe caer dentro de las fechas de la concentración'; end if;
    if tg_op <> 'DELETE' and new.sesion_id is not null then
      if new.tipo <> 'sesion' then raise exception 'solo una actividad de tipo sesión puede enlazar una sesión'; end if;
      if not exists (select 1 from sesion s where s.id = new.sesion_id and s.seleccion_id = c.seleccion_id) then raise exception 'la sesión debe ser de la misma selección'; end if;
    end if;
  end if;
  return coalesce(new, old);
end $$;

-- ============ 2. Registro de la sesión ============
create table sesion_tarea_registro (
  sesion_id uuid not null, tarea_id uuid not null, orden int not null,
  estado text not null check (estado in ('hecha','modificada','omitida')),
  minutos_reales int check (minutos_reales between 0 and 300),
  nota text check (length(nota) <= 300),
  registrado_por uuid not null default auth.uid() references perfil,
  registrado_en timestamptz not null default now(),
  primary key (sesion_id, tarea_id, orden),
  foreign key (sesion_id, tarea_id, orden) references sesion_tarea on delete cascade
);
create table sesion_concepto_real (
  sesion_id uuid not null references sesion on delete cascade,
  concepto_id uuid not null references concepto on delete cascade,
  registrado_por uuid not null default auth.uid() references perfil,
  primary key (sesion_id, concepto_id)
);
create function puede_editar_sesion(sid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select acceso_datos_menores() and exists (select 1 from sesion s where s.id = sid and en_seleccion(s.seleccion_id, 'sesiones:editar')) $$;
create function tg_texto_sin_salud() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(to_jsonb(new)::text) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  return new;
end $$;
create trigger str_sin_salud before insert or update on sesion_tarea_registro for each row execute function tg_texto_sin_salud();
alter table sesion_tarea_registro enable row level security;
alter table sesion_concepto_real enable row level security;
create policy str_ver on sesion_tarea_registro for select using (exists (select 1 from sesion s where s.id = sesion_id));
create policy str_alta on sesion_tarea_registro for insert with check (puede_editar_sesion(sesion_id) and registrado_por = auth.uid());
create policy str_mod on sesion_tarea_registro for update using (puede_editar_sesion(sesion_id)) with check (puede_editar_sesion(sesion_id));
create policy str_baja on sesion_tarea_registro for delete using (puede_editar_sesion(sesion_id));
create policy scr_ver on sesion_concepto_real for select using (exists (select 1 from sesion s where s.id = sesion_id));
create policy scr_alta on sesion_concepto_real for insert with check (puede_editar_sesion(sesion_id) and registrado_por = auth.uid());
create policy scr_baja on sesion_concepto_real for delete using (puede_editar_sesion(sesion_id));
revoke all on sesion_tarea_registro, sesion_concepto_real from authenticated, anon;
grant select on sesion_tarea_registro, sesion_concepto_real to authenticated;
grant insert (sesion_id, tarea_id, orden, estado, minutos_reales, nota) on sesion_tarea_registro to authenticated;
grant update (estado, minutos_reales, nota) on sesion_tarea_registro to authenticated;
grant delete on sesion_tarea_registro to authenticated;
grant insert (sesion_id, concepto_id) on sesion_concepto_real to authenticated;
grant delete on sesion_concepto_real to authenticated;

-- Conceptos trabajados de verdad (según el registro de las sesiones) en una selección. Hechos, sin valoración.
create function trabajo_real_conceptos(p_seleccion text)
returns table (concepto_id uuid, codigo text, nombre text, sesiones int, ultima date)
language plpgsql stable security definer set search_path = public as $$
begin
  if not acceso_datos_menores() or not ve_seleccion(p_seleccion) then return; end if;
  return query select c.id, c.codigo, c.nombre, count(*)::int, max(e.inicio::date)
                 from sesion_concepto_real r join sesion s on s.id = r.sesion_id join concepto c on c.id = r.concepto_id left join evento e on e.id = s.evento_id
                where s.seleccion_id = p_seleccion group by c.id, c.codigo, c.nombre order by c.codigo;
end $$;

-- ============ 3. Minutos previstos y jugados en una concentración ============
create table minutos_previstos (
  concentracion_id uuid not null references concentracion on delete cascade,
  jugador_id uuid not null references jugador,
  minutos int not null check (minutos between 0 and 600),
  actualizado_por uuid not null default auth.uid() references perfil,
  actualizado_en timestamptz not null default now(),
  primary key (concentracion_id, jugador_id)
);
create function minutos_previstos_sello() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.actualizado_por := auth.uid(); new.actualizado_en := now();      -- el sello lo pone la base, no el cliente
  return new;
end $$;
create trigger minutos_previstos_sello_t before update on minutos_previstos for each row execute function minutos_previstos_sello();
alter table minutos_previstos enable row level security;
create policy mp_ver on minutos_previstos for select using (puede_ver_concentracion(concentracion_id) and puede_ver_jugador(jugador_id));
create policy mp_alta on minutos_previstos for insert with check (puede_editar_concentracion(concentracion_id) and puede_ver_jugador(jugador_id) and actualizado_por = auth.uid());
create policy mp_mod on minutos_previstos for update using (puede_editar_concentracion(concentracion_id)) with check (puede_editar_concentracion(concentracion_id) and puede_ver_jugador(jugador_id));
create policy mp_baja on minutos_previstos for delete using (puede_editar_concentracion(concentracion_id));
revoke all on minutos_previstos from authenticated, anon;
grant select on minutos_previstos to authenticated;
grant insert (concentracion_id, jugador_id, minutos) on minutos_previstos to authenticated;
grant update (minutos) on minutos_previstos to authenticated;
grant delete on minutos_previstos to authenticated;

-- Convocados de la convocatoria vinculada (más quienes tengan minutos previstos): previstos, jugados y partidos con dato.
-- Partidos de la concentración = partidos JUGADOS de esa selección con fecha dentro de [inicio, fin] (supuesto declarado).
create function minutos_concentracion(p_conc uuid)
returns table (jugador_id uuid, nombre text, previstos int, jugados int, partidos_con_minutos int, partidos_jugados int)
language plpgsql security definer set search_path = public as $$
declare c concentracion; ids uuid[]; npart int;
begin
  if not puede_ver_concentracion(p_conc) then return; end if;
  select * into c from concentracion where id = p_conc;
  select coalesce(array_agg(x.j), '{}') into ids from (
    select cv.jugador_id as j from convocado cv where cv.convocatoria_id = c.convocatoria_id
    union select m.jugador_id from minutos_previstos m where m.concentracion_id = p_conc) x
   where puede_ver_jugador(x.j);
  if cardinality(ids) = 0 then return; end if;
  perform _control_volumen(cardinality(ids));
  select count(*)::int into npart from partido p where p.seleccion_id = c.seleccion_id and p.estado = 'jugado' and p.fecha between c.inicio and c.fin;
  return query
    select j.id, j.nombre || ' ' || j.apellidos, mp.minutos,
           (select sum(pj.minutos)::int from partido_jugador pj join partido p on p.id = pj.partido_id
             where pj.jugador_id = j.id and p.seleccion_id = c.seleccion_id and p.estado = 'jugado' and p.fecha between c.inicio and c.fin),
           (select count(pj.minutos)::int from partido_jugador pj join partido p on p.id = pj.partido_id
             where pj.jugador_id = j.id and p.seleccion_id = c.seleccion_id and p.estado = 'jugado' and p.fecha between c.inicio and c.fin),
           npart
      from jugador j left join minutos_previstos mp on mp.concentracion_id = p_conc and mp.jugador_id = j.id
     where j.id = any(ids) order by j.apellidos, j.nombre;
  insert into acceso (usuario_id, jugador_id, ambito) select auth.uid(), i, 'estadisticas' from unnest(ids) i;
end $$;

-- ============ 4. Quintetos ============
create table partido_quinteto (
  id uuid primary key default gen_random_uuid(),
  partido_id uuid not null references partido on delete cascade,
  parte smallint not null check (parte in (1, 2)),
  jugadores uuid[] not null check (cardinality(jugadores) = 5),
  segundos int not null check (segundos between 1 and 3600),
  goles_favor int not null default 0 check (goles_favor >= 0),
  goles_contra int not null default 0 check (goles_contra >= 0),
  registrado_por uuid not null default auth.uid() references perfil,
  registrado_en timestamptz not null default now()
);
create index partido_quinteto_idx on partido_quinteto (partido_id);
create function quinteto_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(distinct x) from unnest(new.jugadores) x) <> 5 then raise exception 'un quinteto son cinco jugadores distintos'; end if;
  if exists (select 1 from unnest(new.jugadores) x where not exists (select 1 from partido_jugador pj where pj.partido_id = new.partido_id and pj.jugador_id = x)) then
    raise exception 'cada jugador del quinteto debe figurar en el partido (con su fila de estadísticas)';
  end if;
  if tg_op = 'UPDATE' and new.partido_id <> old.partido_id then raise exception 'un quinteto no cambia de partido'; end if;
  new.jugadores := (select array_agg(x order by x) from unnest(new.jugadores) x);     -- forma canónica: el mismo quinteto siempre se agrupa igual
  return new;
end $$;
create trigger quinteto_reglas_t before insert or update on partido_quinteto for each row execute function quinteto_reglas();
alter table partido_quinteto enable row level security;
create policy pq_edit on partido_quinteto for all
  using (exists (select 1 from partido p where p.id = partido_id and en_seleccion(p.seleccion_id, 'partidos:editar')))
  with check (exists (select 1 from partido p where p.id = partido_id and en_seleccion(p.seleccion_id, 'partidos:editar')) and registrado_por = auth.uid());
revoke all on partido_quinteto from authenticated, anon;
grant select (id, partido_id) on partido_quinteto to authenticated;                 -- el contenido solo sale por funciones con registro
grant insert (partido_id, parte, jugadores, segundos, goles_favor, goles_contra) on partido_quinteto to authenticated;
grant update (parte, jugadores, segundos, goles_favor, goles_contra) on partido_quinteto to authenticated;
grant delete on partido_quinteto to authenticated;

create function leer_quintetos(p_partido uuid)
returns table (id uuid, parte smallint, jugadores uuid[], nombres text[], segundos int, goles_favor int, goles_contra int)
language plpgsql security definer set search_path = public as $$
declare sel text; ids uuid[];
begin
  select p.seleccion_id into sel from partido p where p.id = p_partido;
  if sel is null or not acceso_datos_menores() or not ve_seleccion(sel) then return; end if;
  select coalesce(array_agg(distinct x), '{}') into ids from partido_quinteto q, unnest(q.jugadores) x where q.partido_id = p_partido;
  if cardinality(ids) = 0 then return; end if;
  perform _control_volumen(cardinality(ids));
  return query select q.id, q.parte, q.jugadores,
      (select array_agg(case when puede_ver_jugador(x) then (select j.nombre || ' ' || j.apellidos from jugador j where j.id = x) end order by x) from unnest(q.jugadores) x),
      q.segundos, q.goles_favor, q.goles_contra
    from partido_quinteto q where q.partido_id = p_partido order by q.parte, q.registrado_en;
  insert into acceso (usuario_id, jugador_id, ambito) select auth.uid(), i, 'estadisticas' from unnest(ids) i;
end $$;

-- Resumen por quinteto (mismos cinco jugadores) en un periodo. Sin orden de «mejor»: se ordena por tiempo en pista.
create function resumen_quintetos(p_seleccion text, p_desde date default null, p_hasta date default null)
returns table (jugadores uuid[], nombres text[], partidos int, segundos int, goles_favor int, goles_contra int)
language plpgsql security definer set search_path = public as $$
declare ids uuid[];
begin
  if not acceso_datos_menores() or not ve_seleccion(p_seleccion) then return; end if;
  select coalesce(array_agg(distinct x), '{}') into ids from partido_quinteto q join partido p on p.id = q.partido_id, unnest(q.jugadores) x
   where p.seleccion_id = p_seleccion and (p_desde is null or p.fecha >= p_desde) and (p_hasta is null or p.fecha <= p_hasta);
  if cardinality(ids) = 0 then return; end if;
  perform _control_volumen(cardinality(ids));
  return query select q.jugadores,
      (select array_agg(case when puede_ver_jugador(x) then (select j.nombre || ' ' || j.apellidos from jugador j where j.id = x) end order by x) from unnest(q.jugadores) x),
      count(distinct q.partido_id)::int, sum(q.segundos)::int, sum(q.goles_favor)::int, sum(q.goles_contra)::int
    from partido_quinteto q join partido p on p.id = q.partido_id
   where p.seleccion_id = p_seleccion and (p_desde is null or p.fecha >= p_desde) and (p_hasta is null or p.fecha <= p_hasta)
   group by q.jugadores order by sum(q.segundos) desc, q.jugadores;
  insert into acceso (usuario_id, jugador_id, ambito) select auth.uid(), i, 'estadisticas' from unnest(ids) i;
end $$;

-- ============ 5. Porteros ============
alter table partido
  add column pjug_goles_favor int check (pjug_goles_favor >= 0),      -- goles a favor jugando con portero-jugador (equipo)
  add column pjug_goles_contra int check (pjug_goles_contra >= 0),    -- goles en contra mientras se jugaba con portero-jugador (incluye puerta vacía)
  add column pjug_perdidas int check (pjug_perdidas >= 0);            -- pérdidas de balón en esa situación

create table portero_trabajo (
  id uuid primary key default gen_random_uuid(),
  jugador_id uuid not null references jugador,
  seleccion_id text not null references seleccion,
  fecha date not null default current_date,
  contenido_id uuid not null references contenido_metodologico,
  sesion_id uuid references sesion on delete set null,
  minutos int check (minutos between 1 and 300),
  nota text check (length(nota) <= 300),
  registrado_por uuid not null default auth.uid() references perfil,
  registrado_en timestamptz not null default now()
);
create index portero_trabajo_idx on portero_trabajo (jugador_id, fecha desc);
create function portero_trabajo_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(to_jsonb(new)::text) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if not coalesce((select porta from jugador where id = new.jugador_id), false) then raise exception 'el trabajo de portero solo se registra para jugadores marcados como porteros'; end if;
  if not exists (select 1 from contenido_metodologico c where c.id = new.contenido_id and c.codigo like 'POR.%') then raise exception 'el contenido debe ser del currículo de porteros (POR.*)'; end if;
  if not exists (select 1 from pertenencia p where p.jugador_id = new.jugador_id and p.seleccion_id = new.seleccion_id and p.hasta is null) then raise exception 'el portero no pertenece ahora a esa selección'; end if;
  if new.sesion_id is not null and not exists (select 1 from sesion s where s.id = new.sesion_id and s.seleccion_id = new.seleccion_id) then raise exception 'la sesión debe ser de la misma selección'; end if;
  return new;
end $$;
create trigger portero_trabajo_reglas_t before insert or update on portero_trabajo for each row execute function portero_trabajo_reglas();
alter table portero_trabajo enable row level security;
create policy pt_edit on portero_trabajo for all
  using (en_seleccion(seleccion_id, 'sesiones:editar') and puede_ver_jugador(jugador_id))
  with check (en_seleccion(seleccion_id, 'sesiones:editar') and puede_ver_jugador(jugador_id) and registrado_por = auth.uid());
revoke all on portero_trabajo from authenticated, anon;
grant select (id, seleccion_id) on portero_trabajo to authenticated;               -- el contenido solo sale por leer_trabajo_portero()
grant insert (jugador_id, seleccion_id, fecha, contenido_id, sesion_id, minutos, nota) on portero_trabajo to authenticated;
grant update (fecha, contenido_id, minutos, nota) on portero_trabajo to authenticated;
grant delete on portero_trabajo to authenticated;

create function leer_trabajo_portero(jid uuid)
returns table (id uuid, fecha date, seleccion_id text, codigo text, contenido text, minutos int, nota text, sesion_id uuid)
language plpgsql security definer set search_path = public as $$
begin
  if not puede_ver_jugador(jid) then return; end if;
  perform _control_volumen(1, jid, 'estadisticas');
  return query select t.id, t.fecha, t.seleccion_id, c.codigo, c.titulo, t.minutos, t.nota, t.sesion_id
                 from portero_trabajo t join contenido_metodologico c on c.id = t.contenido_id
                where t.jugador_id = jid and ve_seleccion(t.seleccion_id) order by t.fecha desc, t.registrado_en desc;
  if found then perform _log_acceso(jid, 'estadisticas'); end if;
end $$;

-- ============ 6. Clips de vídeo (referencias) ============
create table clip_video (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text not null references seleccion,
  partido_id uuid references partido on delete set null,
  titulo text not null check (length(trim(titulo)) between 3 and 120),
  url text not null check (length(url) <= 2048 and url ~* '^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?(/[^[:space:]<>"''\\]*)?$'),
  inicio_seg int not null check (inicio_seg between 0 and 86400),
  fin_seg int check (fin_seg is null or (fin_seg > inicio_seg and fin_seg <= 86400)),
  jugador_id uuid references jugador,
  concepto_id uuid references concepto,
  autorizado boolean not null check (autorizado),     -- declaración: hay autorización para usar ese vídeo (revisión RGPD de imagen de menores pendiente)
  nota text check (length(nota) <= 300),
  registrado_por uuid not null default auth.uid() references perfil,
  registrado_en timestamptz not null default now()
);
create function clip_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(new.titulo || ' ' || coalesce(new.nota, '')) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if new.partido_id is not null and not exists (select 1 from partido p where p.id = new.partido_id and p.seleccion_id = new.seleccion_id) then raise exception 'el partido debe ser de la misma selección'; end if;
  if new.jugador_id is not null and not puede_ver_jugador(new.jugador_id) then raise exception 'sin permiso sobre ese jugador'; end if;
  return new;
end $$;
create trigger clip_reglas_t before insert or update on clip_video for each row execute function clip_reglas();
alter table clip_video enable row level security;
create policy clip_ver on clip_video for select using (acceso_datos_menores() and ve_seleccion(seleccion_id) and (jugador_id is null or puede_ver_jugador(jugador_id)));
create policy clip_alta on clip_video for insert with check (acceso_datos_menores() and registrado_por = auth.uid() and (en_seleccion(seleccion_id, 'sesiones:editar') or en_seleccion(seleccion_id, 'partidos:editar')));
create policy clip_mod on clip_video for update using (en_seleccion(seleccion_id, 'sesiones:editar') or en_seleccion(seleccion_id, 'partidos:editar'))
  with check (en_seleccion(seleccion_id, 'sesiones:editar') or en_seleccion(seleccion_id, 'partidos:editar'));
create policy clip_baja on clip_video for delete using (en_seleccion(seleccion_id, 'sesiones:editar') or en_seleccion(seleccion_id, 'partidos:editar'));
revoke all on clip_video from authenticated, anon;
grant select on clip_video to authenticated;
grant insert (seleccion_id, partido_id, titulo, url, inicio_seg, fin_seg, jugador_id, concepto_id, autorizado, nota) on clip_video to authenticated;
grant update (titulo, url, inicio_seg, fin_seg, concepto_id, nota) on clip_video to authenticated;
grant delete on clip_video to authenticated;

-- ============ 7. Feedback individual (solo cuerpo técnico) ============
create table feedback_jugador (
  id uuid primary key default gen_random_uuid(),
  jugador_id uuid not null references jugador,
  seleccion_id text not null references seleccion,
  temporada_id text not null references temporada,
  fecha date not null default current_date,
  contexto text not null default 'otro' check (contexto in ('sesion','partido','concentracion','otro')),
  fortaleza text check (length(fortaleza) <= 300),
  mejora_1 text not null check (length(trim(mejora_1)) between 3 and 300),
  mejora_2 text check (length(mejora_2) <= 300),
  mejora_3 text check (length(mejora_3) <= 300),
  estado text not null default 'borrador' check (estado in ('borrador','cerrado')),
  autor_id uuid not null default auth.uid() references perfil,
  creado_en timestamptz not null default now(),
  cerrado_en timestamptz
);
create index feedback_jugador_idx on feedback_jugador (jugador_id, fecha desc);
create function feedback_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(to_jsonb(new)::text) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if tg_op = 'INSERT' then
    if not exists (select 1 from pertenencia p where p.jugador_id = new.jugador_id and p.seleccion_id = new.seleccion_id and p.hasta is null) then raise exception 'el jugador no pertenece ahora a esa selección'; end if;
    if current_user in ('authenticated','anon') then new.estado := 'borrador'; new.cerrado_en := null; new.autor_id := auth.uid(); end if;
  end if;
  return new;
end $$;
create trigger feedback_reglas_t before insert or update on feedback_jugador for each row execute function feedback_reglas();
alter table feedback_jugador enable row level security;
create policy fb_ver on feedback_jugador for select using (acceso_datos_menores() and (autor_id = auth.uid() or (estado = 'cerrado' and puede_ver_jugador(jugador_id))));
create policy fb_alta on feedback_jugador for insert with check (puede_informar_jugador(jugador_id) and autor_id = auth.uid());
create policy fb_mod on feedback_jugador for update using (autor_id = auth.uid() and estado = 'borrador') with check (autor_id = auth.uid() and estado = 'borrador');
create policy fb_baja on feedback_jugador for delete using (autor_id = auth.uid() and estado = 'borrador');
create function cerrar_feedback_jugador(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare f feedback_jugador;
begin
  select * into f from feedback_jugador where id = p_id;
  if not found or f.autor_id <> auth.uid() or not acceso_datos_menores() then raise exception 'sin permiso para cerrar este feedback'; end if;
  if f.estado <> 'borrador' then raise exception 'el feedback ya está cerrado'; end if;
  update feedback_jugador set estado = 'cerrado', cerrado_en = now() where id = p_id;
end $$;
revoke all on feedback_jugador from authenticated, anon;
grant select on feedback_jugador to authenticated;
grant insert (jugador_id, seleccion_id, temporada_id, fecha, contexto, fortaleza, mejora_1, mejora_2, mejora_3) on feedback_jugador to authenticated;
grant update (fecha, contexto, fortaleza, mejora_1, mejora_2, mejora_3) on feedback_jugador to authenticated;
grant delete on feedback_jugador to authenticated;

-- ============ Funciones: solo usuarios autenticados ============
revoke execute on function minutos_previstos_sello, puede_editar_sesion, tg_texto_sin_salud, trabajo_real_conceptos, minutos_concentracion, quinteto_reglas, leer_quintetos, resumen_quintetos,
  portero_trabajo_reglas, leer_trabajo_portero, clip_reglas, feedback_reglas, cerrar_feedback_jugador from public, anon;
grant execute on function puede_editar_sesion, trabajo_real_conceptos, minutos_concentracion, leer_quintetos, resumen_quintetos, leer_trabajo_portero, cerrar_feedback_jugador to authenticated;
