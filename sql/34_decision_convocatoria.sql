-- RedSala · decisión de convocatoria defendible, notas privadas y puntos ciegos (v0.1). Probado en local (PGlite); NO en Supabase real.
-- Pensado para quien dirige una selección y debe poder explicar, meses después, por qué convocó a cada jugador.
-- 1) Motivo de cada convocado, con las observaciones que se tenían en cuenta y una INSTANTÁNEA de los hechos registrados al publicar (inmutable).
-- 2) Notas privadas: solo las ve quien las escribe (ni administración ni otros del cuerpo técnico), salvo el derecho de acceso del titular.
-- 3) Puntos ciegos: RECUENTOS de plantilla y convocados por trimestre de nacimiento, comunidad y observación previa. Sin umbrales ni conclusiones.
-- No hay puntuaciones ni recomendaciones: la plataforma deja el rastro, decide el profesional. Sin datos de salud.

-- ============ 1. Motivo de la convocatoria ============
create table convocatoria_motivo (
  convocatoria_id uuid not null, jugador_id uuid not null,
  motivo text check (length(trim(motivo)) between 3 and 600),
  observaciones uuid[] not null default '{}',                    -- observaciones del jugador que se tenían en cuenta (máx. 10)
  instantanea jsonb,                                              -- hechos registrados en el momento de publicar (no editable por el cliente)
  registrado_por uuid default auth.uid() references perfil,          -- nulo si la instantánea la guarda un proceso sin usuario
  actualizado_en timestamptz not null default now(),
  primary key (convocatoria_id, jugador_id),
  foreign key (convocatoria_id, jugador_id) references convocado on delete cascade
);
create function convocatoria_motivo_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(coalesce(new.motivo, '')) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  if cardinality(new.observaciones) > 10 then raise exception 'se pueden citar como máximo 10 observaciones'; end if;
  if exists (select 1 from unnest(new.observaciones) o where not exists (select 1 from observacion_jugador x where x.id = o and x.jugador_id = new.jugador_id)) then
    raise exception 'una observación citada no es de este jugador';
  end if;
  new.actualizado_en := now();
  return new;
end $$;
create trigger convocatoria_motivo_reglas_t before insert or update on convocatoria_motivo for each row execute function convocatoria_motivo_reglas();

-- Hechos registrados sobre el jugador en este momento (no valoraciones). Se guarda al publicar y al añadir a una lista ya publicada.
create function _instantanea(p_conv uuid, p_jug uuid) returns void language plpgsql security definer set search_path = public as $$
declare d jsonb;
begin
  select jsonb_build_object(
      'n_observaciones', count(o.id),
      'ultima_observacion', max(o.fecha),
      'n_observadores', count(distinct o.observador_id),
      'fuentes', coalesce(jsonb_agg(distinct o.fuente) filter (where o.fuente is not null), '[]'::jsonb))
    into d from observacion_jugador o where o.jugador_id = p_jug;
  d := d || jsonb_build_object(
      'convocatorias_previas', (select count(*) from convocado cd join convocatoria c on c.id = cd.convocatoria_id
                                 where cd.jugador_id = p_jug and c.estado <> 'borrador' and c.id <> p_conv),
      'con_motivo', exists (select 1 from convocatoria_motivo m where m.convocatoria_id = p_conv and m.jugador_id = p_jug and m.motivo is not null),
      'registrada_en', now());
  insert into convocatoria_motivo (convocatoria_id, jugador_id, instantanea) values (p_conv, p_jug, d)
    on conflict (convocatoria_id, jugador_id) do update set instantanea = excluded.instantanea;
end $$;

create function convocado_instantanea() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from convocatoria c where c.id = new.convocatoria_id and c.estado <> 'borrador') then perform _instantanea(new.convocatoria_id, new.jugador_id); end if;
  return null;
end $$;
create trigger convocado_instantanea_t after insert on convocado for each row execute function convocado_instantanea();

