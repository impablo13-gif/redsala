-- RedSala · coordinación de selecciones y dirección metodológica (v0.1). Probado en local (PGlite); NO en Supabase real.
-- Coordinación: cumplimiento por selección, conflictos del calendario, promociones entre categorías.
-- Metodología: implantación nacional del modelo, tareas recomendadas, expectativas por etapa y formación del cuerpo técnico.
-- Principios: lectura agregada sin datos de menores cuando basta; los umbrales y criterios NO se inventan (se muestran hechos: sí/no, cuántos);
-- lo que decide el grupo de trabajo exige referencia al acta; sin datos de salud.

-- ============ Utilidades ============
-- Fin de un evento: si no se indicó, se entiende que dura hasta el final de ese día (supuesto, para detectar solapes).
create function _fin_evento(p_inicio timestamptz, p_fin timestamptz) returns timestamptz language sql stable as
  $$ select coalesce(p_fin, date_trunc('day', p_inicio) + interval '1 day' - interval '1 second') $$;
create function etapa_valida(p text) returns boolean language sql immutable as
  $$ select p is null or p in ('iniciacion','desarrollo','tecnificacion','perfeccionamiento') $$;

-- ============ COORDINACIÓN 1: cumplimiento por selección ============
-- Hechos, no puntuaciones: ¿tiene etapa, modelo publicado, plantilla? ¿cuántas fichas y revisiones pendientes, incidencias abiertas? Sin datos personales.
create function cumplimiento_selecciones(p_temporada text)
returns table (seleccion_id text, nombre text, etapa text, jugadores int, modelo_version int, hay_borrador boolean, derivado_del_marco boolean,
               sin_ficha_scouting int, revisiones_vencidas int, incidencias_abiertas int, convocatorias_publicadas int, proximo_evento text, proximo_inicio timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not ve_global() then raise exception 'solo coordinación o administración'; end if;
  return query
  select s.id, s.nombre,
    (select se.etapa_id from seleccion_etapa se where se.seleccion_id = s.id and se.validado limit 1),
    (select count(*)::int from pertenencia p where p.seleccion_id = s.id and p.hasta is null),
    (select m.version from modelo_juego m where m.seleccion_id = s.id and m.temporada_id = p_temporada and m.estado = 'publicado'),
    exists (select 1 from modelo_juego m where m.seleccion_id = s.id and m.temporada_id = p_temporada and m.estado = 'borrador'),
    exists (select 1 from modelo_juego m where m.seleccion_id = s.id and m.temporada_id = p_temporada and m.estado = 'publicado' and m.marco_id is not null),
    (select count(*)::int from pertenencia p where p.seleccion_id = s.id and p.hasta is null and not exists (select 1 from scouting_jugador sj where sj.jugador_id = p.jugador_id)),
    (select count(*)::int from pertenencia p join scouting_jugador sj on sj.jugador_id = p.jugador_id where p.seleccion_id = s.id and p.hasta is null and sj.proxima_observacion < current_date),
    coalesce((select count(*) from concentracion_incidencia i join concentracion c on c.id = i.concentracion_id where c.seleccion_id = s.id and not i.resuelta), 0)::int
      + coalesce((select count(*) from campeonato_incidencia i join campeonato c on c.id = i.campeonato_id where c.seleccion_id = s.id and not i.resuelta), 0)::int,
    (select count(*)::int from convocatoria c where c.seleccion_id = s.id and c.estado <> 'borrador'),
    (select e.titulo from evento e where e.seleccion_id = s.id and e.inicio >= now() order by e.inicio limit 1),
    (select e.inicio from evento e where e.seleccion_id = s.id and e.inicio >= now() order by e.inicio limit 1)
  from seleccion s where ve_seleccion(s.id) order by s.orden;
end $$;

-- ============ COORDINACIÓN 2: conflictos del calendario ============
-- tipo 'jugador': un jugador convocado (lista no borrador, no baja) a dos selecciones con eventos solapados (referencia = jugador).
-- tipo 'lugar': el mismo lugar en dos selecciones a la vez. tipo 'tecnico': un miembro del cuerpo técnico en dos selecciones a la vez (referencia = usuario).
create function conflictos_calendario(p_desde timestamptz default now(), p_hasta timestamptz default now() + interval '90 days')
returns table (tipo text, evento_a uuid, evento_b uuid, seleccion_a text, seleccion_b text, titulo_a text, titulo_b text, inicio timestamptz, referencia uuid)
language plpgsql stable security definer set search_path = public as $$
begin
  if not ve_global() then raise exception 'solo coordinación o administración'; end if;
  return query
  with ev as (select e.id, e.seleccion_id, e.titulo, e.lugar, e.inicio, _fin_evento(e.inicio, e.fin) as fin from evento e
              where e.seleccion_id is not null and e.inicio between p_desde and p_hasta and ve_seleccion(e.seleccion_id)),
  par as (select a.id ida, b.id idb, a.seleccion_id sa, b.seleccion_id sb, a.titulo ta, b.titulo tb, greatest(a.inicio, b.inicio) ini, a.lugar la, b.lugar lb
          from ev a join ev b on a.id < b.id and a.seleccion_id <> b.seleccion_id and a.inicio < b.fin and b.inicio < a.fin)
  select 'jugador'::text, p.ida, p.idb, p.sa, p.sb, p.ta, p.tb, p.ini, x.jugador_id
    from par p
    join convocatoria ca on ca.evento_id = p.ida and ca.estado <> 'borrador' join convocado x on x.convocatoria_id = ca.id and x.estado not in ('baja','no_disponible','ausente')
    join convocatoria cb on cb.evento_id = p.idb and cb.estado <> 'borrador' join convocado y on y.convocatoria_id = cb.id and y.estado not in ('baja','no_disponible','ausente') and y.jugador_id = x.jugador_id
  union all
  select 'lugar'::text, p.ida, p.idb, p.sa, p.sb, p.ta, p.tb, p.ini, null::uuid from par p
    where coalesce(trim(p.la), '') <> '' and lower(trim(p.la)) = lower(trim(coalesce(p.lb, '')))
  union all
  select 'tecnico'::text, p.ida, p.idb, p.sa, p.sb, p.ta, p.tb, p.ini, ma.usuario_id
    from par p join miembro ma on ma.seleccion_id = p.sa join miembro mb on mb.seleccion_id = p.sb and mb.usuario_id = ma.usuario_id
  order by 8, 1 limit 300;
end $$;

-- ============ COORDINACIÓN 3: promociones entre categorías ============
-- Jugadores cuya fecha de nacimiento queda fuera del límite de su selección actual (nacidos ANTES del año mínimo) y selecciones de su rama que sí los admiten.
create function propuestas_promocion(p_temporada text)
returns table (jugador_id uuid, seleccion_actual text, anio_nacimiento int, anio_limite int, candidatas text[])
language plpgsql stable security definer set search_path = public as $$
begin
  if not ve_global() then raise exception 'solo coordinación o administración'; end if;
  return query
  select j.id, p.seleccion_id, extract(year from j.nacimiento)::int, (select l.anio from anio_limite_edad(p.seleccion_id, p_temporada) l limit 1),
    coalesce((select array_agg(s2.id order by s2.orden) from seleccion s2 join seleccion s1 on s1.id = p.seleccion_id
               where s2.rama = s1.rama and s2.orden > s1.orden
                 and extract(year from j.nacimiento)::int >= coalesce((select l2.anio from anio_limite_edad(s2.id, p_temporada) l2 limit 1), 0)), '{}')
  from pertenencia p join jugador j on j.id = p.jugador_id
  where p.hasta is null and ve_seleccion(p.seleccion_id)
    and extract(year from j.nacimiento)::int < coalesce((select l.anio from anio_limite_edad(p.seleccion_id, p_temporada) l limit 1), 0)
  order by p.seleccion_id, j.nacimiento;
end $$;

-- Registrar el paso de un jugador a otra selección de su rama: se cierra la pertenencia vigente y se abre otra (el historial no se edita). Queda en la auditoría.
create function pasar_jugador(p_jugador uuid, p_destino text, p_temporada text) returns void language plpgsql security definer set search_path = public as $$
declare actual record;
begin
  if not ve_global() then raise exception 'solo coordinación o administración'; end if;
  select p.*, s.rama into actual from pertenencia p join seleccion s on s.id = p.seleccion_id where p.jugador_id = p_jugador and p.hasta is null order by p.desde desc limit 1;
  if actual.id is null then raise exception 'el jugador no tiene pertenencia vigente'; end if;
  if actual.seleccion_id = p_destino then raise exception 'el jugador ya está en esa selección'; end if;
  if not exists (select 1 from seleccion s where s.id = p_destino and s.rama = actual.rama) then raise exception 'la selección de destino no existe o es de otra rama'; end if;
  update pertenencia set hasta = current_date where jugador_id = p_jugador and hasta is null;
  insert into pertenencia (jugador_id, seleccion_id, temporada_id, estado) values (p_jugador, p_destino, p_temporada, 'seguimiento');
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'PASO_DE_CATEGORIA', 'pertenencia', p_jugador::text, jsonb_build_object('desde', actual.seleccion_id, 'hasta', p_destino));
end $$;

