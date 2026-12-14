-- RedSala · secciones de fútbol sala: partidos y estadísticas, rivales y scouting, informes, ABP (catálogo vacío para el grupo de trabajo),
-- porteros e importación de calendarios · v0.9. Probado en local (PGlite); NO en Supabase real.
-- Principios: los datos sobre menores se leen solo por funciones que dejan registro; todo pasa por la puerta del compromiso y la MFA;
-- el texto libre tiene límites y bloqueo de términos de salud; no se guardan datos personales de jugadores RIVALES (también son menores).

-- ============ Permisos nuevos y ámbitos de registro ============
create or replace function catalogo_permisos() returns text[] language sql immutable as
  $$ select array['jugadores:editar','evaluar','evaluar:ver','calendario:editar','convocar','sesiones:editar','partidos:editar','informes:editar','abp:editar','mdj:editar'] $$;
alter table acceso drop constraint acceso_ambito_check;
alter table acceso add constraint acceso_ambito_check check (ambito in ('ficha','evaluaciones','exportacion','consulta_registro','listado','estadisticas','informes'));

-- El freno de lecturas y las alertas pasan a contar también estadísticas e informes.
create or replace function _control_volumen(p_n int, jid uuid default null, p_ambito text default null) returns void language plpgsql security definer set search_path = public as $$
declare usado int;
begin
  if jid is not null and exists (select 1 from acceso where usuario_id = auth.uid() and jugador_id = jid and ambito = p_ambito and en > now() - interval '15 minutes') then return; end if;
  select coalesce(sum(case when ambito = 'listado' then n else 1 end), 0) into usado
    from acceso where usuario_id = auth.uid() and en > now() - interval '1 hour' and ambito in ('ficha','evaluaciones','listado','estadisticas','informes');
  if usado + p_n > limite_lecturas_hora() then raise exception 'límite de lecturas por hora alcanzado'; end if;
end $$;
revoke execute on function _control_volumen from public, anon, authenticated;
create or replace function anomalias_acceso(p_horas int default 24, p_umbral int default 50)
returns table (usuario_id uuid, usuario text, jugadores_distintos bigint, listado_maximo int)
language plpgsql security definer set search_path = public as $$
begin
  if not (es_admin() or es_auditor()) then raise exception 'solo administración o auditoría'; end if;
  if not compromiso_ok() then raise exception 'compromiso del personal no aceptado'; end if;
  perform _log_acceso(null, 'consulta_registro');
  return query
    select a.usuario_id, p.nombre, count(distinct a.jugador_id), max(a.n)
      from acceso a left join perfil p on p.id = a.usuario_id
     where a.en > now() - make_interval(hours => p_horas) and a.ambito in ('ficha','evaluaciones','exportacion','listado','estadisticas','informes')
     group by a.usuario_id, p.nombre
    having count(distinct a.jugador_id) >= p_umbral or coalesce(max(a.n), 0) >= p_umbral
     order by 3 desc;
end $$;
grant execute on function anomalias_acceso to authenticated;
revoke execute on function anomalias_acceso from public, anon;

-- ============ Ayudas ============
-- Personal (con un permiso concreto o seleccionador de alguna selección) que ha pasado la puerta del compromiso/MFA.
create function personal_con(perm text) returns boolean language sql stable security definer set search_path = public as $$
  select acceso_datos_menores() and exists (select 1 from miembro m join perfil p on p.id = m.usuario_id
    where m.usuario_id = auth.uid() and p.activo and (perm is null or perm = any(m.permisos) or perm = any(permisos_base_rol(m.rol_tecnico)))) $$;
create function es_personal() returns boolean language sql stable security definer set search_path = public as
  $$ select ve_global() or personal_con(null) $$;
