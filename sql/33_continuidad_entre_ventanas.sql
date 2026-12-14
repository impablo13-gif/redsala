-- RedSala · continuidad entre ventanas y red de seguimiento (v0.1). Probado en local (PGlite); NO en Supabase real.
-- Pensado para quien dirige una selección a distancia casi todo el año y tiene pocas ventanas de trabajo juntos (concentraciones y torneos).
-- 1) Qué elementos del modelo se planifican en cada concentración, y qué se trabajó de verdad (según el registro de sus sesiones).
-- 2) Agenda de observación: quién ve a quién, cuándo y dónde (un jugador, un responsable del cuerpo técnico, una fecha).
-- 3) Tareas y acuerdos del cuerpo técnico con responsable y fecha de vencimiento.
-- 4) Cambios de club de los jugadores (historial) y «fuente» de cada observación (presencial, vídeo, otra).
-- 5) Seguimiento «desde la última vez», minutos acumulados en un campeonato y comprobaciones de calidad de la red de seguimiento.
-- Todo son HECHOS registrados por el cuerpo técnico: no hay puntuaciones ni clasificaciones automáticas. Sin datos de salud.

-- ============ 1. Contenidos planificados por ventana ============
create table concentracion_elemento (
  concentracion_id uuid not null references concentracion on delete cascade,
  elemento_id uuid not null references modelo_elemento on delete cascade,
  registrado_por uuid not null default auth.uid() references perfil,
  primary key (concentracion_id, elemento_id)
);
create function concentracion_elemento_reglas() returns trigger language plpgsql security definer set search_path = public as $$
declare c concentracion; m modelo_juego; e modelo_elemento;
begin
  select * into c from concentracion where id = new.concentracion_id;
  select * into e from modelo_elemento where id = new.elemento_id;
  select * into m from modelo_juego where id = e.modelo_id;
  if e.tipo not in ('principio','subprincipio','sistema') then raise exception 'solo se planifican principios, subprincipios y sistemas'; end if;
  if m.seleccion_id is distinct from c.seleccion_id then raise exception 'el elemento debe ser del modelo de la misma selección'; end if;
  if m.estado = 'archivado' then raise exception 'el elemento pertenece a una versión archivada del modelo'; end if;
  if c.estado in ('finalizada','cancelada') then raise exception 'la concentración está cerrada'; end if;
  return new;
end $$;
create trigger concentracion_elemento_t before insert on concentracion_elemento for each row execute function concentracion_elemento_reglas();
alter table concentracion_elemento enable row level security;
create policy cel_ver on concentracion_elemento for select using (puede_ver_concentracion(concentracion_id));
create policy cel_alta on concentracion_elemento for insert with check (puede_editar_concentracion(concentracion_id) and registrado_por = auth.uid());
create policy cel_baja on concentracion_elemento for delete using (puede_editar_concentracion(concentracion_id));
revoke all on concentracion_elemento from authenticated, anon;
grant select on concentracion_elemento to authenticated;
grant insert (concentracion_id, elemento_id) on concentracion_elemento to authenticated;
grant delete on concentracion_elemento to authenticated;

-- Matriz elemento × ventana. Modelo: el publicado de la selección y temporada; si no hay, el borrador. «trabajado» = alguna sesión enlazada a esa
-- concentración tiene una tarea ligada al elemento que se registró como hecha o modificada (no omitida).
create function reparto_ventanas(p_seleccion text, p_temporada text)
returns table (elemento_id uuid, elemento text, tipo text, momento text, concentracion_id uuid, ventana text, inicio date, estado text, planificado boolean, trabajado boolean)
language plpgsql stable security definer set search_path = public as $$
declare mid uuid;
begin
  if not acceso_datos_menores() or not ve_seleccion(p_seleccion) then return; end if;
  select m.id into mid from modelo_juego m where m.seleccion_id = p_seleccion and m.temporada_id = p_temporada and m.estado <> 'archivado'
   order by (m.estado = 'publicado') desc, m.version desc limit 1;
  if mid is null then return; end if;
  return query
    select e.id, e.titulo, e.tipo, e.momento, c.id, c.titulo, c.inicio, c.estado,
           exists (select 1 from concentracion_elemento ce where ce.concentracion_id = c.id and ce.elemento_id = e.id),
           exists (select 1 from concentracion_actividad a join sesion_tarea_registro r on r.sesion_id = a.sesion_id and r.estado in ('hecha','modificada')
                     join modelo_elemento_tarea t on t.tarea_id = r.tarea_id where a.concentracion_id = c.id and t.elemento_id = e.id)
      from modelo_elemento e cross join concentracion c
     where e.modelo_id = mid and e.tipo in ('principio','subprincipio','sistema')
       and c.seleccion_id = p_seleccion and c.temporada_id = p_temporada and c.estado <> 'cancelada'
     order by e.momento, e.orden, e.titulo, c.inicio;