create or replace function publicar_convocatoria(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare c convocatoria; j uuid;
begin
  select * into c from convocatoria where id = p_id;
  if not found or not activo() or not en_seleccion(c.seleccion_id, 'convocar') then raise exception 'sin permiso para publicar esta convocatoria'; end if;
  if c.estado <> 'borrador' then raise exception 'solo se publica una convocatoria en borrador'; end if;
  if not exists (select 1 from convocado where convocatoria_id = p_id) then raise exception 'una convocatoria publicada necesita al menos un jugador'; end if;
  update convocatoria set estado = 'publicada', publicada_en = now() where id = p_id;
  for j in select jugador_id from convocado where convocatoria_id = p_id loop perform _instantanea(p_id, j); end loop;
end $$;

alter table convocatoria_motivo enable row level security;
create policy cm_ver on convocatoria_motivo for select using (
  exists (select 1 from convocatoria c where c.id = convocatoria_id and en_seleccion(c.seleccion_id, 'convocar')) and puede_ver_jugador(jugador_id));
create policy cm_alta on convocatoria_motivo for insert with check (
  registrado_por = auth.uid() and puede_ver_jugador(jugador_id)
  and exists (select 1 from convocatoria c where c.id = convocatoria_id and c.estado = 'borrador' and en_seleccion(c.seleccion_id, 'convocar')));
create policy cm_cambio on convocatoria_motivo for update
  using (exists (select 1 from convocatoria c where c.id = convocatoria_id and c.estado = 'borrador' and en_seleccion(c.seleccion_id, 'convocar')))
  with check (exists (select 1 from convocatoria c where c.id = convocatoria_id and c.estado = 'borrador' and en_seleccion(c.seleccion_id, 'convocar')));
create policy cm_baja on convocatoria_motivo for delete
  using (exists (select 1 from convocatoria c where c.id = convocatoria_id and c.estado = 'borrador' and en_seleccion(c.seleccion_id, 'convocar')));
revoke all on convocatoria_motivo from authenticated, anon;
grant select on convocatoria_motivo to authenticated;
grant insert (convocatoria_id, jugador_id, motivo, observaciones) on convocatoria_motivo to authenticated;
grant update (motivo, observaciones) on convocatoria_motivo to authenticated;
grant delete on convocatoria_motivo to authenticated;

-- ============ 2. Notas privadas ============
-- Solo su autor las lee y las escribe. No llevan trigger de auditoría (la auditoría copia el contenido y la leería administración).
-- Excepción legal: el derecho de acceso del titular (exportar_jugador) las incluye, y la supresión las borra.
create table nota_privada (
  id uuid primary key default gen_random_uuid(),
  autor_id uuid not null default auth.uid() references perfil,
  jugador_id uuid not null references jugador,
  texto text not null check (length(trim(texto)) between 1 and 1000),
  creada_en timestamptz not null default now(),
  actualizada_en timestamptz not null default now()
);
create index nota_privada_idx on nota_privada (autor_id, jugador_id);
create function nota_privada_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(new.texto) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  new.actualizada_en := now();
  return new;
end $$;
create trigger nota_privada_reglas_t before insert or update on nota_privada for each row execute function nota_privada_reglas();
alter table nota_privada enable row level security;
create policy np_ver on nota_privada for select using (activo() and autor_id = auth.uid());
create policy np_alta on nota_privada for insert with check (activo() and autor_id = auth.uid() and puede_ver_jugador(jugador_id));
create policy np_cambio on nota_privada for update using (activo() and autor_id = auth.uid()) with check (activo() and autor_id = auth.uid());
create policy np_baja on nota_privada for delete using (activo() and autor_id = auth.uid());
revoke all on nota_privada from authenticated, anon;
grant select on nota_privada to authenticated;
grant insert (jugador_id, texto) on nota_privada to authenticated;
grant update (texto) on nota_privada to authenticated;
grant delete on nota_privada to authenticated;

-- ============ 3. Puntos ciegos: recuentos ============
-- «Convocados» = jugadores de las listas publicadas o cerradas de la selección en la temporada, sin contar las bajas.
-- Plantilla = pertenencia vigente. Solo recuentos: no se interpreta ni se fija umbral alguno.
create function puntos_ciegos(p_seleccion text, p_temporada text)
returns table (dimension text, categoria text, en_plantilla int, convocados int)
language plpgsql security definer set search_path = public as $$
declare pool uuid[]; conv uuid[];
begin
  if not acceso_datos_menores() or not ve_seleccion(p_seleccion) then return; end if;
  select coalesce(array_agg(p.jugador_id), '{}') into pool from pertenencia p where p.seleccion_id = p_seleccion and p.hasta is null and puede_ver_jugador(p.jugador_id);
  if cardinality(pool) = 0 then return; end if;
  perform _control_volumen(cardinality(pool));
  perform _log_listado(cardinality(pool));
  select coalesce(array_agg(distinct cd.jugador_id), '{}') into conv
    from convocado cd join convocatoria c on c.id = cd.convocatoria_id
   where c.seleccion_id = p_seleccion and c.temporada_id = p_temporada and c.estado in ('publicada','cerrada')
     and cd.estado <> 'baja' and cd.jugador_id = any(pool);
  return query
    select 'trimestre_nacimiento', 'T' || extract(quarter from j.nacimiento)::int,
           count(*)::int, (count(*) filter (where j.id = any(conv)))::int
      from jugador j where j.id = any(pool) group by 2
    union all
    select 'comunidad', coalesce(nullif(trim(j.comunidad_autonoma), ''), 'sin indicar'),
           count(*)::int, (count(*) filter (where j.id = any(conv)))::int
      from jugador j where j.id = any(pool) group by 2
    union all
    select 'sin_observacion_previa', 'jugadores',
           (count(*) filter (where not exists (select 1 from observacion_jugador o where o.jugador_id = j.id)))::int,
           (count(*) filter (where j.id = any(conv) and not exists (select 1 from observacion_jugador o where o.jugador_id = j.id)))::int
      from jugador j where j.id = any(pool)
    union all
    select 'total', 'jugadores', cardinality(pool), cardinality(conv)
    order by 1, 2;
end $$;

-- ============ 4. Derechos de los titulares: incluir las tablas nuevas ============
-- Hallazgo al preparar esta migración: convocado_reglas bloqueaba TODO borrado de convocados en listas publicadas o cerradas, también el de la supresión.
-- Se permite solo dentro de _aplicar_supresiones (marca de sesión local a la transacción).
create or replace function convocado_reglas() returns trigger language plpgsql security definer set search_path = public as $$
declare c convocatoria; cid uuid := coalesce(new.convocatoria_id, old.convocatoria_id);
begin
  if current_setting('redsala.supresion', true) = '1' then return coalesce(new, old); end if;
  select * into c from convocatoria where id = cid;
  if c.estado = 'cerrada' then raise exception 'una convocatoria cerrada no se modifica'; end if;
  if tg_op = 'INSERT' and not exists (select 1 from pertenencia p where p.jugador_id = new.jugador_id and p.seleccion_id = c.seleccion_id and p.hasta is null) then
    raise exception 'el jugador no tiene pertenencia vigente en esa selección';
  end if;
  if tg_op = 'DELETE' and c.estado <> 'borrador' then raise exception 'en una convocatoria publicada no se elimina a nadie: cambia su estado a baja'; end if;
  return coalesce(new, old);
end $$;

create or replace function _aplicar_supresiones() returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; s record;
begin
  perform set_config('redsala.supresion', '1', true);       -- permite borrar convocados de listas publicadas o cerradas (solo aquí)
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
      delete from nota_privada where jugador_id = s.jugador_id;
      update convocatoria_motivo set motivo = null, observaciones = '{}' where jugador_id = s.jugador_id;
    elsif s.tipo = 'jugador_borrar' then
      delete from lista_jugador where jugador_id = s.jugador_id;
      delete from nota_privada where jugador_id = s.jugador_id;
      delete from convocatoria_motivo where jugador_id = s.jugador_id;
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
  perform set_config('redsala.supresion', '', true);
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
    'decisiones_convocatoria', coalesce((select jsonb_agg(to_jsonb(x)) from convocatoria_motivo x where x.jugador_id = jid), '[]'),
    'notas_privadas', coalesce((select jsonb_agg(to_jsonb(x)) from nota_privada x where x.jugador_id = jid), '[]'),
    'cambios_club',  coalesce((select jsonb_agg(to_jsonb(x)) from jugador_club_cambio x where x.jugador_id = jid), '[]'));
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'EXPORTAR', 'jugador', jid::text, '{}');
  perform _log_acceso(jid, 'exportacion');
  return r;
end $$;

revoke execute on function convocatoria_motivo_reglas, convocado_instantanea, nota_privada_reglas, puntos_ciegos from public, anon;
grant execute on function puntos_ciegos to authenticated;