-- Dorsales y números de jugadores rivales (menores): se rechazan en el texto de scouting. Heurística, no garantía.
create function texto_con_dorsal(t text) returns boolean language sql immutable as $$
  select coalesce(translate(lower(t), 'áéíóú', 'aeiou') ~ '(#\s*[0-9]{1,2}|\m(dorsal|dorsales|numero|nro)\s*[0-9]{1,2}\M)', false) $$;

-- ============ 1. Rivales y scouting (solo información COLECTIVA) ============
create table rival (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(trim(nombre)) between 2 and 80) unique,
  creado_por uuid references perfil default auth.uid(), creado_en timestamptz not null default now()
);

-- ============ 2. Partidos y estadísticas ============
create table partido (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid references evento, seleccion_id text not null references seleccion, temporada_id text not null references temporada,
  rival_id uuid references rival, competicion text check (length(competicion) <= 80), fecha date not null, local boolean,
  estado text not null default 'programado' check (estado in ('programado','jugado','suspendido')),
  goles_favor int check (goles_favor >= 0), goles_contra int check (goles_contra >= 0),
  resumen text check (length(resumen) <= 600),
  creado_por uuid references perfil default auth.uid(), creado_en timestamptz not null default now(),
  check (estado = 'jugado' or (goles_favor is null and goles_contra is null))
);
create table partido_jugador (
  partido_id uuid not null references partido on delete cascade, jugador_id uuid not null references jugador,
  titular boolean not null default false, minutos int check (minutos between 0 and 60),
  goles int not null default 0 check (goles >= 0), asistencias int not null default 0 check (asistencias >= 0),
  faltas int not null default 0 check (faltas >= 0), amarillas int not null default 0 check (amarillas >= 0), rojas int not null default 0 check (rojas >= 0),
  primary key (partido_id, jugador_id)
);
create table scouting_rival (
  id uuid primary key default gen_random_uuid(),
  rival_id uuid not null references rival, seleccion_id text not null references seleccion, partido_id uuid references partido,
  fecha date not null default current_date,
  sistema text check (sistema in ('2-2','3-1','4-0','otro')), defensa text check (defensa in ('individual','zonal','mixta','alternativa')),
  usa_portero_jugador boolean,
  abp_observadas text check (length(abp_observadas) <= 600), fortalezas text check (length(fortalezas) <= 500), debilidades text check (length(debilidades) <= 500),
  creado_por uuid references perfil default auth.uid(), creado_en timestamptz not null default now()
);

-- ============ 3. Informes ============
create table informe (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('individual','colectivo','partido','temporada')),
  seleccion_id text not null references seleccion, temporada_id text not null references temporada,
  jugador_id uuid references jugador, partido_id uuid references partido,
  titulo text not null default 'Informe' check (length(trim(titulo)) between 3 and 120),
  periodo_desde date, periodo_hasta date,
  secciones jsonb not null default '[]' check (jsonb_typeof(secciones) = 'array' and length(secciones::text) <= 20000),
  estado text not null default 'borrador' check (estado in ('borrador','cerrado')),
  autor_id uuid not null references perfil default auth.uid(), creado_en timestamptz not null default now(), cerrado_en timestamptz,
  check ((tipo = 'individual') = (jugador_id is not null)), check ((tipo = 'partido') = (partido_id is not null)),
  check (periodo_hasta is null or periodo_desde is null or periodo_hasta >= periodo_desde)
);