-- ============ METODOLOGÍA 1: implantación nacional del modelo ============
-- Hechos por selección (sin ranking): estado del modelo, si deriva del marco y cuántos elementos entrenables tienen al menos una tarea enlazada.
create function implantacion_modelo(p_temporada text)
returns table (seleccion_id text, nombre text, estado text, version int, derivado_del_marco boolean, marco_version int, elementos int, con_tarea int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (ve_global() or es_grupo('metodologia') or es_grupo('mdj')) then raise exception 'solo coordinación, administración o el grupo de trabajo'; end if;
  return query
  select s.id, s.nombre, m.estado, m.version, (m.marco_id is not null), (select x.version from modelo_juego x where x.id = m.marco_id),
    (select count(*)::int from modelo_elemento e where e.modelo_id = m.id and e.tipo in ('principio','subprincipio','sistema')),
    (select count(*)::int from modelo_elemento e where e.modelo_id = m.id and e.tipo in ('principio','subprincipio','sistema') and exists (select 1 from modelo_elemento_tarea t where t.elemento_id = e.id))
  from seleccion s
  left join lateral (select * from modelo_juego mm where mm.seleccion_id = s.id and mm.temporada_id = p_temporada and mm.estado in ('publicado','borrador') order by (mm.estado = 'publicado') desc, mm.version desc limit 1) m on true
  order by s.orden;
end $$;

-- ============ METODOLOGÍA 2: tareas recomendadas (biblioteca común con revisión) ============
create table tarea_recomendada (
  tarea_id uuid primary key references tarea on delete cascade,
  estado text not null default 'propuesta' check (estado in ('propuesta','recomendada','retirada')),
  etapa text check (etapa_valida(etapa)),                                      -- etapa para la que se recomienda (null = todas)
  propuesta_por uuid not null default auth.uid() references perfil, propuesta_en timestamptz not null default now(),
  decidido_por uuid references perfil, decidido_en timestamptz,
  acta_ref text check (length(acta_ref) <= 120), nota text check (length(nota) <= 400),
  check (estado = 'propuesta' or (decidido_por is not null and coalesce(trim(acta_ref), '') <> ''))
);
alter table tarea_recomendada enable row level security;
create policy tr_ver on tarea_recomendada for select using (
  (estado = 'recomendada' and es_personal()) or propuesta_por = auth.uid() or es_grupo('metodologia') or ve_global());
revoke insert, update, delete on tarea_recomendada from authenticated, anon;
grant select on tarea_recomendada to authenticated;

create function proponer_tarea_recomendada(p_tarea uuid, p_etapa text default null) returns void language plpgsql security definer set search_path = public as $$
declare t record;
begin
  select * into t from tarea where id = p_tarea;
  if t.id is null or t.autor_id <> auth.uid() then raise exception 'solo el autor de la tarea puede proponerla'; end if;
  if t.visibilidad in ('privado','usuarios') then raise exception 'comparte la tarea con tu selección antes de proponerla'; end if;
  if not etapa_valida(p_etapa) then raise exception 'etapa no válida'; end if;
  insert into tarea_recomendada (tarea_id, etapa) values (p_tarea, p_etapa)
    on conflict (tarea_id) do update set estado = 'propuesta', etapa = excluded.etapa, propuesta_por = auth.uid(), propuesta_en = now(), decidido_por = null, decidido_en = null, acta_ref = null, nota = null
    where tarea_recomendada.estado = 'retirada';
  if not found then raise exception 'esa tarea ya está propuesta o recomendada'; end if;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'PROPONER_TAREA', 'tarea_recomendada', p_tarea::text, jsonb_build_object('etapa', p_etapa));
