-- RedSala · traspaso de cargo entre seleccionadores y medición de uso agregada (v0.35)
-- Probado en local (PGlite). NO ejecutado en Supabase real.

-- ============ 1. Traspaso de cargo ============
-- El saliente deja por escrito lo que quiere que el entrante sepa: notas generales de la selección y notas por jugador.
-- Es deliberado: las notas privadas (nota_privada) NO se traspasan solas; solo lo que el autor copia aquí.
-- Visibilidad: mientras es borrador, solo su autor; entregado, el personal con «convocar» de esa selección (también quien llegue
-- después). Quien deja de ser miembro pierde el acceso: debe entregar antes de irse. Administración y coordinación no lo leen.
-- Las notas no pueden contener datos de salud (texto_sensible) ni referirse a jugadores que el autor no puede ver.
create table traspaso (
  id uuid primary key default gen_random_uuid(),
  seleccion_id text not null references seleccion,
  temporada_id text not null references temporada,
  autor_id uuid not null default auth.uid() references perfil,
  titulo text not null check (length(trim(titulo)) between 3 and 120),
  estado text not null default 'borrador' check (estado in ('borrador','entregado')),
  creado_en timestamptz not null default now(),
  entregado_en timestamptz
);
create table traspaso_item (
  id uuid primary key default gen_random_uuid(),
  traspaso_id uuid not null references traspaso on delete cascade,
  jugador_id uuid references jugador,                -- nulo = nota general de la selección
  texto text not null check (length(trim(texto)) between 1 and 1000),
  creada_en timestamptz not null default now()
);
create index traspaso_item_idx on traspaso_item (traspaso_id);
create index traspaso_item_jug on traspaso_item (jugador_id);

create function traspaso_item_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(new.texto) then raise exception 'el texto parece contener datos de salud o similares: RedSala no los almacena. Reformúlalo sin ellos'; end if;
  return new;
end $$;
create trigger traspaso_item_reglas_t before insert or update on traspaso_item for each row execute function traspaso_item_reglas();

create function traspaso_reglas() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if texto_sensible(new.titulo) then raise exception 'el título parece contener datos de salud o similares: RedSala no los almacena'; end if;
  return new;
end $$;
create trigger traspaso_reglas_t before insert or update on traspaso for each row execute function traspaso_reglas();

alter table traspaso enable row level security;
alter table traspaso_item enable row level security;
create policy tr_ver on traspaso for select using (en_seleccion(seleccion_id, 'convocar') and (estado = 'entregado' or autor_id = auth.uid()));
create policy tr_alta on traspaso for insert with check (en_seleccion(seleccion_id, 'convocar') and autor_id = auth.uid() and estado = 'borrador');
create policy tr_cambio on traspaso for update using (en_seleccion(seleccion_id, 'convocar') and autor_id = auth.uid() and estado = 'borrador')
  with check (en_seleccion(seleccion_id, 'convocar') and autor_id = auth.uid() and estado = 'borrador');
create policy tr_baja on traspaso for delete using (en_seleccion(seleccion_id, 'convocar') and autor_id = auth.uid() and estado = 'borrador');
-- Las notas siguen al traspaso: lo que se ve del traspaso (la subconsulta pasa por la política de arriba) y, si citan jugador, que se pueda ver.
create policy ti_ver on traspaso_item for select using (
  exists (select 1 from traspaso t where t.id = traspaso_id) and (jugador_id is null or puede_ver_jugador(jugador_id)));
create policy ti_alta on traspaso_item for insert with check (
  exists (select 1 from traspaso t where t.id = traspaso_id and t.estado = 'borrador' and t.autor_id = auth.uid())
  and (jugador_id is null or puede_ver_jugador(jugador_id)));
create policy ti_cambio on traspaso_item for update using (
  exists (select 1 from traspaso t where t.id = traspaso_id and t.estado = 'borrador' and t.autor_id = auth.uid()))
  with check (exists (select 1 from traspaso t where t.id = traspaso_id and t.estado = 'borrador' and t.autor_id = auth.uid()));