-- ============ 4. ABP: catálogo PREPARADO y vacío; el grupo de trabajo decide qué jugadas se incorporan ============
-- No se carga ninguna jugada. Las familias y los campos salen de 03_Modelo_ABP.md (v0.2, Nacional A/B): situaciones con lectura de la
-- defensa y funciones que ROTAN (sin especializar roles pronto). Flujo: propuesta (cualquiera con 'abp:editar') → decisión del grupo
-- (aprobada / retirada) registrada por coordinación o administración con la referencia al acta.
create table abp_jugada (
  id uuid primary key default gen_random_uuid(),
  familia text not null check (familia in ('saque_banda','esquina','falta','saque_centro','saque_porteria','portero_jugador','defensa_abp')),
  nombre text not null check (length(trim(nombre)) between 3 and 80),
  descripcion text check (length(descripcion) <= 1000),
  objetivo text check (objetivo in ('conservar','progresar','finalizar')),
  lectura_defensa text[] not null default '{}' check (lectura_defensa <@ array['individual','zonal','mixta','alternativa']),
  selecciones text[] not null default '{}' check (selecciones <@ array['u15','u17','u18','u19','u21','u15f','u17f','u18f','u19f','u21f']),   -- las categorías femeninas son las mismas (sufijo f)
  nivel text check (nivel in ('N1','N2','N3','N4','N5','N6')),
  funciones jsonb not null default '[]' check (jsonb_typeof(funciones) = 'array' and jsonb_array_length(funciones) <= 8 and length(funciones::text) <= 3000),
  video_url text check (video_url is null or (length(video_url) <= 2048 and video_url ~* '^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?(/[^[:space:]<>"''\\]*)?$')),
  video_sin_menores boolean not null default false,   -- quien lo añade confirma que NO aparecen menores identificables (o que hay consentimiento de imagen)
  variantes text check (length(variantes) <= 600), errores_previstos text check (length(errores_previstos) <= 600), correcciones text check (length(correcciones) <= 600),
  estado text not null default 'propuesta' check (estado in ('propuesta','aprobada','retirada')),
  propuesta_por uuid references perfil default auth.uid(), propuesta_en timestamptz not null default now(),
  decidida_por uuid references perfil, decidida_en timestamptz, acta_ref text check (length(acta_ref) <= 120),
  sustituye_a uuid references abp_jugada,
  check (video_url is null or video_sin_menores),
  check (estado = 'propuesta' or (decidida_por is not null and decidida_en is not null and coalesce(trim(acta_ref), '') <> ''))
);

-- ============ 5. Importación de calendarios ============
create table importacion_calendario (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text not null references seleccion, fuente text not null check (length(fuente) between 3 and 120),
  recibidos int not null, creados int not null, duplicados int not null,
  creado_por uuid references perfil default auth.uid(), creado_en timestamptz not null default now()
);

-- ============ Reglas de contenido (triggers) ============
create function partido_sin_salud() returns trigger language plpgsql as $$
begin if texto_sensible(new.resumen) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if; return new; end $$;
create trigger partido_texto_sensible before insert or update on partido for each row execute function partido_sin_salud();

create function scouting_reglas() returns trigger language plpgsql as $$
begin
  if texto_sensible(new.abp_observadas) or texto_sensible(new.fortalezas) or texto_sensible(new.debilidades) then
    raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if texto_con_dorsal(new.abp_observadas) or texto_con_dorsal(new.fortalezas) or texto_con_dorsal(new.debilidades) then
    raise exception 'no se registran dorsales ni números de jugadores rivales (son menores): describe al equipo, no a las personas'; end if;
  return new;
end $$;
create trigger scouting_texto_sensible before insert or update on scouting_rival for each row execute function scouting_reglas();

-- Informe: título automático si es individual (evita nombres en el título); secciones con forma y sin salud; cerrado = inmutable.
create function informe_reglas() returns trigger language plpgsql as $$
declare s jsonb;
begin
  if tg_op = 'UPDATE' and old.estado = 'cerrado' then raise exception 'un informe cerrado no se modifica'; end if;
  if new.tipo = 'individual' then new.titulo := 'Informe individual ' || new.temporada_id; end if;
  for s in select * from jsonb_array_elements(new.secciones) loop
    if jsonb_typeof(s) <> 'object' or coalesce(length(s ->> 'titulo'), 0) not between 1 and 80 or coalesce(length(s ->> 'texto'), 0) > 1500 then
      raise exception 'cada sección debe tener título (1–80 caracteres) y texto (hasta 1500)'; end if;
  end loop;
  if texto_sensible(new.titulo) or texto_sensible(new.secciones::text) then
    raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  return new;
