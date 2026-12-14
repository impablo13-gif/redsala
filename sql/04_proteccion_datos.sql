-- RedSala · protección de datos (v0.4). Probado en local (PGlite). NO ejecutado en Supabase real.
-- No es asesoramiento jurídico: implementa mecanismos técnicos; plazos, bases jurídicas y alcance los decide el responsable (ver 01_Proteccion_de_datos_checklist.md).

-- ============ 1. Catálogo de permisos (código versionado, no datos) ============
-- Los permisos que usan las políticas RLS. Un permiso con errata (p. ej. 'evaluar ') dejaría de funcionar sin avisar.
create function catalogo_permisos() returns text[] language sql immutable as
  $$ select array['jugadores:editar','evaluar','evaluar:ver','calendario:editar','convocar','sesiones:editar'] $$;
-- Permisos que da cada rol técnico por sí mismo (se suman a los de `miembro.permisos`). PROPUESTA a validar por la entidad:
-- el seleccionador tiene todos; el ayudante, todo salvo convocar y editar fichas de jugadores; el preparador físico, solo sesiones.
create function permisos_base_rol(rol text) returns text[] language sql immutable as $$
  select case rol
    when 'seleccionador' then catalogo_permisos()
    when 'ayudante' then array['evaluar','evaluar:ver','sesiones:editar','calendario:editar','partidos:editar','informes:editar','abp:editar','mdj:editar']
    when 'preparador_fisico' then array['sesiones:editar']
    else '{}'::text[] end $$;
create function miembro_validar_permisos() returns trigger language plpgsql as $$
begin
  if not (new.permisos <@ catalogo_permisos()) then
    raise exception 'permiso desconocido: %', (select string_agg(p, ', ') from unnest(new.permisos) p where p <> all(catalogo_permisos()));
  end if;
  return new;
end $$;
create trigger miembro_permisos before insert or update on miembro for each row execute function miembro_validar_permisos();