end $$;

-- Decide el grupo de metodología (o administración) con la referencia al acta. Al recomendar, la tarea pasa a ser visible para todas las selecciones
-- (su autor ya la compartió al proponerla).
create function decidir_tarea_recomendada(p_tarea uuid, p_estado text, p_etapa text, p_acta text, p_nota text default null) returns void language plpgsql security definer set search_path = public as $$
begin
  if not (es_grupo('metodologia') or es_admin()) then raise exception 'la decisión la registra el grupo de trabajo de metodología'; end if;
  if p_estado not in ('recomendada','retirada') then raise exception 'estado no válido: recomendada o retirada'; end if;
  if coalesce(trim(p_acta), '') = '' then raise exception 'indica la referencia al acta del grupo de trabajo'; end if;
  if not etapa_valida(p_etapa) then raise exception 'etapa no válida'; end if;
  if texto_sensible(p_nota) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  update tarea_recomendada set estado = p_estado, etapa = p_etapa, decidido_por = auth.uid(), decidido_en = now(), acta_ref = trim(p_acta), nota = nullif(trim(p_nota), '') where tarea_id = p_tarea;
  if not found then raise exception 'la tarea no está propuesta'; end if;
  if p_estado = 'recomendada' then update tarea set visibilidad = 'todas' where id = p_tarea and visibilidad not in ('todas','plataforma'); end if;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'DECIDIR_TAREA_RECOMENDADA', 'tarea_recomendada', p_tarea::text, jsonb_build_object('estado', p_estado, 'acta', p_acta));