end $$;
create trigger informe_texto_sensible before insert or update on informe for each row execute function informe_reglas();
create function informe_no_borrar_cerrado() returns trigger language plpgsql as $$
begin if old.estado = 'cerrado' then raise exception 'un informe cerrado no se borra'; end if; return old; end $$;
create trigger informe_borrado before delete on informe for each row execute function informe_no_borrar_cerrado();

-- Dominio de un enlace de vídeo: solo los autorizados por administración (lista vacía = ninguno)
create function url_dominio_ok(p_url text) returns boolean language sql stable security definer set search_path = public as
  $$ select p_url is null or exists (select 1 from dominio_permitido d where lower(substring(p_url from '^https://([^/:?#]+)')) = d.dominio or lower(substring(p_url from '^https://([^/:?#]+)')) like '%.' || d.dominio) $$;
create function abp_reglas() returns trigger language plpgsql as $$
begin
  if new.video_url is not null and not url_dominio_ok(new.video_url) then raise exception 'dominio no autorizado para enlaces de vídeo'; end if;
  if texto_sensible(new.descripcion) or texto_sensible(new.variantes) or texto_sensible(new.errores_previstos) or texto_sensible(new.correcciones) or texto_sensible(new.funciones::text) then
    raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if tg_op = 'UPDATE' and old.estado <> 'propuesta' and (new.familia, new.nombre, new.descripcion, new.objetivo, new.lectura_defensa, new.selecciones, new.nivel, new.funciones, new.video_url, new.variantes, new.errores_previstos, new.correcciones)
       is distinct from (old.familia, old.nombre, old.descripcion, old.objetivo, old.lectura_defensa, old.selecciones, old.nivel, old.funciones, old.video_url, old.variantes, old.errores_previstos, old.correcciones) then
    raise exception 'una jugada decidida no se edita: propón una nueva versión (sustituye_a)'; end if;
  return new;
end $$;
create trigger abp_texto_sensible before insert or update on abp_jugada for each row execute function abp_reglas();

-- ============ Privilegios y RLS ============
alter table rival enable row level security; alter table partido enable row level security; alter table partido_jugador enable row level security;
alter table scouting_rival enable row level security; alter table informe enable row level security; alter table abp_jugada enable row level security;
alter table importacion_calendario enable row level security;

-- Rivales y scouting (colectivo)
create policy rival_ver on rival for select using (es_personal());
create policy rival_alta on rival for insert with check (personal_con('partidos:editar'));
create policy scout_ver on scouting_rival for select using (ve_seleccion(seleccion_id));
create policy scout_edit on scouting_rival for all using (en_seleccion(seleccion_id, 'partidos:editar')) with check (en_seleccion(seleccion_id, 'partidos:editar') and creado_por = auth.uid());
revoke delete on rival, scouting_rival from authenticated;

-- Partidos (datos del equipo) y estadísticas (datos del menor: lectura solo por función)
create policy partido_ver on partido for select using (ve_seleccion(seleccion_id));
create policy partido_edit on partido for all using (en_seleccion(seleccion_id, 'partidos:editar')) with check (en_seleccion(seleccion_id, 'partidos:editar'));
create policy pj_edit on partido_jugador for all
  using (exists (select 1 from partido p where p.id = partido_id and en_seleccion(p.seleccion_id, 'partidos:editar')))
  with check (exists (select 1 from partido p where p.id = partido_id and en_seleccion(p.seleccion_id, 'partidos:editar')) and puede_ver_jugador(jugador_id));
revoke select on partido_jugador from authenticated;
grant select (partido_id, jugador_id) on partido_jugador to authenticated;       -- las estadísticas solo salen por leer_estadisticas_jugador()
revoke delete on partido from authenticated;

