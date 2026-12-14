-- RedSala · duplicar un microciclo copia también sus sesiones (v0.48). Probado en local (PGlite).
-- Se copian el plan, las tareas y los conceptos. NO lo ya ocurrido (registro posterior, asistencia, RPE) ni el evento del calendario.

create or replace function duplicar_microciclo(p_id uuid, p_desde date, p_nombre text, p_plantilla boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare m microciclo; s sesion; nid uuid; sid uuid;
begin
  select * into m from microciclo where id = p_id;
  if not found or not acceso_datos_menores() or not en_seleccion(m.seleccion_id, 'sesiones:editar') then raise exception 'sin permiso'; end if;
  insert into microciclo (seleccion_id, temporada_id, nombre, desde, hasta, objetivo, plantilla) values
    (m.seleccion_id, m.temporada_id, p_nombre, p_desde, p_desde + (m.hasta - m.desde), m.objetivo, coalesce(p_plantilla, false)) returning id into nid;
  insert into microciclo_dia (microciclo_id, fecha, tipo, nota) select nid, d.fecha + (p_desde - m.desde), d.tipo, d.nota from microciclo_dia d where d.microciclo_id = p_id;
  for s in select * from sesion where microciclo_id = p_id loop
    insert into sesion (seleccion_id, objetivo_principal, duracion_min, plan, visibilidad, fecha, franja, microciclo_id, rpe_previsto)
      values (s.seleccion_id, s.objetivo_principal, s.duracion_min, s.plan, s.visibilidad, s.fecha + (p_desde - m.desde), s.franja, nid, s.rpe_previsto) returning id into sid;
    insert into sesion_tarea (sesion_id, tarea_id, orden, duracion_min) select sid, t.tarea_id, t.orden, t.duracion_min from sesion_tarea t where t.sesion_id = s.id;
    insert into sesion_concepto (sesion_id, concepto_id) select sid, c.concepto_id from sesion_concepto c where c.sesion_id = s.id;
  end loop;
  return nid;
end $$;