end $$;

-- ============ METODOLOGÍA 3: expectativas por etapa ============
-- Lo que se espera al final de cada etapa lo define el grupo de trabajo (no se trae ninguna). Se mide lo que existe: tareas y sesiones que lo trabajan.
create table expectativa_etapa (
  id uuid primary key default gen_random_uuid(),
  etapa text not null check (etapa in ('iniciacion','desarrollo','tecnificacion','perfeccionamiento')),
  concepto_id uuid references concepto,                                         -- concepto de la biblioteca sobre el que se mide (opcional)
  titulo text not null check (length(trim(titulo)) between 3 and 160),
  descripcion text check (length(descripcion) <= 800),
  estado text not null default 'borrador' check (estado in ('borrador','vigente','retirada')),
  autor_id uuid not null default auth.uid() references perfil, creado_en timestamptz not null default now(),
  decidido_por uuid references perfil, decidido_en timestamptz, acta_ref text check (length(acta_ref) <= 120),
  check (estado = 'borrador' or (decidido_por is not null and coalesce(trim(acta_ref), '') <> ''))
);
alter table expectativa_etapa enable row level security;
create policy ee_ver on expectativa_etapa for select using ((estado = 'vigente' and es_personal()) or es_grupo('metodologia') or ve_global());
create policy ee_alta on expectativa_etapa for insert with check ((es_grupo('metodologia') or es_admin()) and estado = 'borrador' and autor_id = auth.uid());
create policy ee_edit on expectativa_etapa for update using ((es_grupo('metodologia') or es_admin()) and estado = 'borrador') with check ((es_grupo('metodologia') or es_admin()) and estado = 'borrador');
create policy ee_baja on expectativa_etapa for delete using ((es_grupo('metodologia') or es_admin()) and estado = 'borrador');
revoke insert, update, delete on expectativa_etapa from authenticated, anon;
grant select on expectativa_etapa to authenticated;
grant insert (etapa, concepto_id, titulo, descripcion) on expectativa_etapa to authenticated;
grant update (etapa, concepto_id, titulo, descripcion) on expectativa_etapa to authenticated;
grant delete on expectativa_etapa to authenticated;
create function expectativa_reglas() returns trigger language plpgsql as $$
begin
  if texto_sensible(new.titulo) or texto_sensible(new.descripcion) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  return new;
end $$;
create trigger expectativa_texto before insert or update on expectativa_etapa for each row execute function expectativa_reglas();
create function decidir_expectativa(p_id uuid, p_estado text, p_acta text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not (es_grupo('metodologia') or es_admin()) then raise exception 'la decisión la registra el grupo de trabajo de metodología'; end if;
  if p_estado not in ('vigente','retirada') then raise exception 'estado no válido: vigente o retirada'; end if;
  if coalesce(trim(p_acta), '') = '' then raise exception 'indica la referencia al acta del grupo de trabajo'; end if;
  update expectativa_etapa set estado = p_estado, decidido_por = auth.uid(), decidido_en = now(), acta_ref = trim(p_acta) where id = p_id;
  if not found then raise exception 'expectativa inexistente'; end if;
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'DECIDIR_EXPECTATIVA', 'expectativa_etapa', p_id::text, jsonb_build_object('estado', p_estado, 'acta', p_acta));
end $$;