-- Informes: metadatos por consulta directa (sin jugador ni contenido); contenido solo por función con registro
create function informe_visible(i informe) returns boolean language sql stable security definer set search_path = public as $$
  select acceso_datos_menores() and (
    i.autor_id = auth.uid()
    or (i.tipo = 'individual' and en_seleccion(i.seleccion_id, 'informes:editar') and puede_ver_jugador(i.jugador_id))
    or (i.tipo <> 'individual' and ve_seleccion(i.seleccion_id))) $$;
create policy informe_ver on informe for select using (informe_visible(informe));
create policy informe_alta on informe for insert with check (
  en_seleccion(seleccion_id, 'informes:editar') and autor_id = auth.uid() and estado = 'borrador' and (jugador_id is null or puede_ver_jugador(jugador_id)));
create policy informe_edit on informe for update using (autor_id = auth.uid() and estado = 'borrador') with check (autor_id = auth.uid() and estado = 'borrador');
create policy informe_borra on informe for delete using (autor_id = auth.uid() and estado = 'borrador');
revoke select, insert, update on informe from authenticated;
grant select (id, tipo, seleccion_id, temporada_id, partido_id, titulo, periodo_desde, periodo_hasta, estado, autor_id, creado_en, cerrado_en) on informe to authenticated;
grant insert (tipo, seleccion_id, temporada_id, jugador_id, partido_id, titulo, periodo_desde, periodo_hasta, secciones) on informe to authenticated;
grant update (titulo, periodo_desde, periodo_hasta, secciones) on informe to authenticated;
grant delete on informe to authenticated;

-- ABP
create policy abp_ver on abp_jugada for select using (es_personal());
create policy abp_alta on abp_jugada for insert with check (personal_con('abp:editar') and propuesta_por = auth.uid() and estado = 'propuesta');
create policy abp_edit on abp_jugada for update using (propuesta_por = auth.uid() and estado = 'propuesta') with check (propuesta_por = auth.uid() and estado = 'propuesta');
revoke insert, update, delete on abp_jugada from authenticated;
grant insert (familia, nombre, descripcion, objetivo, lectura_defensa, selecciones, nivel, funciones, video_url, video_sin_menores, variantes, errores_previstos, correcciones, sustituye_a) on abp_jugada to authenticated;
grant update (nombre, descripcion, objetivo, lectura_defensa, selecciones, nivel, funciones, video_url, video_sin_menores, variantes, errores_previstos, correcciones) on abp_jugada to authenticated;

-- Importaciones: solo lectura para quien edita el calendario; el alta es por función
create policy imp_ver on importacion_calendario for select using (en_seleccion(seleccion_id, 'calendario:editar') or es_admin());
revoke insert, update, delete on importacion_calendario from authenticated;

-- ============ Funciones ============
-- Estadísticas de un jugador (datos de un menor: puerta, freno y registro)
create function leer_estadisticas_jugador(jid uuid)
returns table (partido_id uuid, fecha date, rival text, competicion text, seleccion_id text, titular boolean, minutos int, goles int, asistencias int,
               faltas int, amarillas int, rojas int)
language plpgsql security definer set search_path = public as $$
begin
  if not puede_ver_jugador(jid) then return; end if;
  perform _control_volumen(1, jid, 'estadisticas');
  return query select p.id, p.fecha, r.nombre, p.competicion, p.seleccion_id, pj.titular, pj.minutos, pj.goles, pj.asistencias, pj.faltas, pj.amarillas, pj.rojas
                 from partido_jugador pj join partido p on p.id = pj.partido_id left join rival r on r.id = p.rival_id
                where pj.jugador_id = jid and ve_seleccion(p.seleccion_id) order by p.fecha desc;
  if found then perform _log_acceso(jid, 'estadisticas'); end if;
end $$;

