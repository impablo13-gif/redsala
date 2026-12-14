-- RedSala · clasificación con IA al subir, parámetros de procesos configurables y panel personal (v0.42)
-- Probado en local (PGlite). NO ejecutado en Supabase real.

-- ============ 1. IA: operación de clasificación (antes de que el documento exista) ============
-- La clasificación propone entidad, fecha, temporada, ámbito y tipo a partir del texto de un documento que AÚN no está en la biblioteca.
-- Solo se permite si la IA está activada (proveedor local) y respeta el límite diario. El texto no se guarda ni se registra.
alter table ia_operacion drop constraint ia_operacion_tipo_check;
alter table ia_operacion add constraint ia_operacion_tipo_check check (tipo in ('consulta','resumen','clasificacion'));
create function iniciar_clasificacion_ia() returns bigint language plpgsql security definer set search_path = public as $$
declare c ia_config; hoy int; op bigint;
begin
  if not activo() then raise exception 'sin acceso'; end if;
  select * into c from ia_config;
  if not found or not c.activa or c.proveedor = 'ninguno' then raise exception 'la IA no está activada'; end if;
  select count(*) into hoy from ia_operacion where usuario_id = auth.uid() and en >= date_trunc('day', now());
  if hoy >= c.limite_diario then raise exception 'se alcanzó el límite diario de operaciones de IA'; end if;
  insert into ia_operacion (proveedor, modelo, tipo, documentos, fragmentos) values (c.proveedor, c.modelo, 'clasificacion', '{}', 0) returning id into op;
  return op;
end $$;

-- ============ 2. Parámetros de procesos configurables por la organización ============
-- Son los umbrales que usan las sugerencias. Antes eran supuestos fijos del desarrollador.
alter table organizacion_config
  add column dias_sin_observar int not null default 60 check (dias_sin_observar between 7 and 365),
  add column dias_fuentes int not null default 90 check (dias_fuentes between 30 and 730);
create function guardar_parametros_procesos(p_dias_sin_observar int, p_dias_fuentes int) returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'solo administración'; end if;
  insert into organizacion_config (id, dias_sin_observar, dias_fuentes, actualizado_por, actualizado_en) values (true, p_dias_sin_observar, p_dias_fuentes, auth.uid(), now())
  on conflict (id) do update set dias_sin_observar = excluded.dias_sin_observar, dias_fuentes = excluded.dias_fuentes, actualizado_por = excluded.actualizado_por, actualizado_en = excluded.actualizado_en;
end $$;
create function parametros_procesos() returns table (dias_sin_observar int, dias_fuentes int, personalizados boolean)
language sql stable security definer set search_path = public as $$
  select coalesce(c.dias_sin_observar, 60), coalesce(c.dias_fuentes, 90), c.id is not null from (select 1) x left join organizacion_config c on true where activo() $$;