end $$;

-- ============ 2. Agenda de observación ============
create table agenda_observacion (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text not null references seleccion,
  jugador_id uuid not null references jugador,
  fecha date not null,
  lugar text check (length(lugar) <= 160),
  competicion text check (length(competicion) <= 100),
  responsable_id uuid not null default auth.uid() references perfil,
  estado text not null default 'pendiente' check (estado in ('pendiente','hecha','cancelada')),
  nota text check (length(nota) <= 300),
  creado_por uuid not null default auth.uid() references perfil,
  creado_en timestamptz not null default now(),
  resuelta_en timestamptz
);
create index agenda_observacion_idx on agenda_observacion (seleccion_id, fecha);
create function agenda_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(to_jsonb(new)::text) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if tg_op = 'INSERT' then
    if current_user in ('authenticated','anon') then new.estado := 'pendiente'; new.resuelta_en := null; new.creado_por := auth.uid(); end if;
    if not exists (select 1 from pertenencia p where p.jugador_id = new.jugador_id and p.seleccion_id = new.seleccion_id and p.hasta is null) then
      raise exception 'el jugador no pertenece ahora a esa selección';
    end if;
  else
    if old.estado <> 'pendiente' then raise exception 'una observación hecha o cancelada no se modifica'; end if;
    new.jugador_id := old.jugador_id; new.seleccion_id := old.seleccion_id;
    if new.estado <> 'pendiente' then new.resuelta_en := now(); end if;
  end if;
  if not exists (select 1 from miembro m where m.usuario_id = new.responsable_id and m.seleccion_id = new.seleccion_id) and not exists (select 1 from perfil p where p.id = new.responsable_id and p.es_admin) then
    raise exception 'el responsable debe ser del cuerpo técnico de la selección';
  end if;
  return new;
end $$;
create trigger agenda_reglas_t before insert or update on agenda_observacion for each row execute function agenda_reglas();
alter table agenda_observacion enable row level security;
create policy ago_ver on agenda_observacion for select using (acceso_datos_menores() and ve_seleccion(seleccion_id) and puede_ver_jugador(jugador_id));
create policy ago_alta on agenda_observacion for insert with check (en_seleccion(seleccion_id, 'jugadores:editar') and puede_ver_jugador(jugador_id) and creado_por = auth.uid());
create policy ago_mod on agenda_observacion for update using (en_seleccion(seleccion_id, 'jugadores:editar')) with check (en_seleccion(seleccion_id, 'jugadores:editar'));
revoke all on agenda_observacion from authenticated, anon;
grant select on agenda_observacion to authenticated;
grant insert (seleccion_id, jugador_id, fecha, lugar, competicion, responsable_id, nota) on agenda_observacion to authenticated;
grant update (fecha, lugar, competicion, responsable_id, estado, nota) on agenda_observacion to authenticated;

-- ============ 3. Tareas y acuerdos del cuerpo técnico ============
create table acuerdo_staff (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text not null references seleccion,
  titulo text not null check (length(trim(titulo)) between 3 and 160),
  detalle text check (length(detalle) <= 600),
  responsable_id uuid not null references perfil,
  vence date,
  origen text check (length(origen) <= 120),            -- p. ej. «reunión del 12-11»
  estado text not null default 'pendiente' check (estado in ('pendiente','en_curso','hecho','descartado')),
  creado_por uuid not null default auth.uid() references perfil,
  creado_en timestamptz not null default now(),
  cerrado_en timestamptz
);
create index acuerdo_staff_idx on acuerdo_staff (seleccion_id, estado, vence);
create function acuerdo_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(to_jsonb(new)::text) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if not exists (select 1 from miembro m where m.usuario_id = new.responsable_id and m.seleccion_id = new.seleccion_id) then
    raise exception 'el responsable debe ser del cuerpo técnico de la selección';
  end if;
  if tg_op = 'INSERT' then
    if current_user in ('authenticated','anon') then new.estado := 'pendiente'; new.cerrado_en := null; new.creado_por := auth.uid(); end if;
  else
    if old.estado in ('hecho','descartado') then raise exception 'un acuerdo cerrado no se reabre ni se modifica'; end if;
    new.seleccion_id := old.seleccion_id;
    if new.estado in ('hecho','descartado') then new.cerrado_en := now(); end if;
  end if;
  return new;