create policy ti_baja on traspaso_item for delete using (
  exists (select 1 from traspaso t where t.id = traspaso_id and t.estado = 'borrador' and t.autor_id = auth.uid()));
revoke all on traspaso, traspaso_item from authenticated, anon;
grant select on traspaso, traspaso_item to authenticated;
grant insert (seleccion_id, temporada_id, titulo) on traspaso to authenticated;
grant update (titulo) on traspaso to authenticated;
grant delete on traspaso, traspaso_item to authenticated;
grant insert (traspaso_id, jugador_id, texto) on traspaso_item to authenticated;
grant update (texto) on traspaso_item to authenticated;

-- Entregar: pasa a «entregado», ya no se cambia. Solo el autor y solo con al menos una nota.
create function entregar_traspaso(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare t traspaso;
begin
  select * into t from traspaso where id = p_id;
  if not found or t.autor_id is distinct from auth.uid() or not en_seleccion(t.seleccion_id, 'convocar') then raise exception 'sin acceso a este traspaso'; end if;
  if t.estado <> 'borrador' then raise exception 'el traspaso ya está entregado'; end if;
  if not exists (select 1 from traspaso_item where traspaso_id = p_id) then raise exception 'un traspaso sin notas no se puede entregar'; end if;
  update traspaso set estado = 'entregado', entregado_en = now() where id = p_id;
end $$;

-- ============ 2. Medición de uso (agregada, sin identidad) ============
-- Solo cuenta cuántas veces se abre cada sección por día. NO guarda quién, ni qué jugador, ni contenido: no es una vigilancia
-- del personal y no sirve para evaluar a nadie. LIMITES: no distingue personas distintas de una misma persona repetida; el
-- cliente puede inflar el contador (es una medida de adopción, no de seguridad).
create table uso_diario (
  dia date not null default current_date,
  seccion text not null check (seccion ~ '^[a-z0-9_]{1,30}$'),
  n int not null default 0,
  primary key (dia, seccion)
);
alter table uso_diario enable row level security;
revoke all on uso_diario from authenticated, anon;           -- sin políticas ni privilegios: solo las funciones de abajo
create function registrar_uso(p_seccion text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not activo() then return; end if;
  if p_seccion !~ '^[a-z0-9_]{1,30}$' then raise exception 'sección no válida'; end if;
  insert into uso_diario (dia, seccion, n) values (current_date, p_seccion, 1)
    on conflict (dia, seccion) do update set n = uso_diario.n + 1;
end $$;
create function resumen_uso(p_desde date default current_date - 30, p_hasta date default current_date)
returns table (seccion text, dias_con_uso int, aperturas int) language plpgsql security definer set search_path = public as $$
begin
  if not (es_admin() or ve_global()) then raise exception 'solo administración y coordinación'; end if;
  return query select u.seccion, count(*)::int, sum(u.n)::int from uso_diario u
    where u.dia between p_desde and p_hasta group by u.seccion order by sum(u.n) desc, u.seccion;
end $$;

-- ============ 3. Supresión y exportación (copiadas de la 34 con las tablas nuevas) ============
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
      update traspaso_item set texto = '[suprimido]' where jugador_id = s.jugador_id;
    elsif s.tipo = 'jugador_borrar' then
      delete from lista_jugador where jugador_id = s.jugador_id;
      delete from nota_privada where jugador_id = s.jugador_id;
      delete from convocatoria_motivo where jugador_id = s.jugador_id;
      delete from traspaso_item where jugador_id = s.jugador_id;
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
    'notas_traspaso', coalesce((select jsonb_agg(to_jsonb(x)) from traspaso_item x where x.jugador_id = jid), '[]'),
    'cambios_club',  coalesce((select jsonb_agg(to_jsonb(x)) from jugador_club_cambio x where x.jugador_id = jid), '[]'));
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'EXPORTAR', 'jugador', jid::text, '{}');
  perform _log_acceso(jid, 'exportacion');
  return r;
end $$;

revoke execute on function traspaso_item_reglas, traspaso_reglas from public, anon;
revoke execute on function entregar_traspaso, registrar_uso, resumen_uso from public, anon;
grant execute on function entregar_traspaso, registrar_uso, resumen_uso to authenticated;