-- Las sugerencias leen esos parámetros (p_dias nulo = el parámetro de la organización).
create or replace function sugerencias_para(p_sel text, p_dias int default 60, p_incluir_ocultas boolean default false)
returns table (tipo text, clave text, titulo text, detalle text, ruta text, n int, oculta text)
language plpgsql stable set search_path = public as $$
declare yo uuid := auth.uid(); pref preferencia_usuario; d_obs int; d_fuentes int;
begin
  if not activo() then return; end if;
  select * into pref from preferencia_usuario where usuario_id = yo;
  select p.dias_sin_observar, p.dias_fuentes into d_obs, d_fuentes from parametros_procesos() p;
  d_obs := coalesce(p_dias, d_obs, 60); d_fuentes := coalesce(d_fuentes, 90);   -- los días vienen de la organización salvo que se pasen expresamente
  return query
  with cand as (
    select 'conv_borrador'::text t, 'Convocatorias sin publicar'::text ti, (select count(*)::int from convocatoria where seleccion_id = p_sel and estado = 'borrador') nn,
           'lista(s) en borrador'::text de, 'conv'::text ru
    union all
    select 'sin_observar', 'Jugadores sin observar hace tiempo',
           (select count(*)::int from pertenencia pe where pe.seleccion_id = p_sel and pe.hasta is null
              and not exists (select 1 from observacion_jugador o where o.jugador_id = pe.jugador_id and o.fecha >= current_date - d_obs)),
           'jugador(es) de la plantilla sin observación en ' || d_obs || ' días (parámetro ajustable en Organización)', 'agenda'
      where ve_global() or en_seleccion(p_sel, 'convocar') or en_seleccion(p_sel, 'evaluar')
    union all
    select 'acuerdos_vencidos', 'Acuerdos del cuerpo técnico vencidos',
           (select count(*)::int from acuerdo_staff where seleccion_id = p_sel and estado in ('pendiente','en_curso') and vence < current_date), 'acuerdo(s) con la fecha pasada', 'acuerdos'
    union all
    select 'agenda_vencida', 'Observaciones programadas que ya pasaron',
           (select count(*)::int from agenda_observacion where seleccion_id = p_sel and estado = 'pendiente' and fecha < current_date), 'observación(es) pendiente(s) con fecha pasada', 'agenda'
    union all
    select 'docs_pendientes', 'Documentos tuyos pendientes de revisar',
           (select count(*)::int from documento where estado = 'pendiente' and subido_por = yo), 'documento(s) subido(s) y sin aprobar ni rechazar', 'docs'
    union all
    select 'docs_sin_vigencia', 'Documentos aprobados sin vigencia comprobada',
           (select count(*)::int from documento where estado = 'aprobado' and vigencia = 'sin_comprobar'), 'documento(s) con la vigencia «sin comprobar»', 'docs'
    union all
    select 'traspaso_pendiente', 'Traspaso de cargo sin entregar',
           case when en_seleccion(p_sel, 'convocar') and not exists (select 1 from traspaso t where t.autor_id = yo and t.seleccion_id = p_sel and t.estado = 'entregado') then 1 else 0 end,
           'traspaso por entregar (no has entregado ninguno en esta selección)', 'traspaso'
    union all
    select 'fuentes_antiguas', 'Fuentes oficiales sin comprobar hace tiempo',
           case when es_admin() then (select count(*)::int from fuente_federativa where verificada_en < current_date - d_fuentes) else 0 end, 'fuente(s) con la comprobación de hace más de ' || d_fuentes || ' días', 'fuentes'
  )
  select c.t, c.t || ':' || p_sel, c.ti, c.nn::text || ' ' || c.de, c.ru, c.nn,
         case when c.t = any(coalesce(pref.sugerencias_desactivadas, '{}')) then 'desactivada'
              when se.estado = 'descartada' then 'descartada'
              when se.estado = 'pospuesta' and se.hasta > current_date then 'pospuesta' end
    from cand c left join sugerencia_estado se on se.usuario_id = yo and se.clave = c.t || ':' || p_sel
   where c.nn > 0
     and (p_incluir_ocultas or not (c.t = any(coalesce(pref.sugerencias_desactivadas, '{}')) or coalesce(se.estado = 'descartada', false) or coalesce(se.estado = 'pospuesta' and se.hasta > current_date, false)));   -- coalesce: sin fila de estado no hay NULL que excluya
end $$;


-- ============ 3. Panel personal: tarjetas elegidas por cada usuario ============
alter table preferencia_usuario add column widgets text[] not null default '{}' check (widgets <@ array['sugerencias','favoritos']::text[] and cardinality(widgets) <= 2);
grant insert (widgets) on preferencia_usuario to authenticated;
grant update (widgets) on preferencia_usuario to authenticated;

revoke execute on function iniciar_clasificacion_ia, guardar_parametros_procesos, parametros_procesos from public, anon;
grant execute on function iniciar_clasificacion_ia, guardar_parametros_procesos, parametros_procesos to authenticated;