-- Comparativa de jugadores de una selección, disponible en todas las categorías (decisión del usuario, 03-11-2026: el rendimiento exige comparar).
-- Solo ids: los nombres salen de listar_jugadores(); cada consulta queda registrada.
create function estadisticas_seleccion(p_sel text)
returns table (jugador_id uuid, partidos bigint, minutos bigint, goles bigint, asistencias bigint, faltas bigint)
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not ve_seleccion(p_sel) then return; end if;
  select count(distinct pj.jugador_id) into n from partido_jugador pj join partido p on p.id = pj.partido_id where p.seleccion_id = p_sel and puede_ver_jugador(pj.jugador_id);
  if n = 0 then return; end if;
  perform _control_volumen(n);
  return query select pj.jugador_id, count(*), coalesce(sum(pj.minutos), 0), coalesce(sum(pj.goles), 0), coalesce(sum(pj.asistencias), 0), coalesce(sum(pj.faltas), 0)
                 from partido_jugador pj join partido p on p.id = pj.partido_id
                where p.seleccion_id = p_sel and puede_ver_jugador(pj.jugador_id) group by pj.jugador_id order by 4 desc;
  perform _log_listado(n);
end $$;

-- Resultados del equipo (sin datos personales; disponible en todas las categorías)
create function estadisticas_equipo(p_sel text)
returns table (jugados bigint, ganados bigint, empatados bigint, perdidos bigint, goles_favor bigint, goles_contra bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not ve_seleccion(p_sel) then return; end if;
  return query select count(*), count(*) filter (where p.goles_favor > p.goles_contra), count(*) filter (where p.goles_favor = p.goles_contra),
                      count(*) filter (where p.goles_favor < p.goles_contra), coalesce(sum(p.goles_favor), 0), coalesce(sum(p.goles_contra), 0)
                 from partido p where p.seleccion_id = p_sel and p.estado = 'jugado';
end $$;

-- Informes: contenido solo por función (registra si es individual)
create function leer_informe(iid uuid) returns setof informe language plpgsql security definer set search_path = public as $$
declare i informe;
begin
  select * into i from informe where id = iid;
  if not found or not informe_visible(i) then return; end if;
  if i.jugador_id is not null then perform _control_volumen(1, i.jugador_id, 'informes'); end if;
  return next i;
  if i.jugador_id is not null then perform _log_acceso(i.jugador_id, 'informes'); end if;
end $$;
create function leer_informes_jugador(jid uuid) returns setof informe language plpgsql security definer set search_path = public as $$
begin
  if not puede_ver_jugador(jid) then return; end if;
  perform _control_volumen(1, jid, 'informes');
  return query select i.* from informe i where i.jugador_id = jid and informe_visible(i) order by i.creado_en desc;
  if found then perform _log_acceso(jid, 'informes'); end if;
end $$;
create function cerrar_informe(iid uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from informe where id = iid and autor_id = auth.uid() and estado = 'borrador') or not acceso_datos_menores() then
    raise exception 'solo el autor puede cerrar un informe en borrador'; end if;
  update informe set estado = 'cerrado', cerrado_en = now() where id = iid;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'CERRAR', 'informe', iid::text, '{}');
end $$;

-- ABP: decisión del grupo de trabajo de ABP (la registra un miembro del grupo, con referencia al acta)
create function decidir_abp(jid uuid, p_estado text, p_acta_ref text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_grupo('abp') then raise exception 'la decisión la registra el grupo de trabajo de ABP'; end if;
  if p_estado not in ('aprobada','retirada') then raise exception 'estado no válido: aprobada o retirada'; end if;
  if coalesce(trim(p_acta_ref), '') = '' then raise exception 'indica la referencia al acta del grupo de trabajo'; end if;
  if p_estado = 'aprobada' and not exists (select 1 from abp_jugada where id = jid and estado = 'propuesta') then raise exception 'solo se aprueba una propuesta'; end if;
  if p_estado = 'retirada' and not exists (select 1 from abp_jugada where id = jid and estado in ('propuesta','aprobada')) then raise exception 'la jugada no existe o ya está retirada'; end if;
  update abp_jugada set estado = p_estado, decidida_por = auth.uid(), decidida_en = now(), acta_ref = p_acta_ref where id = jid;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'DECIDIR', 'abp_jugada', jid::text, jsonb_build_object('estado', p_estado, 'acta', p_acta_ref));