end $$;
create trigger acuerdo_reglas_t before insert or update on acuerdo_staff for each row execute function acuerdo_reglas();
alter table acuerdo_staff enable row level security;
create policy acu_ver on acuerdo_staff for select using (acceso_datos_menores() and ve_seleccion(seleccion_id));
create policy acu_alta on acuerdo_staff for insert with check (en_seleccion(seleccion_id) and creado_por = auth.uid());
create policy acu_mod on acuerdo_staff for update using (activo() and (creado_por = auth.uid() or responsable_id = auth.uid() or en_seleccion(seleccion_id, 'calendario:editar')))
  with check (activo() and (creado_por = auth.uid() or responsable_id = auth.uid() or en_seleccion(seleccion_id, 'calendario:editar')));
revoke all on acuerdo_staff from authenticated, anon;
grant select on acuerdo_staff to authenticated;
grant insert (seleccion_id, titulo, detalle, responsable_id, vence, origen) on acuerdo_staff to authenticated;
grant update (titulo, detalle, responsable_id, vence, origen, estado) on acuerdo_staff to authenticated;

-- ============ 4. Cambios de club y fuente de la observación ============
create table jugador_club_cambio (
  id uuid primary key default gen_random_uuid(),
  jugador_id uuid not null references jugador,
  club_anterior text, club_nuevo text,
  cambiado_en timestamptz not null default now(),
  registrado_por uuid references perfil
);
create index jugador_club_cambio_idx on jugador_club_cambio (jugador_id, cambiado_en desc);
create function jugador_club_registrar() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into jugador_club_cambio (jugador_id, club_anterior, club_nuevo, registrado_por) values (new.id, old.club_actual, new.club_actual, auth.uid());
  return new;
end $$;
create trigger jugador_club_t after update of club_actual on jugador for each row when (old.club_actual is distinct from new.club_actual) execute function jugador_club_registrar();
alter table jugador_club_cambio enable row level security;
create policy jcc_ver on jugador_club_cambio for select using (puede_ver_jugador(jugador_id));
revoke all on jugador_club_cambio from authenticated, anon;
grant select on jugador_club_cambio to authenticated;                 -- solo lo escribe el trigger

alter table observacion_jugador add column fuente text check (fuente in ('presencial','video','otra'));
grant insert (fuente) on observacion_jugador to authenticated;

-- ============ 5. Lecturas ============
-- Seguimiento «desde la última vez»: por cada jugador con pertenencia vigente, observaciones posteriores a p_desde, la última observación y cambios de club.
-- Solo recuentos y fechas (los nombres se obtienen por el listado habitual, con su registro). Se ejecuta con los permisos de quien consulta.
create function seguimiento_desde(p_seleccion text, p_desde date)
returns table (jugador_id uuid, observaciones int, ultima date, cambios_club int)
language sql stable as $$
  select p.jugador_id,
         (select count(*)::int from observacion_jugador o where o.jugador_id = p.jugador_id and o.fecha > p_desde),
         (select max(o.fecha) from observacion_jugador o where o.jugador_id = p.jugador_id),
         (select count(*)::int from jugador_club_cambio c where c.jugador_id = p.jugador_id and c.cambiado_en::date > p_desde)
    from pertenencia p where p.seleccion_id = p_seleccion and p.hasta is null $$;