-- Avance por selección (agregado, sin personas): tareas y sesiones de cada selección de esa etapa que trabajan el concepto de la expectativa.
create function avance_expectativas()
returns table (expectativa_id uuid, seleccion_id text, tareas int, sesiones int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (ve_global() or es_grupo('metodologia')) then raise exception 'solo coordinación, administración o el grupo de metodología'; end if;
  return query
  select x.id, se.seleccion_id,
    (select count(distinct t.id)::int from tarea t join tarea_concepto tc on tc.tarea_id = t.id where tc.concepto_id = x.concepto_id and t.seleccion_id = se.seleccion_id),
    (select count(distinct s.id)::int from sesion s join sesion_tarea st on st.sesion_id = s.id join tarea_concepto tc on tc.tarea_id = st.tarea_id where tc.concepto_id = x.concepto_id and s.seleccion_id = se.seleccion_id)
  from expectativa_etapa x join seleccion_etapa se on se.etapa_id = x.etapa and se.validado
  where x.estado = 'vigente' and x.concepto_id is not null
  order by x.etapa, x.titulo, se.seleccion_id;
end $$;

-- ============ METODOLOGÍA 4: formación del cuerpo técnico ============
create table formacion_recurso (
  id uuid primary key default gen_random_uuid(),
  titulo text not null check (length(trim(titulo)) between 3 and 160),
  tipo text not null check (tipo in ('documento','video','sesion_modelo','curso','otro')),
  descripcion text check (length(descripcion) <= 600),
  enlace text check (length(enlace) <= 500 and enlace ~* '^https?://'),
  etapa text check (etapa_valida(etapa)), tema text check (length(tema) <= 80),
  autor_id uuid not null default auth.uid() references perfil, creado_en timestamptz not null default now()
);
create table formacion_visto (
  recurso_id uuid not null references formacion_recurso on delete cascade,
  usuario_id uuid not null default auth.uid() references perfil,
  visto_en timestamptz not null default now(), nota text check (length(nota) <= 300),
  primary key (recurso_id, usuario_id)
);
alter table formacion_recurso enable row level security; alter table formacion_visto enable row level security;
create policy fr_ver on formacion_recurso for select using (es_personal());
create policy fr_alta on formacion_recurso for insert with check ((es_grupo('metodologia') or es_admin()) and autor_id = auth.uid());
create policy fr_edit on formacion_recurso for update using (es_grupo('metodologia') or es_admin()) with check (es_grupo('metodologia') or es_admin());
create policy fr_baja on formacion_recurso for delete using (es_grupo('metodologia') or es_admin());
revoke insert, update, delete on formacion_recurso from authenticated, anon;
grant select on formacion_recurso to authenticated;
grant insert (titulo, tipo, descripcion, enlace, etapa, tema) on formacion_recurso to authenticated;
grant update (titulo, tipo, descripcion, enlace, etapa, tema) on formacion_recurso to authenticated;
grant delete on formacion_recurso to authenticated;
-- El registro de lo visto es del propio profesional; lo ven él, el grupo de metodología y la coordinación (son datos del personal, no de menores).
create policy fv_ver on formacion_visto for select using (usuario_id = auth.uid() or es_grupo('metodologia') or ve_global());
create policy fv_alta on formacion_visto for insert with check (usuario_id = auth.uid() and es_personal());
create policy fv_baja on formacion_visto for delete using (usuario_id = auth.uid());
revoke insert, update, delete on formacion_visto from authenticated, anon;
grant select on formacion_visto to authenticated;
grant insert (recurso_id, nota) on formacion_visto to authenticated;
grant delete on formacion_visto to authenticated;
create function formacion_reglas() returns trigger language plpgsql as $$
begin
  if texto_sensible(new.titulo) or texto_sensible(new.descripcion) or texto_sensible(new.tema) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  return new;
end $$;
create trigger formacion_texto before insert or update on formacion_recurso for each row execute function formacion_reglas();

revoke execute on function _fin_evento, etapa_valida, cumplimiento_selecciones, conflictos_calendario, propuestas_promocion, pasar_jugador, implantacion_modelo, proponer_tarea_recomendada,
  decidir_tarea_recomendada, decidir_expectativa, avance_expectativas from public, anon;
grant execute on function _fin_evento, etapa_valida, cumplimiento_selecciones, conflictos_calendario, propuestas_promocion, pasar_jugador, implantacion_modelo, proponer_tarea_recomendada,
  decidir_tarea_recomendada, decidir_expectativa, avance_expectativas to authenticated;