end $$;

-- Importar eventos (calendario oficial en JSON; la lectura de .ics/.csv la hace la aplicación). Todo o nada; entran sin confirmar.
create function importar_eventos(p_sel text, p_fuente text, p_eventos jsonb) returns table (creados int, duplicados int)
language plpgsql security definer set search_path = public as $$
declare e jsonb; i int := 0; c int := 0; d int := 0; v_ini timestamptz; v_fin timestamptz; v_tipo text; v_titulo text;
begin
  if not (es_admin() or en_seleccion(p_sel, 'calendario:editar')) then raise exception 'sin permiso para editar el calendario de esta selección'; end if;
  if jsonb_typeof(p_eventos) <> 'array' then raise exception 'se esperaba una lista de eventos'; end if;
  if jsonb_array_length(p_eventos) > 500 then raise exception 'máximo 500 eventos por importación'; end if;
  if p_fuente is null or length(p_fuente) not between 3 and 120 then raise exception 'indica la fuente (3–120 caracteres)'; end if;
  for e in select * from jsonb_array_elements(p_eventos) loop
    i := i + 1;
    v_titulo := e ->> 'titulo'; v_tipo := coalesce(e ->> 'tipo', 'otro');
    if v_titulo is null or length(trim(v_titulo)) not between 3 and 120 then raise exception 'evento %: título de 3 a 120 caracteres', i; end if;
    if texto_sensible(v_titulo) or texto_sensible(e ->> 'lugar') then raise exception 'evento %: el texto parece contener datos de salud o similares', i; end if;
    if v_tipo not in ('concentracion','entrenamiento','partido','campeonato','viaje','reunion','entrega','otro') then raise exception 'evento %: tipo no válido', i; end if;
    if length(coalesce(e ->> 'lugar', '')) > 120 then raise exception 'evento %: lugar de hasta 120 caracteres', i; end if;
    begin v_ini := (e ->> 'inicio')::timestamptz; v_fin := (e ->> 'fin')::timestamptz;
    exception when others then raise exception 'evento %: fecha u hora no válida', i; end;
    if v_ini is null then raise exception 'evento %: falta la fecha de inicio', i; end if;
    if v_fin is not null and v_fin < v_ini then raise exception 'evento %: el fin es anterior al inicio', i; end if;
    if exists (select 1 from evento v where v.seleccion_id = p_sel and v.titulo = v_titulo and v.inicio = v_ini) then d := d + 1;
    else insert into evento (seleccion_id, tipo, titulo, inicio, fin, lugar, confirmado) values (p_sel, v_tipo, v_titulo, v_ini, v_fin, e ->> 'lugar', false); c := c + 1; end if;
  end loop;
  insert into importacion_calendario (seleccion_id, fuente, recibidos, creados, duplicados) values (p_sel, p_fuente, i, c, d);
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'IMPORTAR', 'evento', p_sel, jsonb_build_object('fuente', p_fuente, 'creados', c));
  return query select c, d;
end $$;

revoke execute on function url_dominio_ok, personal_con, es_personal, texto_con_dorsal, informe_visible, leer_estadisticas_jugador, estadisticas_seleccion, estadisticas_equipo,
  leer_informe, leer_informes_jugador, cerrar_informe, decidir_abp, importar_eventos from public, anon;
grant execute on function url_dominio_ok, personal_con, es_personal, texto_con_dorsal, informe_visible, leer_estadisticas_jugador, estadisticas_seleccion, estadisticas_equipo,
  leer_informe, leer_informes_jugador, cerrar_informe, decidir_abp, importar_eventos to authenticated;