-- Minutos acumulados por jugador en los partidos JUGADOS de un campeonato (suma de los minutos registrados). NULL = ninguno registrado.
create function minutos_campeonato(p_camp uuid)
returns table (jugador_id uuid, nombre text, minutos int, partidos_con_minutos int, partidos_jugados int)
language plpgsql security definer set search_path = public as $$
declare ids uuid[]; npart int;
begin
  if not acceso_datos_menores() then return; end if;
  select count(*)::int into npart from partido p where p.campeonato_id = p_camp and p.estado = 'jugado' and ve_seleccion(p.seleccion_id);
  select coalesce(array_agg(distinct pj.jugador_id), '{}') into ids from partido_jugador pj join partido p on p.id = pj.partido_id
   where p.campeonato_id = p_camp and p.estado = 'jugado' and ve_seleccion(p.seleccion_id) and puede_ver_jugador(pj.jugador_id);
  if cardinality(ids) = 0 then return; end if;
  perform _control_volumen(cardinality(ids));
  return query
    select j.id, j.nombre || ' ' || j.apellidos,
           (select sum(pj.minutos)::int from partido_jugador pj join partido p on p.id = pj.partido_id where pj.jugador_id = j.id and p.campeonato_id = p_camp and p.estado = 'jugado'),
           (select count(pj.minutos)::int from partido_jugador pj join partido p on p.id = pj.partido_id where pj.jugador_id = j.id and p.campeonato_id = p_camp and p.estado = 'jugado'),
           npart
      from jugador j where j.id = any(ids) order by j.apellidos, j.nombre;
  insert into acceso (usuario_id, jugador_id, ambito) select auth.uid(), i, 'estadisticas' from unnest(ids) i;
end $$;

-- Comprobaciones de calidad de la red de seguimiento de una selección: hechos objetivos, una fila por problema y jugador.
create function calidad_red(p_seleccion text)
returns table (problema text, jugador_id uuid)
language plpgsql security definer set search_path = public as $$
declare ids uuid[];
begin
  if not acceso_datos_menores() or not ve_seleccion(p_seleccion) then return; end if;
  select coalesce(array_agg(p.jugador_id), '{}') into ids from pertenencia p where p.seleccion_id = p_seleccion and p.hasta is null and puede_ver_jugador(p.jugador_id);
  if cardinality(ids) = 0 then return; end if;
  perform _control_volumen(cardinality(ids));
  perform _log_listado(cardinality(ids));
  return query
    select 'sin_ficha', i from unnest(ids) i where not exists (select 1 from scouting_jugador s where s.jugador_id = i)
    union all select 'sin_observacion', i from unnest(ids) i where not exists (select 1 from observacion_jugador o where o.jugador_id = i)
    union all select 'sin_responsable', s.jugador_id from scouting_jugador s where s.jugador_id = any(ids) and s.responsable_id is null
    union all select 'proxima_vencida', s.jugador_id from scouting_jugador s where s.jugador_id = any(ids) and s.proxima_observacion < current_date
    union all select 'sin_territorio', j.id from jugador j where j.id = any(ids) and coalesce(trim(j.comunidad_autonoma), '') = '' and coalesce(trim(j.provincia), '') = ''
    union all select 'posible_duplicado', j.id from jugador j where j.id = any(ids) and exists (
      select 1 from jugador k where k.id <> j.id and k.nacimiento = j.nacimiento and lower(trim(k.nombre)) = lower(trim(j.nombre)) and lower(trim(k.apellidos)) = lower(trim(j.apellidos)));
end $$;