-- ============ 1b. Correcciones de la revisión de privacidad ============
-- (a) El creador de un jugador lo veía y editaba PARA SIEMPRE, aunque lo desactivaran o el jugador pasara a otra selección.
--     Ahora solo conserva acceso mientras el jugador no tiene ninguna pertenencia (el instante entre el alta y la asignación).
create function sin_pertenencia(jid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select not exists (select 1 from pertenencia where jugador_id = jid) $$;
create or replace function puede_ver_jugador(jid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select activo() and (
       ve_global()
       or exists (select 1 from jugador j where j.id = jid and j.creado_por = auth.uid() and sin_pertenencia(jid))
       or exists (select 1 from pertenencia p where p.jugador_id = jid and en_seleccion(p.seleccion_id))) $$;
create or replace function puede_editar_jugador(jid uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select activo() and (es_admin()
       or exists (select 1 from jugador j where j.id = jid and j.creado_por = auth.uid() and sin_pertenencia(jid))
       or exists (select 1 from pertenencia p where p.jugador_id = jid and p.hasta is null and en_seleccion(p.seleccion_id,'jugadores:editar'))) $$;
drop policy jugador_ver on jugador;
create policy jugador_ver on jugador for select using (activo() and ((creado_por = auth.uid() and sin_pertenencia(id)) or puede_ver_jugador(id)));

-- (b) Una evaluación 'todas', 'plataforma', 'usuarios' o 'selecciones' la veía cualquiera aunque no pudiera ver al jugador.
--     Ahora hace falta poder ver al jugador (el autor y administración conservan su acceso).
drop policy eval_ver on evaluacion;
create policy eval_ver on evaluacion for select using (activo() and (
  evaluador_id = auth.uid() or es_admin()
  or (puede_ver_jugador(jugador_id) and (
        (visibilidad = 'seleccion'   and en_seleccion(seleccion_id, 'evaluar:ver'))
     or (visibilidad = 'selecciones' and exists (select 1 from miembro m where m.usuario_id = auth.uid() and m.seleccion_id = any(compartida_con)))
     or (visibilidad = 'usuarios'    and auth.uid() = any(compartida_usuarios))
     or visibilidad in ('todas','plataforma')))));

-- (c) `convocado.justificacion` era un campo libre visible para la coordinación global, que NO debe ver motivos médicos
--     (p. ej. "lesión de rodilla"). Pasa a una tabla visible solo para el cuerpo técnico de esa selección con permiso de convocar.
--     La plataforma no almacena datos de salud: no escribir motivos médicos en esta nota.
alter table convocado drop column justificacion;
create table convocado_nota (
  convocatoria_id uuid not null, jugador_id uuid not null, nota text not null,
  primary key (convocatoria_id, jugador_id),
  foreign key (convocatoria_id, jugador_id) references convocado on delete cascade
);
alter table convocado_nota enable row level security;
create policy convnota_all on convocado_nota for all
  using (exists (select 1 from convocatoria c where c.id = convocatoria_id and en_seleccion(c.seleccion_id, 'convocar')))
  with check (exists (select 1 from convocatoria c where c.id = convocatoria_id and en_seleccion(c.seleccion_id, 'convocar')) and puede_ver_jugador(jugador_id));

-- ============ 2. Supresión controlada (derecho de supresión / rectificación) ============
-- Las evaluaciones y la auditoría son de solo adición; la supresión es la ÚNICA excepción, solo por administración,
-- con traza. El registro `supresion` NO tiene claves foráneas ni datos personales (solo uuids): debe poder
-- sobrevivir a una restauración de una copia anterior, que de otro modo "resucitaría" lo suprimido.
-- No escribir datos personales en `motivo`.
alter table jugador add column anonimizado_en timestamptz;
create table supresion (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('jugador_anonimizar','jugador_borrar','texto_evaluacion')),
  jugador_id uuid, evaluacion_id uuid,
  motivo text not null,
  ejecutada_por uuid, en timestamptz not null default now(),
  check ((tipo like 'jugador_%' and jugador_id is not null) or (tipo = 'texto_evaluacion' and evaluacion_id is not null))
);

-- Idempotente. Interna: la llaman suprimir_*() y el procedimiento de restauración. No se concede a usuarios.
create function _aplicar_supresiones() returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; s record;
begin
  for s in select * from supresion order by en loop
    if s.tipo = 'jugador_anonimizar' then
      -- Elimina identificadores directos. Conserva año de nacimiento, portero y datos técnicos para estadística agregada.
      -- Esto NO garantiza anonimato estricto (año + selección + temporada pueden reidentificar en grupos pequeños): decisión del DPD.
      update jugador set nombre = '[anonimizado]', apellidos = '[anonimizado]', nacimiento = date_trunc('year', nacimiento)::date,
             club_actual = null, localidad = null, perfil_juego = null, anonimizado_en = coalesce(anonimizado_en, now())
        where id = s.jugador_id;
      update evaluacion set observacion = null, evidencia_url = null, aspectos_mejora = null, proximo_objetivo = null where jugador_id = s.jugador_id;
      delete from convocado_nota where jugador_id = s.jugador_id;
    elsif s.tipo = 'jugador_borrar' then
      delete from lista_jugador where jugador_id = s.jugador_id;
      delete from convocado where jugador_id = s.jugador_id;
      delete from evaluacion where jugador_id = s.jugador_id;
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

create function suprimir_jugador(jid uuid, modo text, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if modo not in ('anonimizar','borrar') then raise exception 'modo no válido: usar anonimizar o borrar'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'el motivo es obligatorio'; end if;
  if not exists (select 1 from jugador where id = jid) then raise exception 'jugador inexistente'; end if;
  insert into supresion (tipo, jugador_id, motivo, ejecutada_por) values ('jugador_' || modo, jid, p_motivo, auth.uid());
  perform _aplicar_supresiones();
  insert into auditoria (usuario_id, accion, tabla, registro, detalle)
    values (auth.uid(), 'SUPRIMIR', 'jugador', jid::text, jsonb_build_object('modo', modo, 'motivo', p_motivo));
end $$;

-- Rectificación de una evaluación: lo normal es una fila nueva (corrige_a). Si el texto contiene datos que deben desaparecer, se vacía.
create function suprimir_texto_evaluacion(eid uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'el motivo es obligatorio'; end if;
  if not exists (select 1 from evaluacion where id = eid) then raise exception 'evaluación inexistente'; end if;
  insert into supresion (tipo, evaluacion_id, motivo, ejecutada_por) values ('texto_evaluacion', eid, p_motivo, auth.uid());
  perform _aplicar_supresiones();
  insert into auditoria (usuario_id, accion, tabla, registro, detalle)
    values (auth.uid(), 'SUPRIMIR', 'evaluacion', eid::text, jsonb_build_object('motivo', p_motivo));
end $$;
revoke execute on function suprimir_jugador, suprimir_texto_evaluacion from public, anon;
grant execute on function suprimir_jugador, suprimir_texto_evaluacion to authenticated;

-- ============ 3. Exportación por jugador (derecho de acceso / portabilidad) ============
-- Solo administración. Incluye evaluaciones privadas: si debe omitirse algo de la entrega, lo decide el DPD.
create function exportar_jugador(jid uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  if not exists (select 1 from jugador where id = jid) then raise exception 'jugador inexistente'; end if;
  r := jsonb_build_object(
    'jugador',       (select to_jsonb(j) from jugador j where j.id = jid),
    'pertenencias',  coalesce((select jsonb_agg(to_jsonb(p)) from pertenencia p where p.jugador_id = jid), '[]'),
    'evaluaciones',  coalesce((select jsonb_agg(to_jsonb(e)) from evaluacion e where e.jugador_id = jid), '[]'),
    'convocatorias', coalesce((select jsonb_agg(to_jsonb(c)) from convocado c where c.jugador_id = jid), '[]'),
    'notas_convocatoria', coalesce((select jsonb_agg(to_jsonb(n)) from convocado_nota n where n.jugador_id = jid), '[]'),
    'listas',        coalesce((select jsonb_agg(to_jsonb(l)) from lista_jugador l where l.jugador_id = jid), '[]'));
  insert into auditoria (usuario_id, accion, tabla, registro, detalle) values (auth.uid(), 'EXPORTAR', 'jugador', jid::text, '{}');
  return r;
end $$;
revoke execute on function exportar_jugador from public, anon;
grant execute on function exportar_jugador to authenticated;

-- ============ 4. Plazos de conservación ============
-- Sin valores por defecto: los plazos los fija el responsable (con su asesor). `validada` solo puede ser true con plazo y fuente.
create table politica_conservacion (
  tipo_dato text primary key,                -- p. ej. 'evaluacion', 'convocatoria', 'acceso', 'jugador_inactivo'
  meses int check (meses > 0), fuente text, validada boolean not null default false,
  check (not validada or (meses is not null and fuente is not null))
);

-- ============ 5. Incidentes de seguridad (brechas) ============
-- Para registrar y poder demostrar cuándo se detectó y a quién se avisó. Los plazos legales de notificación los marca el asesor.
create table incidente_seguridad (
  id uuid primary key default gen_random_uuid(),
  detectado_en timestamptz not null, descripcion text not null,
  datos_afectados text, personas_afectadas int, medidas text,
  notificada_autoridad_en timestamptz, notificados_afectados_en timestamptz,
  registrado_por uuid references perfil default auth.uid(), creado_en timestamptz not null default now()
);

-- ============ Privilegios y RLS ============
alter table supresion enable row level security;
alter table politica_conservacion enable row level security;
alter table incidente_seguridad enable row level security;
revoke all on supresion from authenticated;
grant select on supresion to authenticated;
revoke delete on incidente_seguridad, politica_conservacion from authenticated;
create policy supresion_ver on supresion for select using (es_admin());
create policy conserv_ver on politica_conservacion for select using (activo());
create policy conserv_adm on politica_conservacion for all using (es_admin()) with check (es_admin());
create policy incidente_adm on incidente_seguridad for all using (es_admin()) with check (es_admin());

-- ============ Defensa en profundidad: el rol anónimo no toca nada ============
-- La clave 'anon' de Supabase es pública (va en el frontend). Aunque RLS ya devuelve filas vacías, se retiran también los
-- privilegios: así una política mal escrita en el futuro no puede abrir datos de menores a quien no ha iniciado sesión.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function _aplicar_supresiones from authenticated;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from public, anon;
