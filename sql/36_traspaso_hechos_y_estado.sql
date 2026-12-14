-- RedSala · traspaso: hechos automáticos fijados al entregar y estado de entrega para administración (v0.36)
-- Probado en local (PGlite). NO ejecutado en Supabase real.

-- ============ 1. Hechos de la selección (solo recuentos) ============
-- Los recuentos no contienen nombres ni texto libre. Al entregar se guardan en el traspaso (columna sin permiso de escritura del cliente).
alter table traspaso add column hechos jsonb;
create function _hechos_seleccion(p_sel text) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'temporada', (select max(temporada_id) from seleccion_temporada where seleccion_id = p_sel),
    'jugadores_en_plantilla', (select count(*)::int from pertenencia where seleccion_id = p_sel and hasta is null),
    'convocatorias_publicadas', (select count(*)::int from convocatoria where seleccion_id = p_sel and estado = 'publicada'),
    'convocatorias_cerradas', (select count(*)::int from convocatoria where seleccion_id = p_sel and estado = 'cerrada'),
    'convocatorias_en_borrador', (select count(*)::int from convocatoria where seleccion_id = p_sel and estado = 'borrador'),
    'concentraciones_pendientes', (select count(*)::int from concentracion where seleccion_id = p_sel and estado in ('planificada','en_curso')),
    'acuerdos_pendientes', (select count(*)::int from acuerdo_staff where seleccion_id = p_sel and estado in ('pendiente','en_curso')),
    'observaciones_pendientes_agenda', (select count(*)::int from agenda_observacion where seleccion_id = p_sel and estado = 'pendiente'),
    'calculado_en', now()) $$;
create function hechos_traspaso(p_sel text) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not en_seleccion(p_sel, 'convocar') then raise exception 'sin acceso a esta selección'; end if;
  return _hechos_seleccion(p_sel);
end $$;

create or replace function entregar_traspaso(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare t traspaso;
begin
  select * into t from traspaso where id = p_id;
  if not found or t.autor_id is distinct from auth.uid() or not en_seleccion(t.seleccion_id, 'convocar') then raise exception 'sin acceso a este traspaso'; end if;
  if t.estado <> 'borrador' then raise exception 'el traspaso ya está entregado'; end if;
  if not exists (select 1 from traspaso_item where traspaso_id = p_id) then raise exception 'un traspaso sin notas no se puede entregar'; end if;
  update traspaso set estado = 'entregado', entregado_en = now(), hechos = _hechos_seleccion(t.seleccion_id) where id = p_id;
end $$;

-- ============ 2. Estado de entrega para administración y coordinación (sin contenido) ============
-- Para saber, antes de dar de baja a alguien, si ha dejado su traspaso. Solo estado; nunca las notas.
create function estado_traspasos(p_temporada text default '2026-27')
returns table (seleccion_id text, usuario text, rol_tecnico text, estado text) language plpgsql stable security definer set search_path = public as $$
begin
  if not (es_admin() or ve_global()) then raise exception 'solo administración y coordinación'; end if;
  return query
    select m.seleccion_id, p.nombre, m.rol_tecnico,
      case when exists (select 1 from traspaso t where t.autor_id = m.usuario_id and t.seleccion_id = m.seleccion_id and t.temporada_id = p_temporada and t.estado = 'entregado') then 'entregado'
           when exists (select 1 from traspaso t where t.autor_id = m.usuario_id and t.seleccion_id = m.seleccion_id and t.temporada_id = p_temporada) then 'borrador'
           else 'sin traspaso' end
    from miembro m join perfil p on p.id = m.usuario_id
    where p.activo and (m.rol_tecnico = 'seleccionador' or 'convocar' = any(m.permisos)) and ve_seleccion(m.seleccion_id)
    order by m.seleccion_id, p.nombre;
end $$;

revoke execute on function _hechos_seleccion from public, anon, authenticated;
revoke execute on function hechos_traspaso, estado_traspasos from public, anon;
grant execute on function hechos_traspaso, estado_traspasos to authenticated;