-- Categoría lógica = la que marca la EDAD: la selección de su rama de menor edad cuyo año de nacimiento mínimo admite al jugador. Un jugador con edad de U-15
-- que está en la U-18 sigue teniendo como categoría lógica la U-15: juega POR ENCIMA de su edad. Es un hecho informativo, no un error ni un cambio de selección.
create function juega_por_encima(p_seleccion text, p_temporada text)
returns table (jugador_id uuid, categoria_logica text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not acceso_datos_menores() or not ve_seleccion(p_seleccion) then return; end if;
  return query
    select x.jid, x.cat from (
      select p.jugador_id as jid,
             (select s2.id from seleccion s2 join seleccion s1 on s1.id = p_seleccion
               where s2.rama = s1.rama and s2.orden <= s1.orden
                 and extract(year from j.nacimiento)::int >= coalesce((select l.anio from anio_limite_edad(s2.id, p_temporada) l limit 1), 0)
               order by s2.orden limit 1) as cat
        from pertenencia p join jugador j on j.id = p.jugador_id
       where p.seleccion_id = p_seleccion and p.hasta is null and puede_ver_jugador(p.jugador_id)) x
     where x.cat is not null and x.cat <> p_seleccion;
end $$;

-- ============ 6. Derechos de los titulares: supresión y exportación completas ============
-- Corrección de un defecto anterior: _aplicar_supresiones (migración 07) y exportar_jugador (06) no se habían ampliado con las tablas creadas después
-- (seguimiento, scouting, observaciones, estadísticas, informes, dorsales, etc.): borrar un jugador con esos datos fallaba por clave ajena y la exportación
-- quedaba incompleta. Ahora cubren TODAS las tablas con datos de un jugador; una prueba comprueba que ninguna tabla nueva con clave ajena a jugador se olvide.
create or replace function _aplicar_supresiones() returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; s record;
begin
  for s in select * from supresion order by en loop
    if s.tipo = 'jugador_seudonimizar' then
      update jugador set nombre = '[seudonimizado]', apellidos = '[seudonimizado]', nacimiento = date_trunc('year', nacimiento)::date,
             club_actual = null, localidad = null, perfil_juego = null, demarcacion_principal = null, demarcaciones_sec = null, pierna = null,
             anonimizado_en = coalesce(anonimizado_en, now())
        where id = s.jugador_id;
      update evaluacion set observacion = null, evidencia_url = null, aspectos_mejora = null, proximo_objetivo = null where jugador_id = s.jugador_id;
      delete from convocado_nota where jugador_id = s.jugador_id;
      update lista_jugador set club = '[suprimido]', club_matriz = null, club_nivel = null where jugador_id = s.jugador_id;
      update consentimiento set evidencia_ref = '[suprimida]' where jugador_id = s.jugador_id;          -- se conserva la constancia, no la referencia al original
      alter table scouting_jugador disable trigger scouting_marca_t;
      update scouting_jugador set perfil_jugador = null, potencial_observado = null, fortalezas = null, aspectos_mejora = null, recomendaciones = null, detectado_por = null where jugador_id = s.jugador_id;
      alter table scouting_jugador enable trigger scouting_marca_t;
      update observacion_jugador set nota = null, club_observado = null, contexto = '[suprimido]' where jugador_id = s.jugador_id;
      update seguimiento set nota = null where jugador_id = s.jugador_id;
      update informe_jugador set titulo = '[suprimido]', contexto = null, fuente = null, evidencias = null, observaciones = null, conclusiones = null where jugador_id = s.jugador_id;
      update informe set titulo = '[suprimido]', secciones = '[]'::jsonb where jugador_id = s.jugador_id;
      update feedback_jugador set fortaleza = null, mejora_1 = '[suprimido]', mejora_2 = null, mejora_3 = null where jugador_id = s.jugador_id;
      alter table portero_trabajo disable trigger portero_trabajo_reglas_t;
      update portero_trabajo set nota = null where jugador_id = s.jugador_id;
      alter table portero_trabajo enable trigger portero_trabajo_reglas_t;
      update clip_video set titulo = '[suprimido]', nota = null, jugador_id = null where jugador_id = s.jugador_id;
      update jugador_club_cambio set club_anterior = null, club_nuevo = null where jugador_id = s.jugador_id;      -- después del update de jugador, que genera una fila
      delete from agenda_observacion where jugador_id = s.jugador_id;
      delete from seguimiento_personal where jugador_id = s.jugador_id;
    elsif s.tipo = 'jugador_borrar' then
      delete from lista_jugador where jugador_id = s.jugador_id;
      delete from convocado where jugador_id = s.jugador_id;
      delete from convocatoria_cambio where jugador_id = s.jugador_id;
      delete from convocado_nota where jugador_id = s.jugador_id;
      delete from evaluacion where jugador_id = s.jugador_id;
      delete from consentimiento where jugador_id = s.jugador_id;
      delete from seguimiento_personal where jugador_id = s.jugador_id;
      delete from seguimiento where jugador_id = s.jugador_id;
      delete from observacion_jugador where jugador_id = s.jugador_id;
      delete from scouting_jugador where jugador_id = s.jugador_id;
      delete from informe_jugador where jugador_id = s.jugador_id;
      delete from informe where jugador_id = s.jugador_id;
      delete from feedback_jugador where jugador_id = s.jugador_id;
      delete from portero_trabajo where jugador_id = s.jugador_id;
      delete from clip_video where jugador_id = s.jugador_id;
      delete from agenda_observacion where jugador_id = s.jugador_id;
      delete from minutos_previstos where jugador_id = s.jugador_id;
      delete from partido_quinteto where s.jugador_id = any(jugadores);
      delete from partido_jugador where jugador_id = s.jugador_id;
      delete from dorsal_jugador where jugador_id = s.jugador_id;
      delete from jugador_club_cambio where jugador_id = s.jugador_id;
      delete from pertenencia where jugador_id = s.jugador_id;
      delete from jugador where id = s.jugador_id;
    else
      update evaluacion set observacion = null, evidencia_url = null, aspectos_mejora = null, proximo_objetivo = null where id = s.evaluacion_id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function _aplicar_supresiones from public, anon, authenticated;

create or replace function exportar_jugador(jid uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if not compromiso_ok() then raise exception 'compromiso del personal no aceptado'; end if;
  if not exists (select 1 from jugador where id = jid) then raise exception 'jugador inexistente'; end if;
  r := jsonb_build_object(
    'jugador',       (select to_jsonb(j) from jugador j where j.id = jid),
    'pertenencias',  coalesce((select jsonb_agg(to_jsonb(p)) from pertenencia p where p.jugador_id = jid), '[]'),
    'evaluaciones',  coalesce((select jsonb_agg(to_jsonb(e)) from evaluacion e where e.jugador_id = jid), '[]'),
    'convocatorias', coalesce((select jsonb_agg(to_jsonb(c)) from convocado c where c.jugador_id = jid), '[]'),
    'notas_convocatoria', coalesce((select jsonb_agg(to_jsonb(n)) from convocado_nota n where n.jugador_id = jid), '[]'),
    'consentimientos', coalesce((select jsonb_agg(to_jsonb(c)) from consentimiento c where c.jugador_id = jid), '[]'),
    'listas',        coalesce((select jsonb_agg(to_jsonb(l)) from lista_jugador l where l.jugador_id = jid), '[]'),
    'seguimiento',   coalesce((select jsonb_agg(to_jsonb(x)) from seguimiento x where x.jugador_id = jid), '[]'),
    'ficha_scouting', (select to_jsonb(x) from scouting_jugador x where x.jugador_id = jid),
    'observaciones', coalesce((select jsonb_agg(to_jsonb(x)) from observacion_jugador x where x.jugador_id = jid), '[]'),
    'informes_jugador', coalesce((select jsonb_agg(to_jsonb(x)) from informe_jugador x where x.jugador_id = jid), '[]'),
    'informes',      coalesce((select jsonb_agg(to_jsonb(x)) from informe x where x.jugador_id = jid), '[]'),
    'estadisticas',  coalesce((select jsonb_agg(to_jsonb(x)) from partido_jugador x where x.jugador_id = jid), '[]'),
    'quintetos',     coalesce((select jsonb_agg(jsonb_build_object('partido_id', q.partido_id, 'parte', q.parte, 'segundos', q.segundos, 'goles_favor', q.goles_favor, 'goles_contra', q.goles_contra)) from partido_quinteto q where jid = any(q.jugadores)), '[]'),
    'dorsales',      coalesce((select jsonb_agg(to_jsonb(x)) from dorsal_jugador x where x.jugador_id = jid), '[]'),
    'feedback',      coalesce((select jsonb_agg(to_jsonb(x)) from feedback_jugador x where x.jugador_id = jid), '[]'),
    'trabajo_portero', coalesce((select jsonb_agg(to_jsonb(x)) from portero_trabajo x where x.jugador_id = jid), '[]'),
    'clips',         coalesce((select jsonb_agg(to_jsonb(x)) from clip_video x where x.jugador_id = jid), '[]'),
    'agenda_observacion', coalesce((select jsonb_agg(to_jsonb(x)) from agenda_observacion x where x.jugador_id = jid), '[]'),
    'minutos_previstos', coalesce((select jsonb_agg(to_jsonb(x)) from minutos_previstos x where x.jugador_id = jid), '[]'),
    'cambios_club',  coalesce((select jsonb_agg(to_jsonb(x)) from jugador_club_cambio x where x.jugador_id = jid), '[]'));
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'EXPORTAR', 'jugador', jid::text, '{}');
  perform _log_acceso(jid, 'exportacion');
  return r;
end $$;

-- ============ Funciones: solo usuarios autenticados ============
revoke execute on function concentracion_elemento_reglas, agenda_reglas, acuerdo_reglas, jugador_club_registrar, reparto_ventanas, seguimiento_desde, minutos_campeonato, calidad_red, juega_por_encima from public, anon;
grant execute on function reparto_ventanas, seguimiento_desde, minutos_campeonato, calidad_red, juega_por_encima to authenticated;
